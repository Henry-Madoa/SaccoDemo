/*
 * Loan Repayment — AL Tab52204116 "Loan Repayment Header" / Tab52204117 "Loan Repayment Lines",
 * Pages 52204195-197, Cod52204008.PostLoanRepayment.
 *
 * One member pays one or more of their loans out of one of their own deposit accounts, in a
 * single document: a header (member, source account, posting date) and a line per loan with the
 * amount to pay and the Loan Repayment Charge (General Ledger Setup → Sacco Setup) it attracts.
 * There is no approval step in the AL: it is captured, then posted.
 *
 * Posting runs each line through lib/loanService.ts's repay() — the same waterfall a counter or
 * check-off repayment takes (penalty, then instalment by instalment oldest first, interest then
 * principal) — debiting the source account, and then deducts the line's charge from the same
 * account (DR member deposit control / CR the charge's income accounts). So a member's statement
 * shows a REPAYMENT and a FEE per loan paid, each with its own journal, and every figure on the
 * loan is left exactly as an individual repayment of that amount would leave it.
 *
 * Divergences from the AL, both deliberate:
 *   - AL allocates penalty → interest → principal against the loan's running balances and drops
 *     any excess into an "Unallocated" holding; here a line cannot exceed what the loan owes
 *     (validated at capture and again at posting), so nothing is ever left unallocated.
 *   - AL's "Daily Interest Accrual" pre-posting step has no equivalent: interest here is scheduled
 *     up front and recognised when paid.
 */
import {
  one, all, run, tx, nextSequence, audit, hasAnyRow,
} from './db.ts';
import { AppError } from './errors.ts';
import { assertMemberNotDormant } from './memberDormancy.ts';
import { resolvePostingDate } from './postingDates.ts';
import { getOrg } from './org.ts';
import { getTransactionCharge, previewTransactionChargeById, postTransactionCharges } from './charges.ts';
import { repay } from './loanService.ts';
import { lockAccount, applyBalance } from './savings.ts';
import { sendSms } from './sms.ts';
import { buildFilterClause, type FilterCondition, type FilterFieldDef } from './listFilters.ts';
import { buildOrderClause, type SortState } from './listSort.ts';
import type {
  Actor, Cents, IsoDate, LoanRepayment, LoanRepaymentLine, LoanRepaymentLineView, LoanRepaymentView,
} from './types.ts';

export type RepaymentView = 'open' | 'posted';

const VIEW_CLAUSE: Record<RepaymentView, string> = {
  open: 'r.posted = false',
  posted: 'r.posted = true',
};

const SELECT_ROW = `
  SELECT r.*,
         m.member_no, m.first_name AS member_first_name, m.last_name AS member_last_name, m.email AS member_email,
         sa.account_no, sp.name AS account_product_name, sa.balance AS account_balance,
         sa.hold_amount AS account_hold_amount, sp.min_balance AS account_min_balance,
         GREATEST(sa.balance - sa.hold_amount - sp.min_balance, 0) AS account_available,
         COALESCE((SELECT SUM(l.payment_amount) FROM loan_repayment_line l WHERE l.repayment_no = r.no), 0) AS payment_amount,
         COALESCE((SELECT SUM(l.charge_amount) FROM loan_repayment_line l WHERE l.repayment_no = r.no), 0) AS charge_amount,
         (SELECT COUNT(*) FROM loan_repayment_line l WHERE l.repayment_no = r.no) AS line_count
  FROM loan_repayment r
  JOIN member m ON m.id = r.member_id
  JOIN savings_account sa ON sa.id = r.savings_account_id
  JOIN savings_product sp ON sp.id = sa.product_id`;

const SELECT_LINE = `
  SELECT l.*, ln.loan_no, p.name AS product_name, ln.status AS loan_status,
         j.journal_no, cj.journal_no AS charge_journal_no, tc.code AS charge_code
  FROM loan_repayment_line l
  JOIN loan ln ON ln.id = l.loan_id
  JOIN loan_product p ON p.id = ln.product_id
  LEFT JOIN journal j ON j.id = l.journal_id
  LEFT JOIN journal cj ON cj.id = l.charge_journal_id
  LEFT JOIN transaction_charge tc ON tc.id = l.charge_id`;

