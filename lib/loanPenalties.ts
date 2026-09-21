/*
 * Loan penalty accrual — the unattended half of a loan product's Penalty Rate.
 *
 * A product's `penalty_rate` is a percentage per month of what an instalment still owes once it
 * is overdue. Until now the rate was captured and shown but nothing ever charged it: a loan's
 * penalty_balance only ever went down, when a repayment settled it. This job charges it — once
 * per overdue instalment per calendar month, so re-running the job (or a missed night) never
 * doubles a charge — and records each charge in `loan_penalty` with the member-facing ledger
 * line the statement shows.
 *
 * No G/L moves here. Penalties, like interest in this system, are recognised when collected:
 * lib/loanService.ts's repayment waterfall settles penalty_balance first and credits the
 * product's penalty income account at that moment. Accruing a receivable for a penalty that may
 * well be waived would overstate income on a defaulting book.
 *
 * Skipped: loans inside a posted moratorium window (lib/loanMoratoriums.ts) and instalments
 * that fell due in the current month (the first charge lands the month after the due date —
 * a grace of up to a month, the way a monthly penalty is usually read).
 */
import { one, all, run, tx, nextSequence, audit } from './db.ts';
import { today } from './format.ts';
import type { Actor, Cents, IsoDate } from './types.ts';

interface OverdueInstalment {
  loan_id: number; loan_no: string; member_id: number; schedule_id: number; installment_no: number; due_date: IsoDate;
  overdue: Cents; penalty_rate: number; moratorium_start_date: IsoDate | null; moratorium_end_date: IsoDate | null;
}

export interface PenaltyAccrualSummary { asOf: IsoDate; period: string; loans: number; instalments: number; totalCharged: Cents }

/** Every unpaid instalment overdue at `asOf`, on a product with a penalty rate, not yet charged for `period`. */
const overdueInstalments = (asOf: IsoDate, period: string): Promise<OverdueInstalment[]> =>
  all<OverdueInstalment>(
    `SELECT l.id AS loan_id, l.loan_no, l.member_id, s.id AS schedule_id, s.installment_no, s.due_date,
            (s.principal_due - s.principal_paid) + (s.interest_due - s.interest_paid) AS overdue,
            p.penalty_rate, l.moratorium_start_date, l.moratorium_end_date
     FROM loan_schedule s
     JOIN loan l ON l.id = s.loan_id
     JOIN loan_product p ON p.id = l.product_id
     WHERE l.status = 'DISBURSED' AND p.penalty_rate > 0
       AND s.status <> 'PAID' AND s.due_date < ?
       AND substr(s.due_date, 1, 7) < ?
       AND NOT EXISTS (SELECT 1 FROM loan_penalty x WHERE x.schedule_id = s.id AND x.period = ?)
     ORDER BY l.id, s.installment_no`,
    asOf, period, period,
  );

/**
 * Charge this month's penalties. `asOf` defaults to today; the period charged is its calendar
 * month. Each loan is its own transaction, so one bad row does not undo the rest of the run.
 */
