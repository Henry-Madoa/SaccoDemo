/*
 * Loan-loss provisioning — the monthly allowance movement behind the risk classification.
 *
 * lib/reports.ts already computes the provision the SASRA-shaped classification calls for
 * (PROVISION_RATE per class × the class's outstanding principal). Until now that was a report
 * figure only; nothing ever reached the ledger. A provisioning run compares that required
 * allowance with what the allowance account currently carries and posts the difference:
 *
 *     required > carried   DR Impairment expense   / CR Allowance for loan losses
 *     required < carried   DR Allowance            / CR Impairment expense   (a release)
 *
 * so the balance sheet always carries the allowance the book's classification implies and the
 * P&L only ever sees the month's change. One run per calendar month (loan_provision_run.period
 * is unique); re-running in the same month refuses, so a nightly job that fires every day only
 * posts once. Both accounts come from Sacco Setup; without them the run is a no-op that says so.
 *
 * A write-off (lib/loanWriteOffs.ts) charges the allowance, not the expense, when this is set up —
 * the loss was provided for; the write-off just uses the provision.
 */
import { one, all, run, tx, audit } from './db.ts';
import { AppError } from './errors.ts';
import { postJournal } from './accounting.ts';
import { getOrg } from './org.ts';
import { getPortfolioAtRisk } from './reports.ts';
import { today } from './format.ts';
import type { Actor, Cents, IsoDate, LoanProvisionRun } from './types.ts';

export interface ProvisioningSummary { period: string; required: Cents; previous: Cents; movement: Cents; journalNo: string | null; skipped?: string }

/** What the allowance account carries now — its stored (LCY) balance. */
async function allowanceCarried(accountId: number): Promise<Cents> {
  const row = await one<{ balance: Cents; type: string }>('SELECT balance, type FROM gl_account WHERE id = ?', accountId);
  if (!row) throw new AppError('The loan-loss allowance account no longer exists', 'NOT_FOUND');
  // A contra-asset carried as an ASSET account has a credit (negative) natural balance; either
  // way the allowance "carried" is the credit amount.
  return row.type === 'ASSET' ? -Number(row.balance) : Number(row.balance);
}

/** Post the month's movement. `asOf` defaults to today; the period is its calendar month. */
export async function runProvisioning(user: Actor, asOf: IsoDate = today()): Promise<ProvisioningSummary> {
  const period = asOf.slice(0, 7);
  const org = await getOrg();
  if (!org?.loan_impairment_expense_account_id || !org.loan_loss_allowance_account_id) {
    return { period, required: 0, previous: 0, movement: 0, journalNo: null, skipped: 'Provisioning accounts are not set up (Admin Centre → Sacco Setup → Loan Collections)' };
  }
  const already = await one<LoanProvisionRun>('SELECT * FROM loan_provision_run WHERE period = ?', period);
  if (already) {
    return { period, required: Number(already.required), previous: Number(already.previous), movement: Number(already.movement), journalNo: null, skipped: `Already provisioned for ${period}` };
  }
  const par = await getPortfolioAtRisk();
  const required = par.totalProvision;
  const previous = await allowanceCarried(org.loan_loss_allowance_account_id);
  const movement = required - previous;
  return tx(async () => {
    let journalId: number | null = null;
    let journalNo: string | null = null;
    if (movement !== 0) {
      const j = await postJournal({
        valueDate: asOf, module: 'LOAN', eventType: 'PROVISION',
        description: `Loan-loss provision ${period} — allowance ${movement > 0 ? 'increase' : 'release'}`,
        reference: `PROV-${period}`, user, idempotencyKey: `LOAN_PROVISION-${period}`,
        lines: movement > 0
          ? [
            { account: org.loan_impairment_expense_account_id!, debit: movement, credit: 0, narration: 'Impairment charge' },
            { account: org.loan_loss_allowance_account_id!, debit: 0, credit: movement, narration: 'Allowance for loan losses' },
          ]
          : [
            { account: org.loan_loss_allowance_account_id!, debit: -movement, credit: 0, narration: 'Allowance released' },
            { account: org.loan_impairment_expense_account_id!, debit: 0, credit: -movement, narration: 'Impairment released' },
          ],
      });
      journalId = j.id;
      journalNo = j.journal_no;
    }
    await run(
      'INSERT INTO loan_provision_run (period, as_of, required, previous, movement, breakdown, journal_id, run_at, run_by) VALUES (?,?,?,?,?,?,?,?,?)',
      period, asOf, required, previous, movement, JSON.stringify(par.rows), journalId, new Date().toISOString(), user.username,
    );
    await audit(user, 'LOAN_PROVISIONING_RUN', 'loan_provision_run', period, { required, previous, movement, journalNo });
    return { period, required, previous, movement, journalNo };
  });
}

export const listProvisionRuns = (): Promise<LoanProvisionRun[]> =>
  all<LoanProvisionRun>('SELECT * FROM loan_provision_run ORDER BY period DESC');