export const REPAYMENT_FILTER_FIELDS: FilterFieldDef[] = [
  { key: 'no', label: 'No.', type: 'text', column: 'r.no' },
  { key: 'member_id', label: 'Member', type: 'select', column: 'm.id' },
  { key: 'account_no', label: 'Account No.', type: 'text', column: 'sa.account_no' },
  { key: 'posting_date', label: 'Posting Date', type: 'date', column: 'r.posting_date' },
  { key: 'created_by', label: 'Created By', type: 'text', column: 'r.created_by' },
  { key: 'created_at', label: 'Created', type: 'date', column: 'r.created_at', datetime: true },
];

const SORT_COLUMNS: Record<string, string> = {
  no: 'r.no', member: 'm.first_name', account: 'sa.account_no', posting_date: 'r.posting_date',
  amount: 'payment_amount', created_at: 'r.created_at',
};

export interface ListRepaymentsOptions { view?: RepaymentView; search?: string; filters?: FilterCondition[]; sort?: SortState | null }

export const listLoanRepayments = (
  { view, search = '', filters = [], sort = null }: ListRepaymentsOptions = {},
): Promise<LoanRepaymentView[]> => {
  const { clause, params } = buildFilterClause(REPAYMENT_FILTER_FIELDS, filters);
  const orderBy = buildOrderClause(SORT_COLUMNS, sort, 'r.no DESC');
  return all<LoanRepaymentView>(
    `${SELECT_ROW}
     WHERE (r.no ILIKE @like OR m.member_no ILIKE @like OR m.first_name ILIKE @like OR m.last_name ILIKE @like OR sa.account_no ILIKE @like)
       ${view ? `AND ${VIEW_CLAUSE[view]}` : ''}
       ${clause}
     ${orderBy}`,
    { like: `%${String(search).trim()}%`, ...params },
  );
};

export const getLoanRepayment = (no: string): Promise<LoanRepaymentView | undefined> =>
  one<LoanRepaymentView>(`${SELECT_ROW} WHERE r.no = ?`, no);

export const listLoanRepaymentLines = (no: string): Promise<LoanRepaymentLineView[]> =>
  all<LoanRepaymentLineView>(`${SELECT_LINE} WHERE l.repayment_no = ? ORDER BY l.id`, no);

export const hasAnyLoanRepayments = (view?: RepaymentView): Promise<boolean> =>
  hasAnyRow('loan_repayment r', view ? VIEW_CLAUSE[view] : undefined);

export async function getAdjacentRepaymentNos(no: string, view?: RepaymentView): Promise<{ prevNo: string | null; nextNo: string | null }> {
  const clause = view ? `AND ${VIEW_CLAUSE[view]}` : '';
  const [prev, next] = await Promise.all([
    one<{ no: string }>(`SELECT r.no FROM loan_repayment r WHERE r.no < ? ${clause} ORDER BY r.no DESC LIMIT 1`, no),
    one<{ no: string }>(`SELECT r.no FROM loan_repayment r WHERE r.no > ? ${clause} ORDER BY r.no ASC LIMIT 1`, no),
  ]);
  return { prevNo: prev?.no ?? null, nextNo: next?.no ?? null };
}

/** AL Account No. lookup: the member's active accounts on a product that permits withdrawal —
 *  the same pool every other "pay from a member account" picker uses. */
export const repaymentSourceAccountsForMember = (memberId: number): Promise<{
  id: number; account_no: string; product_name: string; balance: Cents; hold_amount: Cents; min_balance: Cents; available: Cents;
}[]> =>
  all(
    `SELECT sa.id, sa.account_no, sp.name AS product_name, sa.balance, sa.hold_amount, sp.min_balance,
            GREATEST(sa.balance - sa.hold_amount - sp.min_balance, 0) AS available
     FROM savings_account sa JOIN savings_product sp ON sp.id = sa.product_id
     WHERE sa.member_id = ? AND sa.status = 'ACTIVE' AND sp.allow_withdrawal = 1
     ORDER BY sa.account_no`,
    memberId,
  );