export async function runPenaltyAccrual(user: Actor, asOf: IsoDate = today()): Promise<PenaltyAccrualSummary> {
  const period = asOf.slice(0, 7);
  const rows = await overdueInstalments(asOf, period);
  const byLoan = new Map<number, OverdueInstalment[]>();
  for (const r of rows) {
    if (r.moratorium_start_date && r.moratorium_end_date && asOf >= r.moratorium_start_date && asOf <= r.moratorium_end_date) continue;
    if (Number(r.overdue) <= 0) continue;
    (byLoan.get(r.loan_id) ?? byLoan.set(r.loan_id, []).get(r.loan_id)!).push(r);
  }
  let loans = 0;
  let instalments = 0;
  let totalCharged = 0;
  for (const [loanId, list] of byLoan) {
    const charged = await tx(async () => {
      const loan = await one<{ status: string; penalty_balance: Cents; version: number }>('SELECT status, penalty_balance, version FROM loan WHERE id = ? FOR UPDATE', loanId);
      if (!loan || loan.status !== 'DISBURSED') return 0;
      let sum = 0;
      const now = new Date().toISOString();
      for (const r of list) {
        const amount = Math.round(Number(r.overdue) * r.penalty_rate / 100);
        if (amount <= 0) continue;
        const ins = await run(
          `INSERT INTO loan_penalty (loan_id, schedule_id, period, base_amount, rate, amount, charged_at, charged_by)
           VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (schedule_id, period) DO NOTHING RETURNING id`,
          loanId, r.schedule_id, period, r.overdue, r.penalty_rate, amount, now, user.username,
        );
        if (!ins.changes) continue;
        sum += amount;
        instalments++;
      }
      if (sum > 0) {
        await run('UPDATE loan SET penalty_balance = penalty_balance + ?, version = version + 1 WHERE id = ? AND version = ?', sum, loanId, loan.version);
        await run(
          `INSERT INTO txn (txn_ref, value_date, created_at, module, txn_type, member_id, loan_id, amount, running_balance, channel, description, created_by)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
          await nextSequence('TXN'), asOf, now, 'LOAN', 'PENALTY', list[0].member_id, loanId, sum, Number(loan.penalty_balance) + sum, 'SYSTEM',
          `Penalty for ${period} on ${list.length} overdue instalment${list.length === 1 ? '' : 's'} (${list[0].loan_no})`, user.username,
        );
      }
      return sum;
    });
    if (charged > 0) { loans++; totalCharged += charged; }
  }
  await audit(user, 'LOAN_PENALTY_ACCRUAL', 'loan', null, { asOf, period, loans, instalments, totalCharged });
  return { asOf, period, loans, instalments, totalCharged };
}

/** The penalties charged on a loan, newest first — for the loan card. */
export const listLoanPenalties = (loanId: number): Promise<{
  id: number; installment_no: number; due_date: IsoDate; period: string; base_amount: Cents; rate: number; amount: Cents; charged_at: string; waived_at: string | null; waived_by: string | null; waive_reason: string | null;
}[]> =>
  all(
    `SELECT x.id, s.installment_no, s.due_date, x.period, x.base_amount, x.rate, x.amount, x.charged_at, x.waived_at, x.waived_by, x.waive_reason
     FROM loan_penalty x JOIN loan_schedule s ON s.id = x.schedule_id WHERE x.loan_id = ? ORDER BY x.charged_at DESC, s.installment_no DESC`,
    loanId,
  );

/** Waive one charged penalty — takes it off the loan's penalty_balance (memo only; nothing was ever posted). */
export async function waiveLoanPenalty(penaltyId: number, reason: string, user: Actor): Promise<void> {
  if (!reason?.trim()) throw new Error('A reason is required to waive a penalty');
  await tx(async () => {
    const p = await one<{ loan_id: number; amount: Cents; waived_at: string | null }>('SELECT loan_id, amount, waived_at FROM loan_penalty WHERE id = ? FOR UPDATE', penaltyId);
    if (!p) throw new Error('Penalty not found');
    if (p.waived_at) throw new Error('This penalty has already been waived');
    const loan = await one<{ penalty_balance: Cents; member_id: number; loan_no: string }>('SELECT penalty_balance, member_id, loan_no FROM loan WHERE id = ? FOR UPDATE', p.loan_id);
    if (!loan) throw new Error('Loan not found');
    // Only what is still unpaid of it can be waived — the waterfall may already have collected part.
    const waivable = Math.min(Number(p.amount), Number(loan.penalty_balance));
    if (waivable <= 0) throw new Error('This penalty has already been collected');
    await run('UPDATE loan_penalty SET waived_at = ?, waived_by = ?, waive_reason = ?, waived_amount = ? WHERE id = ?', new Date().toISOString(), user.username, reason.trim(), waivable, penaltyId);
    await run('UPDATE loan SET penalty_balance = penalty_balance - ?, version = version + 1 WHERE id = ?', waivable, p.loan_id);
    await run(
      `INSERT INTO txn (txn_ref, value_date, created_at, module, txn_type, member_id, loan_id, amount, running_balance, channel, description, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      await nextSequence('TXN'), today(), new Date().toISOString(), 'LOAN', 'PENALTY', loan.member_id, p.loan_id, -waivable,
      Number(loan.penalty_balance) - waivable, 'SYSTEM', `Penalty waived — ${reason.trim()} (${loan.loan_no})`, user.username,
    );
    await audit(user, 'LOAN_PENALTY_WAIVE', 'loan', p.loan_id, { penaltyId, waivable, reason });
  });
}