/** AL Loan No. lookup: the member's disbursed loans with a balance, with the figures a line snapshots. */
export const payableLoansForMember = (memberId: number): Promise<{
  id: number; loan_no: string; product_name: string; penalty_balance: Cents; interest_balance: Cents; principal_balance: Cents; loan_balance: Cents;
}[]> =>
  all(
    `SELECT l.id, l.loan_no, p.name AS product_name, l.penalty_balance, l.interest_balance, l.principal_balance,
            (l.principal_balance + l.interest_balance + l.penalty_balance) AS loan_balance
     FROM loan l JOIN loan_product p ON p.id = l.product_id
     WHERE l.member_id = ? AND l.status = 'DISBURSED' AND (l.principal_balance + l.interest_balance + l.penalty_balance) > 0
     ORDER BY l.loan_no`,
    memberId,
  );

/** The setup-driven charge and its amount for a payment — AL Tab52204117 "Payment Amount" OnValidate. */
export async function repaymentChargeFor(paymentAmount: Cents): Promise<{ chargeId: number | null; chargeAmount: Cents; chargeCode: string | null }> {
  const org = await getOrg();
  if (!org?.loan_repayment_charge_id) return { chargeId: null, chargeAmount: 0, chargeCode: null };
  const charge = await getTransactionCharge(org.loan_repayment_charge_id);
  if (!charge || charge.status !== 'ACTIVE') return { chargeId: null, chargeAmount: 0, chargeCode: null };
  const lines = await previewTransactionChargeById(charge.id, paymentAmount);
  return { chargeId: charge.id, chargeAmount: lines.reduce((s, c) => s + c.amount, 0), chargeCode: charge.code };
}

/* ------------------------------------------------------------ header */

export interface RepaymentHeaderInput {
  memberId: number;
  savingsAccountId: number;
  postingDate: IsoDate;
  description?: string | null;
}

interface SourceFigures { member_id: number; status: string; allow_withdrawal: number; balance: Cents; hold_amount: Cents; min_balance: Cents }

async function sourceFigures(savingsAccountId: number, memberId: number): Promise<SourceFigures & { available: Cents }> {
  const a = await one<SourceFigures>(
    `SELECT sa.member_id, sa.status, sp.allow_withdrawal, sa.balance, sa.hold_amount, sp.min_balance
     FROM savings_account sa JOIN savings_product sp ON sp.id = sa.product_id WHERE sa.id = ?`, savingsAccountId,
  );
  if (!a) throw new AppError('Savings account not found', 'NOT_FOUND');
  if (a.member_id !== memberId) throw new AppError('That account does not belong to this member', 'VALIDATION');
  if (a.status !== 'ACTIVE') throw new AppError(`The account is ${a.status}`, 'VALIDATION');
  if (!a.allow_withdrawal) throw new AppError('Repayments can only be drawn from an account that permits withdrawal', 'VALIDATION');
  return { ...a, available: Math.max(a.balance - a.hold_amount - a.min_balance, 0) };
}

function assertHeader(input: RepaymentHeaderInput): void {
  if (!input.memberId) throw new AppError('Member is required', 'VALIDATION');
  if (!input.savingsAccountId) throw new AppError('A source account is required', 'VALIDATION');
  if (!input.postingDate) throw new AppError('A posting date is required', 'VALIDATION');
}

export async function createLoanRepayment(input: RepaymentHeaderInput, user: Actor): Promise<{ no: string }> {
  assertHeader(input);
  const src = await sourceFigures(input.savingsAccountId, input.memberId);
  const no = await nextSequence('LOAN_REPAYMENT');
  await run(
    `INSERT INTO loan_repayment (no, member_id, savings_account_id, posting_date, available_balance, description, created_at, created_by)
     VALUES (?,?,?,?,?,?,?,?)`,
    no, input.memberId, input.savingsAccountId, input.postingDate, src.available, input.description?.trim() || null,
    new Date().toISOString(), user.username,
  );
  await audit(user, 'LOAN_REPAYMENT_CREATE', 'loan_repayment', no, {});
  return { no };
}

async function openHeader(no: string, user: Actor): Promise<LoanRepayment> {
  const r = await one<LoanRepayment>('SELECT * FROM loan_repayment WHERE no = ?', no);
  if (!r) throw new AppError('Loan repayment not found', 'NOT_FOUND');
  if (r.posted) throw new AppError('This loan repayment has already been posted', 'VALIDATION');
  if (r.created_by !== user.username) throw new AppError('Only the person who created this document can change it', 'NOT_CREATOR');
  return r;
}

export async function updateLoanRepayment(no: string, input: RepaymentHeaderInput, user: Actor): Promise<LoanRepaymentView> {
  const before = await openHeader(no, user);
  assertHeader(input);
  const src = await sourceFigures(input.savingsAccountId, input.memberId);
  // Lines belong to the member — changing the member drops them, like AL's SubPageLink would orphan them.
  await tx(async () => {
    if (before.member_id !== input.memberId) await run('DELETE FROM loan_repayment_line WHERE repayment_no = ?', no);
    await run(
      `UPDATE loan_repayment SET member_id = ?, savings_account_id = ?, posting_date = ?, available_balance = ?, description = ? WHERE no = ?`,
      input.memberId, input.savingsAccountId, input.postingDate, src.available, input.description?.trim() || null, no,
    );
  });
  await audit(user, 'LOAN_REPAYMENT_UPDATE', 'loan_repayment', no, {});
  return (await getLoanRepayment(no))!;
}

export async function deleteLoanRepayment(no: string, user: Actor): Promise<void> {
  await openHeader(no, user);
  await run('DELETE FROM loan_repayment WHERE no = ?', no);
  await audit(user, 'LOAN_REPAYMENT_DELETE', 'loan_repayment', no, {});
}

/* ------------------------------------------------------------ lines */

export interface RepaymentLineInput { loanId: number; paymentAmount: Cents }

/** AL Tab52204117's two checks: within the loan's balance, and — across the whole document — within the source account. */
async function assertLine(header: LoanRepayment, input: RepaymentLineInput, excludeLineId: number | null): Promise<{
  loan: { penalty_balance: Cents; interest_balance: Cents; principal_balance: Cents; loan_balance: Cents };
  chargeId: number | null; chargeAmount: Cents;
}> {
  if (!input.loanId) throw new AppError('A loan is required', 'VALIDATION');
  const amount = Math.round(input.paymentAmount);
  if (!(amount > 0)) throw new AppError('Payment amount must be greater than zero', 'VALIDATION');
  const loan = await one<{ member_id: number; status: string; penalty_balance: Cents; interest_balance: Cents; principal_balance: Cents; loan_balance: Cents }>(
    `SELECT member_id, status, penalty_balance, interest_balance, principal_balance,
            (principal_balance + interest_balance + penalty_balance) AS loan_balance FROM loan WHERE id = ?`, input.loanId,
  );
  if (!loan) throw new AppError('Loan not found', 'NOT_FOUND');
  if (loan.member_id !== header.member_id) throw new AppError('That loan does not belong to this member', 'VALIDATION');
  if (loan.status !== 'DISBURSED') throw new AppError(`Loan is ${loan.status}; no repayment due`, 'VALIDATION');
  if (amount > loan.loan_balance) {
    throw new AppError(`The payment exceeds what this loan owes (${(loan.loan_balance / 100).toFixed(2)})`, 'OVERPAYMENT');
  }
  const { chargeId, chargeAmount } = await repaymentChargeFor(amount);
  const others = (await one<{ s: Cents }>(
    'SELECT COALESCE(SUM(payment_amount + charge_amount),0) s FROM loan_repayment_line WHERE repayment_no = ? AND id <> COALESCE(?, -1)',
    header.no, excludeLineId,
  ))?.s ?? 0;
  const src = await sourceFigures(header.savings_account_id, header.member_id);
  if (others + amount + chargeAmount > src.available) {
    throw new AppError(
      `The document would draw ${((others + amount + chargeAmount) / 100).toFixed(2)} but only ${(src.available / 100).toFixed(2)} is available in the account`,
      'INSUFFICIENT_FUNDS',
    );
  }
  return { loan, chargeId, chargeAmount };
}

export async function addLoanRepaymentLine(no: string, input: RepaymentLineInput, user: Actor): Promise<{ id: number }> {
  const header = await openHeader(no, user);
  if (await one('SELECT 1 FROM loan_repayment_line WHERE repayment_no = ? AND loan_id = ?', no, input.loanId)) {
    throw new AppError('That loan is already on this document — edit its line instead', 'DUPLICATE');
  }
  const { loan, chargeId, chargeAmount } = await assertLine(header, input, null);
  const info = await run(
    `INSERT INTO loan_repayment_line
       (repayment_no, loan_id, penalty_balance, interest_balance, principal_balance, loan_balance, payment_amount, charge_id, charge_amount)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    no, input.loanId, loan.penalty_balance, loan.interest_balance, loan.principal_balance, loan.loan_balance,
    Math.round(input.paymentAmount), chargeId, chargeAmount,
  );
  await audit(user, 'LOAN_REPAYMENT_LINE_ADD', 'loan_repayment', no, { loanId: input.loanId, amount: input.paymentAmount });
  return { id: Number(info.lastInsertRowid) };
}

export async function updateLoanRepaymentLine(no: string, lineId: number, input: RepaymentLineInput, user: Actor): Promise<void> {
  const header = await openHeader(no, user);
  const line = await one<LoanRepaymentLine>('SELECT * FROM loan_repayment_line WHERE id = ? AND repayment_no = ?', lineId, no);
  if (!line) throw new AppError('Line not found', 'NOT_FOUND');
  const { loan, chargeId, chargeAmount } = await assertLine(header, { ...input, loanId: line.loan_id }, lineId);
  await run(
    `UPDATE loan_repayment_line SET penalty_balance = ?, interest_balance = ?, principal_balance = ?, loan_balance = ?,
       payment_amount = ?, charge_id = ?, charge_amount = ? WHERE id = ?`,
    loan.penalty_balance, loan.interest_balance, loan.principal_balance, loan.loan_balance,
    Math.round(input.paymentAmount), chargeId, chargeAmount, lineId,
  );
  await audit(user, 'LOAN_REPAYMENT_LINE_UPDATE', 'loan_repayment', no, { lineId, amount: input.paymentAmount });
}

export async function deleteLoanRepaymentLine(no: string, lineId: number, user: Actor): Promise<void> {
  await openHeader(no, user);
  await run('DELETE FROM loan_repayment_line WHERE id = ? AND repayment_no = ?', lineId, no);
  await audit(user, 'LOAN_REPAYMENT_LINE_DELETE', 'loan_repayment', no, { lineId });
}

/* ------------------------------------------------------------ post */

export interface PostRepaymentResult { lines: number; paid: Cents; charged: Cents; balance: Cents; journalNos: string[] }

/** AL PostLoanRepayment. Every line's balances are re-read live; nothing from the snapshot is trusted. */
export async function postLoanRepayment(no: string, user: Actor): Promise<PostRepaymentResult> {
  const result = await tx(async () => {
    const header = await one<LoanRepayment>('SELECT * FROM loan_repayment WHERE no = ? FOR UPDATE', no);
    if (!header) throw new AppError('Loan repayment not found', 'NOT_FOUND');
    if (header.posted) throw new AppError('This loan repayment has already been posted', 'VALIDATION');
    const lines = await all<LoanRepaymentLine>('SELECT * FROM loan_repayment_line WHERE repayment_no = ? ORDER BY id', no);
    if (!lines.length) throw new AppError('Add at least one loan to pay before posting', 'VALIDATION');
    await assertMemberNotDormant(header.member_id, 'a loan repayment');

    // The source is locked for the whole document: every line's repay() and charge draw on it.
    const src = await lockAccount(header.savings_account_id);
    if (!src) throw new AppError('Source account not found', 'NOT_FOUND');
    if (src.status !== 'ACTIVE') throw new AppError(`The source account is ${src.status}`, 'VALIDATION');
    const needed = lines.reduce((s, l) => s + Number(l.payment_amount) + Number(l.charge_amount), 0);
    const available = Math.max(src.balance - src.hold_amount - src.min_balance, 0);
    if (needed > available) {
      throw new AppError(`You cannot overdraw the member's account: ${(needed / 100).toFixed(2)} needed, ${(available / 100).toFixed(2)} available`, 'INSUFFICIENT_FUNDS');
    }

    const vd = header.posting_date || await resolvePostingDate(user);
    const journalNos: string[] = [];
    let paid = 0;
    let charged = 0;
    let balance = src.balance;
    for (const line of lines) {
      const amount = Number(line.payment_amount);
      const res = await repay({
        loanId: line.loan_id, amount, channel: 'SYSTEM', fromSavingsAccountId: header.savings_account_id, valueDate: vd,
        description: header.description?.trim() || `Loan repayment ${no}`, user, idempotencyKey: `LOAN_REPAYMENT-${no}-${line.id}`,
      });
      journalNos.push(res.journal_no);
      paid += amount;
      const jid = (await one<{ id: number }>('SELECT id FROM journal WHERE journal_no = ?', res.journal_no))?.id ?? null;
      let chargeJournalId: number | null = null;
      if (line.charge_id && Number(line.charge_amount) > 0) {
        // repay() moved the balance through its own lock on the same row inside this transaction;
        // re-read before the charge so applyBalance's version guard sees the row as it now is.
        const fresh = (await lockAccount(header.savings_account_id))!;
        const posted = await postTransactionCharges({
          transactionChargeId: line.charge_id, baseAmount: amount, debitAccountCode: fresh.gl_control_id,
          valueDate: vd, module: 'LOAN', eventType: 'LOAN_REPAYMENT_CHARGE', memberId: header.member_id,
          description: `Loan repayment charge — ${no}`, reference: no, user, idempotencyKey: `LOAN_REPAYMENT-CHG-${no}-${line.id}`,
        });
        if (posted) {
          const c = posted.charges.reduce((s, x) => s + x.amount, 0);
          balance = await applyBalance(fresh, -c, { activityDate: vd });
          await run(
            `INSERT INTO txn (txn_ref, value_date, created_at, module, txn_type, member_id, savings_account_id,
               amount, running_balance, channel, description, journal_id, created_by)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            await nextSequence('TXN'), vd, new Date().toISOString(), 'SAVINGS', 'FEE', header.member_id,
            header.savings_account_id, -c, balance, 'SYSTEM', `Loan repayment charge — ${no}`, posted.journal.id, user.username,
          );
          charged += c;
          chargeJournalId = posted.journal.id;
          journalNos.push(posted.journal.journal_no);
        }
      }
      await run('UPDATE loan_repayment_line SET journal_id = ?, charge_journal_id = ?, charge_amount = ? WHERE id = ?',
        jid, chargeJournalId, chargeJournalId ? line.charge_amount : 0, line.id);
    }
    balance = (await one<{ balance: Cents }>('SELECT balance FROM savings_account WHERE id = ?', header.savings_account_id))!.balance;
    await run('UPDATE loan_repayment SET posted = true, posted_at = ?, posted_by = ? WHERE no = ?', new Date().toISOString(), user.username, no);
    await audit(user, 'LOAN_REPAYMENT_POST', 'loan_repayment', no, { lines: lines.length, paid, charged, journalNos });
    return { lines: lines.length, paid, charged, balance, journalNos };
  });

  // AL sends the member an SMS after posting — outside the transaction, never blocking it.
  const view = await getLoanRepayment(no);
  const phone = view ? (await one<{ phone: string | null }>('SELECT phone FROM member WHERE id = ?', view.member_id))?.phone : null;
  if (view && phone) {
    void sendSms({
      to: phone, source: 'TELLER_LOAN_REP', reference: { type: 'LOAN_REPAYMENT', no },
      message: `Dear ${view.member_first_name}, your ${view.account_product_name} account ${view.account_no} has been debited with ${(result.paid / 100).toFixed(2)} to pay your loan(s). Ref ${no}.`,
    }).catch(() => undefined);
  }
  return result;
}
