/*
 * Loan Recovery — AL Tab52204057 "Loan Recovery Header", Tab52204105 "Loan Recovey Accounts",
 * Tab52204086 "Loan Recovery Lines", Pages 52204151-153 / 184, Cod52204008.PopulateGuarantorRatios /
 * PostLoanRecovery / GetMemberDeposits.
 *
 * The last step of collections on a defaulted loan (after the demand notices of
 * lib/defaulterNotices.ts): a maker-checker document that settles what the loan owes from
 *   1. the defaulter's own non-withdrawable deposits ("Loan Recovery Accounts", AL's own
 *      Loan Recovery Priority order — here account order), and, for anything still short,
 *   2. the loan's guarantors, pro rata to what each guaranteed — either straight from the
 *      guarantor's deposits (DEPOSITS) or, the AL default, as a Guarantor Liability Loan raised on
 *      the guarantor for their share on the Defaulter Loan Product (Sacco Setup), which they
 *      then repay like any other loan.
 * "Apportion" fills those in; an officer can then edit amounts and types before sending for
 * approval. Posting is one journal:
 *      DR  each deposit account's control          (self + DEPOSITS guarantors)
 *      DR  the liability loan product's receivable (GUARANTOR_LIABILITY_LOAN guarantors)
 *      CR  penalty income / interest income / the defaulted loan's receivable
 * with the recovered total run through the same waterfall as a repayment.
 *
 * What is "owed" — the two places this port reads the AL differently, on purpose:
 *   - Loan Balance here is principal + penalty + interest that has FALLEN DUE by the posting
 *     date, not the loan's whole interest_balance (which in this system already holds every
 *     future scheduled instalment's interest). Recovering unearned future interest from a
 *     defaulter would be wrong; when a recovery clears the principal the rest of the scheduled
 *     interest is waived and the loan closes — AL closes on "Loan Balance" = 0 likewise.
 *   - Accrued Interest (AL GetProratedInterest) is the part-period interest since the last due
 *     date, pro-rated off the next instalment's interest rather than re-computed from a daily
 *     rate, so it can never exceed what that instalment would have charged.
 */
import {
  one, all, run, tx, nextSequence, audit, hasAnyRow,
} from './db.ts';
import { AppError, PostingError } from './errors.ts';
import { postJournal } from './accounting.ts';
import { lockAccount, applyBalance } from './savings.ts';
import { getOrg } from './org.ts';
import { allocateRepayment, buildSchedule, daysBetween, repaymentStartDate, addMonths } from './loans.ts';
import { findMatchingWorkflow, findPendingRoutedTask, pickConditionFields, startWorkflow } from './workflow.ts';
import { buildFilterClause, type FilterCondition, type FilterFieldDef } from './listFilters.ts';
import { buildOrderClause, type SortState } from './listSort.ts';
import type {
  Actor, Cents, GuarantorRecoveryType, IsoDate, JournalLineInput, LoanProduct, LoanRecovery, LoanRecoveryAccount,
  LoanRecoveryAccountView, LoanRecoveryLine, LoanRecoveryLineView, LoanRecoveryView, LoanScheduleRow,
} from './types.ts';

export type RecoveryView = 'open' | 'pending' | 'approved' | 'processed';

const VIEW_CLAUSE: Record<RecoveryView, string> = {
  open: "r.status = 'Open'",
  pending: "r.status = 'Pending Approval'",
  approved: "r.status = 'Approved' AND r.processed = false",
  processed: 'r.processed = true',
};

export const RECOVERY_TYPES: { value: GuarantorRecoveryType; label: string }[] = [
  { value: 'GUARANTOR_LIABILITY_LOAN', label: 'Guarantor liability loan' },
  { value: 'DEPOSITS', label: 'From deposits' },
];
export const recoveryTypeLabel = (t: string): string => RECOVERY_TYPES.find((x) => x.value === t)?.label ?? t;

const SELECT_ROW = `
  SELECT r.*,
         m.member_no, m.first_name AS member_first_name, m.last_name AS member_last_name,
         l.loan_no, l.status AS loan_status, p.code AS product_code, p.name AS product_name,
         j.journal_no,
         COALESCE((SELECT SUM(a.recovery_amount) FROM loan_recovery_account a WHERE a.recovery_no = r.no), 0) AS self_recovery_amount,
         COALESCE((SELECT SUM(x.recovery_amount) FROM loan_recovery_line x WHERE x.recovery_no = r.no AND x.recovery_type = 'DEPOSITS'), 0) AS guarantor_deposit_recovery,
         COALESCE((SELECT SUM(x.recovery_amount) FROM loan_recovery_line x WHERE x.recovery_no = r.no AND x.recovery_type = 'GUARANTOR_LIABILITY_LOAN'), 0) AS guarantor_liability_recovery
  FROM loan_recovery r
  JOIN member m ON m.id = r.member_id
  JOIN loan l ON l.id = r.loan_id
  JOIN loan_product p ON p.id = l.product_id
  LEFT JOIN journal j ON j.id = r.journal_id`;

export const RECOVERY_FILTER_FIELDS: FilterFieldDef[] = [
  { key: 'no', label: 'No.', type: 'text', column: 'r.no' },
  { key: 'member_id', label: 'Member', type: 'select', column: 'm.id' },
  { key: 'loan_no', label: 'Loan No.', type: 'text', column: 'l.loan_no' },
  { key: 'posting_date', label: 'Posting Date', type: 'date', column: 'r.posting_date' },
  { key: 'created_by', label: 'Created By', type: 'text', column: 'r.created_by' },
];
const SORT_COLUMNS: Record<string, string> = {
  no: 'r.no', member: 'm.first_name', loan: 'l.loan_no', recoverable: 'r.total_recoverable', status: 'r.status', posting_date: 'r.posting_date',
};

export interface ListRecoveriesOptions { view?: RecoveryView; search?: string; filters?: FilterCondition[]; sort?: SortState | null }

export const listLoanRecoveries = ({ view, search = '', filters = [], sort = null }: ListRecoveriesOptions = {}): Promise<LoanRecoveryView[]> => {
  const { clause, params } = buildFilterClause(RECOVERY_FILTER_FIELDS, filters);
  const orderBy = buildOrderClause(SORT_COLUMNS, sort, 'r.no DESC');
  return all<LoanRecoveryView>(
    `${SELECT_ROW}
     WHERE (r.no ILIKE @like OR m.member_no ILIKE @like OR m.first_name ILIKE @like OR m.last_name ILIKE @like OR l.loan_no ILIKE @like)
       ${view ? `AND ${VIEW_CLAUSE[view]}` : ''} ${clause}
     ${orderBy}`,
    { like: `%${String(search).trim()}%`, ...params },
  );
};

export const getLoanRecovery = (no: string): Promise<LoanRecoveryView | undefined> =>
  one<LoanRecoveryView>(`${SELECT_ROW} WHERE r.no = ?`, no);

export const hasAnyLoanRecoveries = (view?: RecoveryView): Promise<boolean> =>
  hasAnyRow('loan_recovery r', view ? VIEW_CLAUSE[view] : undefined);

export async function getAdjacentRecoveryNos(no: string, view?: RecoveryView): Promise<{ prevNo: string | null; nextNo: string | null }> {
  const clause = view ? `AND ${VIEW_CLAUSE[view]}` : '';
  const [prev, next] = await Promise.all([
    one<{ no: string }>(`SELECT r.no FROM loan_recovery r WHERE r.no < ? ${clause} ORDER BY r.no DESC LIMIT 1`, no),
    one<{ no: string }>(`SELECT r.no FROM loan_recovery r WHERE r.no > ? ${clause} ORDER BY r.no ASC LIMIT 1`, no),
  ]);
  return { prevNo: prev?.no ?? null, nextNo: next?.no ?? null };
}

export const listLoanRecoveryAccounts = (no: string): Promise<LoanRecoveryAccountView[]> =>
  all<LoanRecoveryAccountView>(
    `SELECT a.*, sa.account_no, sp.name AS product_name, sa.balance AS live_balance
     FROM loan_recovery_account a JOIN savings_account sa ON sa.id = a.savings_account_id JOIN savings_product sp ON sp.id = sa.product_id
     WHERE a.recovery_no = ? ORDER BY a.id`, no,
  );

export const listLoanRecoveryLines = (no: string): Promise<LoanRecoveryLineView[]> =>
  all<LoanRecoveryLineView>(
    `SELECT x.*, m.member_no, m.first_name AS member_first_name, m.last_name AS member_last_name,
            p.code AS product_code, p.name AS product_name, sa.account_no, cl.loan_no AS created_loan_no
     FROM loan_recovery_line x
     JOIN member m ON m.id = x.member_id
     LEFT JOIN loan_product p ON p.id = x.product_id
     LEFT JOIN savings_account sa ON sa.id = x.savings_account_id
     LEFT JOIN loan cl ON cl.id = x.created_loan_id
     WHERE x.recovery_no = ? ORDER BY x.id`, no,
  );

/** Every recovery raised on a loan — for the loan card. */
export const listLoanRecoveryHistory = (loanId: number): Promise<LoanRecoveryView[]> =>
  all<LoanRecoveryView>(`${SELECT_ROW} WHERE r.loan_id = ? ORDER BY r.no DESC`, loanId);

/** AL's TableRelation on Loan No.: the member's disbursed loans with a balance. */
export const recoverableLoansForMember = (memberId: number): Promise<{ id: number; loan_no: string; product_name: string; principal_balance: Cents; classification: string; days_in_arrears: number }[]> =>
  all(
    `SELECT l.id, l.loan_no, p.name AS product_name, l.principal_balance, l.classification, l.days_in_arrears
     FROM loan l JOIN loan_product p ON p.id = l.product_id
     WHERE l.member_id = ? AND l.status = 'DISBURSED' AND l.principal_balance > 0 ORDER BY l.days_in_arrears DESC, l.loan_no`,
    memberId,
  );

/* ------------------------------------------------------------ figures */

export interface RecoveryFigures { loanBalance: Cents; accruedInterest: Cents; totalRecoverable: Cents; memberDeposits: Cents }

/** AL GetMemberDeposits — the member's Non-Withdrawable Deposit balances ("Total Deposits"), never negative. */
export async function memberDeposits(memberId: number): Promise<Cents> {
  const r = await one<{ s: Cents }>(
    `SELECT COALESCE(SUM(sa.balance),0) s FROM savings_account sa JOIN savings_product sp ON sp.id = sa.product_id
     WHERE sa.member_id = ? AND sa.status = 'ACTIVE' AND sp.category = 'NON WITHDRAWABLE DEPOSIT'`, memberId,
  );
  return Math.max(Number(r?.s ?? 0), 0);
}

/** The member's non-withdrawable accounts a recovery can draw on, in AL's priority order (here account order). */
export const recoveryAccountsForMember = (memberId: number): Promise<{ id: number; account_no: string; product_name: string; balance: Cents }[]> =>
  all(
    `SELECT sa.id, sa.account_no, sp.name AS product_name, sa.balance
     FROM savings_account sa JOIN savings_product sp ON sp.id = sa.product_id
     WHERE sa.member_id = ? AND sa.status = 'ACTIVE' AND sp.category = 'NON WITHDRAWABLE DEPOSIT' AND sa.balance > 0
     ORDER BY sa.id`, memberId,
  );

/** What the loan owes at `asOf` — see the module header for how this reads the AL. */
export async function recoveryFigures(loanId: number, asOf: IsoDate): Promise<RecoveryFigures & { memberId: number; status: string; principal: Cents; penalty: Cents; interestDue: Cents }> {
  const loan = await one<{ member_id: number; status: string; principal_balance: Cents; penalty_balance: Cents; first_due_date: IsoDate | null }>(
    'SELECT member_id, status, principal_balance, penalty_balance, first_due_date FROM loan WHERE id = ?', loanId,
  );
  if (!loan) throw new AppError('Loan not found', 'NOT_FOUND');
  const due = await one<{ s: Cents }>(
    `SELECT COALESCE(SUM(interest_due - interest_paid),0) s FROM loan_schedule WHERE loan_id = ? AND due_date <= ? AND status <> 'PAID'`, loanId, asOf,
  );
  const interestDue = Math.max(Number(due?.s ?? 0), 0);
  // Pro-rated: the next instalment's interest × (days since the previous due date ÷ days in that period).
  const next = await one<{ due_date: IsoDate; interest_due: Cents; interest_paid: Cents; installment_no: number }>(
    `SELECT due_date, interest_due, interest_paid, installment_no FROM loan_schedule WHERE loan_id = ? AND due_date > ? AND status <> 'PAID' ORDER BY due_date LIMIT 1`, loanId, asOf,
  );
  let accrued = 0;
  if (next) {
    const prev = await one<{ due_date: IsoDate }>('SELECT due_date FROM loan_schedule WHERE loan_id = ? AND installment_no < ? ORDER BY installment_no DESC LIMIT 1', loanId, next.installment_no);
    const from = prev?.due_date ?? addMonths(next.due_date, -1);
    const span = Math.max(daysBetween(from, next.due_date), 1);
    const elapsed = Math.min(Math.max(daysBetween(from, asOf), 0), span);
    accrued = Math.max(Math.round(Number(next.interest_due) * elapsed / span) - Number(next.interest_paid), 0);
  }
  const principal = Number(loan.principal_balance);
  const penalty = Number(loan.penalty_balance);
  const loanBalance = principal + penalty + interestDue;
  return {
    memberId: loan.member_id, status: loan.status, principal, penalty, interestDue,
    loanBalance, accruedInterest: accrued, totalRecoverable: loanBalance + accrued, memberDeposits: await memberDeposits(loan.member_id),
  };
}

/* ------------------------------------------------------------ header */

export interface RecoveryInput { memberId: number; loanId: number; postingDate: IsoDate; reason?: string | null }

async function assertHeader(input: RecoveryInput): Promise<ReturnType<typeof recoveryFigures>> {
  if (!input.memberId) throw new AppError('Member is required', 'VALIDATION');
  if (!input.loanId) throw new AppError('A loan is required', 'VALIDATION');
  if (!input.postingDate) throw new AppError('A posting date is required', 'VALIDATION');
  const f = await recoveryFigures(input.loanId, input.postingDate);
  if (f.memberId !== input.memberId) throw new AppError('That loan does not belong to this member', 'VALIDATION');
  if (f.status !== 'DISBURSED') throw new AppError(`Loan is ${f.status} — there is nothing to recover`, 'VALIDATION');
  if (f.totalRecoverable <= 0) throw new AppError('The loan has nothing outstanding to recover', 'VALIDATION');
  return f;
}

export async function createLoanRecovery(input: RecoveryInput, user: Actor): Promise<{ no: string }> {
  const f = await assertHeader(input);
  const no = await nextSequence('LOAN_RECOVERY');
  await run(
    `INSERT INTO loan_recovery (no, member_id, loan_id, posting_date, loan_balance, accrued_interest, total_recoverable, member_deposits, reason, created_at, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    no, input.memberId, input.loanId, input.postingDate, f.loanBalance, f.accruedInterest, f.totalRecoverable, f.memberDeposits,
    input.reason?.trim() || null, new Date().toISOString(), user.username,
  );
  await audit(user, 'LOAN_RECOVERY_CREATE', 'loan_recovery', no, { loanId: input.loanId, totalRecoverable: f.totalRecoverable });
  return { no };
}

async function openRecovery(no: string, user: Actor | null): Promise<LoanRecovery> {
  const r = await one<LoanRecovery>('SELECT * FROM loan_recovery WHERE no = ?', no);
  if (!r) throw new AppError('Loan recovery not found', 'NOT_FOUND');
  if (r.status !== 'Open') throw new AppError('Only an open recovery can be changed', 'VALIDATION');
  if (user && r.created_by !== user.username) throw new AppError('Only the person who created this recovery can change it', 'NOT_CREATOR');
  return r;
}

export async function updateLoanRecovery(no: string, input: RecoveryInput, user: Actor): Promise<LoanRecoveryView> {
  const before = await openRecovery(no, user);
  const f = await assertHeader(input);
  await tx(async () => {
    if (before.loan_id !== input.loanId || before.member_id !== input.memberId) {
      await run('DELETE FROM loan_recovery_account WHERE recovery_no = ?', no);
      await run('DELETE FROM loan_recovery_line WHERE recovery_no = ?', no);
    }
    await run(
      `UPDATE loan_recovery SET member_id = ?, loan_id = ?, posting_date = ?, loan_balance = ?, accrued_interest = ?, total_recoverable = ?, member_deposits = ?, reason = ? WHERE no = ?`,
      input.memberId, input.loanId, input.postingDate, f.loanBalance, f.accruedInterest, f.totalRecoverable, f.memberDeposits, input.reason?.trim() || null, no,
    );
  });
  await audit(user, 'LOAN_RECOVERY_UPDATE', 'loan_recovery', no, {});
  return (await getLoanRecovery(no))!;
}

export async function deleteLoanRecovery(no: string, user: Actor): Promise<void> {
  await openRecovery(no, user);
  await run('DELETE FROM loan_recovery WHERE no = ?', no);
  await audit(user, 'LOAN_RECOVERY_DELETE', 'loan_recovery', no, {});
}

/* ------------------------------------------------------------ apportion */

export interface ApportionResult { accounts: number; guarantors: number; selfRecovery: Cents; guarantorRecovery: Cents; shortfall: Cents }

/** AL PopulateGuarantorRatios — "Aportion Loan Balance". */
export async function apportionLoanRecovery(no: string, user: Actor): Promise<ApportionResult> {
  const r = await openRecovery(no, user);
  const org = await getOrg();
  return tx(async () => {
    await run('DELETE FROM loan_recovery_account WHERE recovery_no = ?', no);
    await run('DELETE FROM loan_recovery_line WHERE recovery_no = ?', no);
    let left = Number(r.total_recoverable);
    let accounts = 0;
    let selfRecovery = 0;
    for (const a of await recoveryAccountsForMember(r.member_id)) {
      if (left <= 0) break;
      const take = Math.min(Number(a.balance), left);
      await run('INSERT INTO loan_recovery_account (recovery_no, savings_account_id, current_balance, recovery_amount) VALUES (?,?,?,?)', no, a.id, a.balance, take);
      left -= take; selfRecovery += take; accounts++;
    }
    let guarantors = 0;
    let guarantorRecovery = 0;
    if (left > 0) {
      const gs = await all<{ member_id: number; amount: Cents }>(
        "SELECT member_id, amount FROM loan_guarantor WHERE loan_id = ? AND status = 'COMMITTED' AND member_id <> ? ORDER BY id", r.loan_id, r.member_id,
      );
      const total = gs.reduce((s, g) => s + Number(g.amount), 0);
      if (gs.length && total > 0) {
        const shortfall = left;
        let allocated = 0;
        for (const [i, g] of gs.entries()) {
          // Pro rata to the guarantee; the last guarantor absorbs the rounding so the shares sum exactly.
          const share = i === gs.length - 1 ? shortfall - allocated : Math.round(shortfall * Number(g.amount) / total);
          allocated += share;
          const outstanding = Math.max(Number(g.amount), 0);
          await run(
            `INSERT INTO loan_recovery_line (recovery_no, member_id, member_deposits, outstanding_guarantee, recovery_type, recovery_amount, product_id)
             VALUES (?,?,?,?,?,?,?)`,
            no, g.member_id, await memberDeposits(g.member_id), outstanding, 'GUARANTOR_LIABILITY_LOAN', share, org?.defaulter_loan_product_id ?? null,
          );
          guarantors++; guarantorRecovery += share;
        }
        left = 0;
      }
    }
    await audit(user, 'LOAN_RECOVERY_APPORTION', 'loan_recovery', no, { accounts, guarantors, selfRecovery, guarantorRecovery, shortfall: left });
    return { accounts, guarantors, selfRecovery, guarantorRecovery, shortfall: left };
  });
}

/* ------------------------------------------------------------ edit sources */

async function assertTotalWithinRecoverable(no: string, exclude: { accountId?: number; lineId?: number }, adding: Cents): Promise<void> {
  const r = (await one<LoanRecovery>('SELECT * FROM loan_recovery WHERE no = ?', no))!;
  const a = (await one<{ s: Cents }>('SELECT COALESCE(SUM(recovery_amount),0) s FROM loan_recovery_account WHERE recovery_no = ? AND id <> COALESCE(?, -1)', no, exclude.accountId ?? null))!.s;
  const l = (await one<{ s: Cents }>('SELECT COALESCE(SUM(recovery_amount),0) s FROM loan_recovery_line WHERE recovery_no = ? AND id <> COALESCE(?, -1)', no, exclude.lineId ?? null))!.s;
  if (Number(a) + Number(l) + adding > Number(r.total_recoverable)) {
    throw new AppError(`The sources would recover ${((Number(a) + Number(l) + adding) / 100).toFixed(2)} but only ${(Number(r.total_recoverable) / 100).toFixed(2)} is recoverable`, 'VALIDATION');
  }
}

export async function setRecoveryAccountAmount(no: string, accountId: number, amount: Cents, user: Actor): Promise<void> {
  await openRecovery(no, user);
  const a = await one<LoanRecoveryAccount & { balance: Cents }>(
    'SELECT a.*, sa.balance FROM loan_recovery_account a JOIN savings_account sa ON sa.id = a.savings_account_id WHERE a.id = ? AND a.recovery_no = ?', accountId, no,
  );
  if (!a) throw new AppError('Recovery account not found', 'NOT_FOUND');
  const amt = Math.round(amount);
  if (amt < 0) throw new AppError('Amount cannot be negative', 'VALIDATION');
  if (amt > Number(a.balance)) throw new AppError(`Only ${(Number(a.balance) / 100).toFixed(2)} is in that account`, 'VALIDATION');
  await assertTotalWithinRecoverable(no, { accountId }, amt);
  await run('UPDATE loan_recovery_account SET recovery_amount = ?, current_balance = ? WHERE id = ?', amt, a.balance, accountId);
  await audit(user, 'LOAN_RECOVERY_ACCOUNT_UPDATE', 'loan_recovery', no, { accountId, amount: amt });
}

export async function addRecoveryAccount(no: string, savingsAccountId: number, amount: Cents, user: Actor): Promise<void> {
  const r = await openRecovery(no, user);
  const acct = await one<{ member_id: number; balance: Cents; status: string; category: string }>(
    'SELECT sa.member_id, sa.balance, sa.status, sp.category FROM savings_account sa JOIN savings_product sp ON sp.id = sa.product_id WHERE sa.id = ?', savingsAccountId,
  );
  if (!acct) throw new AppError('Savings account not found', 'NOT_FOUND');
  if (acct.member_id !== r.member_id) throw new AppError('That account does not belong to the defaulting member', 'VALIDATION');
  if (acct.status !== 'ACTIVE') throw new AppError(`The account is ${acct.status}`, 'VALIDATION');
  if (await one('SELECT 1 FROM loan_recovery_account WHERE recovery_no = ? AND savings_account_id = ?', no, savingsAccountId)) {
    throw new AppError('That account is already on this recovery', 'DUPLICATE');
  }
  const amt = Math.round(amount);
  if (!(amt > 0)) throw new AppError('Amount must be greater than zero', 'VALIDATION');
  if (amt > Number(acct.balance)) throw new AppError(`Only ${(Number(acct.balance) / 100).toFixed(2)} is in that account`, 'VALIDATION');
  await assertTotalWithinRecoverable(no, {}, amt);
  await run('INSERT INTO loan_recovery_account (recovery_no, savings_account_id, current_balance, recovery_amount) VALUES (?,?,?,?)', no, savingsAccountId, acct.balance, amt);
  await audit(user, 'LOAN_RECOVERY_ACCOUNT_ADD', 'loan_recovery', no, { savingsAccountId, amount: amt });
}

export async function removeRecoveryAccount(no: string, accountId: number, user: Actor): Promise<void> {
  await openRecovery(no, user);
  await run('DELETE FROM loan_recovery_account WHERE id = ? AND recovery_no = ?', accountId, no);
  await audit(user, 'LOAN_RECOVERY_ACCOUNT_REMOVE', 'loan_recovery', no, { accountId });
}

export interface RecoveryLineInput { recoveryType: GuarantorRecoveryType; amount: Cents; savingsAccountId?: number | null; productId?: number | null }

export async function setRecoveryLine(no: string, lineId: number, input: RecoveryLineInput, user: Actor): Promise<void> {
  await openRecovery(no, user);
  const line = await one<LoanRecoveryLine>('SELECT * FROM loan_recovery_line WHERE id = ? AND recovery_no = ?', lineId, no);
  if (!line) throw new AppError('Recovery line not found', 'NOT_FOUND');
  if (!RECOVERY_TYPES.some((t) => t.value === input.recoveryType)) throw new AppError('Invalid recovery type', 'VALIDATION');
  const amt = Math.round(input.amount);
  if (amt < 0) throw new AppError('Amount cannot be negative', 'VALIDATION');
  await assertTotalWithinRecoverable(no, { lineId }, amt);
  let savingsAccountId: number | null = null;
  let productId: number | null = null;
  if (input.recoveryType === 'DEPOSITS') {
    // Straight from the guarantor's non-withdrawable deposits — the account named, or their first one.
    const accounts = await recoveryAccountsForMember(line.member_id);
    const chosen = input.savingsAccountId ? accounts.find((a) => a.id === Number(input.savingsAccountId)) : accounts[0];
    if (!chosen) throw new AppError('The guarantor has no non-withdrawable deposit account with a balance to recover from', 'VALIDATION');
    if (amt > Number(chosen.balance)) throw new AppError(`Only ${(Number(chosen.balance) / 100).toFixed(2)} is in ${chosen.account_no}`, 'VALIDATION');
    savingsAccountId = chosen.id;
  } else {
    productId = input.productId ? Number(input.productId) : ((await getOrg())?.defaulter_loan_product_id ?? null);
    if (!productId) throw new AppError('No Defaulter Loan Product is set up (Admin Centre → Sacco Setup) — pick a product for the liability loan', 'VALIDATION');
    const p = await one<{ status: string }>('SELECT status FROM loan_product WHERE id = ?', productId);
    if (!p || p.status !== 'ACTIVE') throw new AppError('The liability loan product is not active', 'VALIDATION');
  }
  await run(
    'UPDATE loan_recovery_line SET recovery_type = ?, recovery_amount = ?, savings_account_id = ?, product_id = ? WHERE id = ?',
    input.recoveryType, amt, savingsAccountId, productId, lineId,
  );
  await audit(user, 'LOAN_RECOVERY_LINE_UPDATE', 'loan_recovery', no, { lineId, type: input.recoveryType, amount: amt });
}

export async function removeRecoveryLine(no: string, lineId: number, user: Actor): Promise<void> {
  await openRecovery(no, user);
  await run('DELETE FROM loan_recovery_line WHERE id = ? AND recovery_no = ?', lineId, no);
  await audit(user, 'LOAN_RECOVERY_LINE_REMOVE', 'loan_recovery', no, { lineId });
}

/* -------------------------------------------------------------- maker-checker */

async function assertPostable(no: string): Promise<{ r: LoanRecovery; total: Cents }> {
  const r = await one<LoanRecovery>('SELECT * FROM loan_recovery WHERE no = ?', no);
  if (!r) throw new AppError('Loan recovery not found', 'NOT_FOUND');
  const a = Number((await one<{ s: Cents }>('SELECT COALESCE(SUM(recovery_amount),0) s FROM loan_recovery_account WHERE recovery_no = ?', no))!.s);
  const l = Number((await one<{ s: Cents }>('SELECT COALESCE(SUM(recovery_amount),0) s FROM loan_recovery_line WHERE recovery_no = ?', no))!.s);
  const total = a + l;
  if (total <= 0) throw new AppError('Apportion the loan balance (or add a source) before continuing — nothing is being recovered', 'VALIDATION');
  if (total > Number(r.total_recoverable)) throw new AppError('The sources exceed what is recoverable', 'VALIDATION');
  const badLine = await one<{ id: number }>(
    "SELECT id FROM loan_recovery_line WHERE recovery_no = ? AND recovery_amount > 0 AND ((recovery_type = 'DEPOSITS' AND savings_account_id IS NULL) OR (recovery_type = 'GUARANTOR_LIABILITY_LOAN' AND product_id IS NULL))", no,
  );
  if (badLine) throw new AppError('A guarantor line has no account (deposits) or product (liability loan) — open each line and set it', 'VALIDATION');
  return { r, total };
}

export async function submitLoanRecovery(no: string, user: Actor): Promise<{ autoApproved: boolean }> {
  const { r, total } = await assertPostable(no);
  if (r.status !== 'Open') throw new AppError('Only an open recovery can be submitted for approval', 'VALIDATION');
  if (!r.reason?.trim()) throw new AppError('A reason is required before sending for approval', 'VALIDATION');
  const matched = await findMatchingWorkflow('LOAN_RECOVERY', await pickConditionFields('LOAN_RECOVERY', r));
  if (!matched) throw new AppError('There is no enabled workflow for this document', 'NO_WORKFLOW');
  await tx(async () => {
    await run("UPDATE loan_recovery SET status = 'Pending Approval' WHERE no = ?", no);
    await startWorkflow(matched.workflow, matched.steps, { documentType: 'LOAN_RECOVERY', entityId: no, requestedBy: user.username, amount: total });
  });
  const after = await one<{ status: string }>('SELECT status FROM loan_recovery WHERE no = ?', no);
  return { autoApproved: after?.status === 'Approved' };
}

export async function cancelLoanRecoveryApproval(no: string, user: Actor): Promise<void> {
  const r = await one<Pick<LoanRecovery, 'status' | 'created_by'>>('SELECT status, created_by FROM loan_recovery WHERE no = ?', no);
  if (!r) throw new AppError('Loan recovery not found', 'NOT_FOUND');
  if (r.status !== 'Pending Approval') throw new AppError('Only a recovery pending approval can be recalled', 'VALIDATION');
  const routed = await findPendingRoutedTask('LOAN_RECOVERY', no);
  if ((routed?.requested_by ?? r.created_by) !== user.username) throw new AppError('Only the person who submitted this recovery can recall it', 'NOT_REQUESTER');
  await run("UPDATE loan_recovery SET status = 'Open' WHERE no = ?", no);
  await audit(user, 'LOAN_RECOVERY_CANCEL_APPROVAL', 'loan_recovery', no, {});
}

export async function approveLoanRecovery(no: string, user: Actor): Promise<void> {
  const r = await one<LoanRecovery>('SELECT * FROM loan_recovery WHERE no = ?', no);
  if (!r) throw new AppError('Loan recovery not found', 'NOT_FOUND');
  if (r.status !== 'Pending Approval') throw new AppError('Only a recovery pending approval can be approved', 'VALIDATION');
  await run("UPDATE loan_recovery SET status = 'Approved', decision_reason = NULL WHERE no = ?", no);
  await audit(user, 'LOAN_RECOVERY_APPROVE', 'loan_recovery', no, {});
}

export async function rejectLoanRecovery(no: string, reason: string | null, user: Actor): Promise<void> {
  if (!reason?.trim()) throw new AppError('A reason is required to reject', 'VALIDATION');
  const r = await one<LoanRecovery>('SELECT * FROM loan_recovery WHERE no = ?', no);
  if (!r) throw new AppError('Loan recovery not found', 'NOT_FOUND');
  if (r.status !== 'Pending Approval') throw new AppError('Only a recovery pending approval can be rejected', 'VALIDATION');
  await run("UPDATE loan_recovery SET status = 'Open', decision_reason = ? WHERE no = ?", reason, no);
  await audit(user, 'LOAN_RECOVERY_REJECT', 'loan_recovery', no, { reason });
}

export async function reopenLoanRecovery(no: string, user: Actor): Promise<void> {
  const r = await one<LoanRecovery>('SELECT * FROM loan_recovery WHERE no = ?', no);
  if (!r) throw new AppError('Loan recovery not found', 'NOT_FOUND');
  if (r.status !== 'Approved' || r.processed) throw new AppError('Only an approved, unposted recovery can be reopened', 'VALIDATION');
  await run("UPDATE loan_recovery SET status = 'Open' WHERE no = ?", no);
  await audit(user, 'LOAN_RECOVERY_REOPEN', 'loan_recovery', no, {});
}

/* ------------------------------------------------------------------- post */

export interface PostRecoveryResult {
  journalNo: string; recovered: Cents; penalty: Cents; interest: Cents; principal: Cents; closed: boolean;
  liabilityLoans: { loan_no: string; member_no: string; amount: Cents }[];
}

/** AL PostLoanRecovery. */
export async function postLoanRecovery(no: string, user: Actor): Promise<PostRecoveryResult> {
  return tx(async () => {
    const r = await one<LoanRecovery>('SELECT * FROM loan_recovery WHERE no = ? FOR UPDATE', no);
    if (!r) throw new AppError('Loan recovery not found', 'NOT_FOUND');
    if (r.status !== 'Approved') throw new AppError('Only an approved recovery can be posted', 'VALIDATION');
    if (r.processed) throw new AppError('This recovery has already been posted', 'VALIDATION');
    await assertPostable(no);
    const lockedLoan = await one<{ id: number; status: string; version: number }>('SELECT id, status, version FROM loan WHERE id = ? FOR UPDATE', r.loan_id);
    if (!lockedLoan || lockedLoan.status !== 'DISBURSED') throw new AppError('The loan is no longer disbursed', 'VALIDATION');
    const loan = (await one<{
      loan_no: string; member_id: number; product_id: number; gl_receivable_id: number; gl_interest_income_id: number; gl_penalty_income_id: number;
      principal_balance: Cents; interest_balance: Cents; penalty_balance: Cents; total_interest: Cents; interest_paid: Cents; principal_paid: Cents;
    }>(
      `SELECT l.loan_no, l.member_id, l.product_id, p.gl_receivable_id, p.gl_interest_income_id, p.gl_penalty_income_id,
              l.principal_balance, l.interest_balance, l.penalty_balance, l.total_interest, l.interest_paid, l.principal_paid
       FROM loan l JOIN loan_product p ON p.id = l.product_id WHERE l.id = ?`, r.loan_id,
    ))!;
    // The figures were approved against the loan as it stood; if it has moved since, stop.
    const live = await recoveryFigures(r.loan_id, r.posting_date);
    if (live.totalRecoverable !== Number(r.total_recoverable)) {
      throw new AppError('The loan’s balance has changed since this recovery was captured — reopen it, refresh the figures and resubmit', 'STALE_FIGURES');
    }
    const vd = r.posting_date;
    const accounts = await listLoanRecoveryAccounts(no);
    const lines = await listLoanRecoveryLines(no);
    const journalLines: JournalLineInput[] = [];
    const liabilityLoans: PostRecoveryResult['liabilityLoans'] = [];
    const memberTxns: { accountId: number; memberId: number; amount: Cents; balance: Cents; narration: string }[] = [];
    const narration = `Loan recovery ${no} — ${loan.loan_no}`;

    // 1. The defaulter's own deposits.
    for (const a of accounts) {
      const amt = Number(a.recovery_amount);
      if (amt <= 0) continue;
      const acct = await lockAccount(a.savings_account_id);
      if (!acct) throw new AppError(`Account ${a.account_no} not found`, 'NOT_FOUND');
      if (amt > acct.balance) throw new PostingError(`${acct.account_no} now holds only ${(acct.balance / 100).toFixed(2)}`, 'INSUFFICIENT_FUNDS');
      const bal = await applyBalance(acct, -amt, { activityDate: vd });
      journalLines.push({ account: acct.gl_control_id, debit: amt, credit: 0, narration: `Recovery from ${acct.account_no}` });
      memberTxns.push({ accountId: acct.id, memberId: acct.member_id, amount: amt, balance: bal, narration });
    }
    // 2. Guarantors.
    const org = await getOrg();
    for (const x of lines) {
      const amt = Number(x.recovery_amount);
      if (amt <= 0) continue;
      if (x.recovery_type === 'DEPOSITS') {
        const acct = await lockAccount(x.savings_account_id!);
        if (!acct) throw new AppError('Guarantor account not found', 'NOT_FOUND');
        if (amt > acct.balance) throw new PostingError(`${acct.account_no} (guarantor ${x.member_no}) now holds only ${(acct.balance / 100).toFixed(2)}`, 'INSUFFICIENT_FUNDS');
        const bal = await applyBalance(acct, -amt, { activityDate: vd });
        journalLines.push({ account: acct.gl_control_id, debit: amt, credit: 0, narration: `Guarantor recovery from ${acct.account_no}` });
        memberTxns.push({ accountId: acct.id, memberId: x.member_id, amount: amt, balance: bal, narration: `${narration} (guarantor)` });
      } else {
        const product = await one<LoanProduct>('SELECT * FROM loan_product WHERE id = ?', x.product_id ?? org?.defaulter_loan_product_id ?? 0);
        if (!product || product.status !== 'ACTIVE' || !product.gl_receivable_id) throw new AppError('The Defaulter Loan Product is missing or has no receivable account', 'VALIDATION');
        // AL: a new loan on the guarantor, already disbursed, classified Loss.
        const loanNo = await nextSequence('LOAN');
        const firstDue = repaymentStartDate(vd, product.repayment_cutoff_date);
        const sched = buildSchedule(amt, product.interest_rate, Math.max(product.max_term_months, 1), product.interest_method as 'REDUCING' | 'FLAT', firstDue);
        const info = await run(
          `INSERT INTO loan (loan_no, member_id, product_id, principal, interest_rate, interest_method, term_months, purpose, status,
             applied_date, approved_date, approved_by, disbursed_date, first_due_date, installment, total_interest, fees_charged,
             principal_balance, interest_balance, classification, recovery_mode, created_by, recovered_from_loan_id)
           VALUES (?,?,?,?,?,?,?,?,'DISBURSED',?,?,?,?,?,?,?,0,?,?,'LOSS','DIRECT',?,?)`,
          loanNo, x.member_id, product.id, amt, product.interest_rate, product.interest_method, sched.rows.length,
          `Guarantor liability for ${loan.loan_no} (recovery ${no})`, vd, vd, user.username, vd, firstDue, sched.installment, sched.totalInterest,
          amt, sched.totalInterest, user.username, r.loan_id,
        );
        const newLoanId = Number(info.lastInsertRowid);
        for (const row of sched.rows) {
          await run('INSERT INTO loan_schedule (loan_id, installment_no, due_date, opening_balance, principal_due, interest_due) VALUES (?,?,?,?,?,?)',
            newLoanId, row.installment_no, row.due_date, row.opening_balance, row.principal_due, row.interest_due);
        }
        await run('UPDATE loan_recovery_line SET created_loan_id = ? WHERE id = ?', newLoanId, x.id);
        journalLines.push({ account: product.gl_receivable_id, debit: amt, credit: 0, narration: `Guarantor liability loan ${loanNo}` });
        liabilityLoans.push({ loan_no: loanNo, member_no: x.member_no, amount: amt });
        memberTxns.push({ accountId: 0, memberId: x.member_id, amount: amt, balance: amt, narration: `Guarantor liability loan ${loanNo} for ${loan.loan_no}` });
        (memberTxns[memberTxns.length - 1] as { loanId?: number }).loanId = newLoanId;
      }
    }

    // 3. Bring the accrued part-period interest onto the schedule so the waterfall can collect it.
    // 3. The waterfall: penalty, then the accrued part-period interest (collected early against
    //    the next instalment, which stays scheduled for the rest of its interest if the recovery
    //    is partial), then what has fallen due, oldest first — never future instalments.
    const total = journalLines.reduce((s, l) => s + (l.debit ?? 0), 0);
    let interestBalance = Number(loan.interest_balance);
    let totalInterest = Number(loan.total_interest);
    const penaltyPaid = Math.min(Number(loan.penalty_balance), total);
    const next = await one<{ id: number; installment_no: number }>(
      "SELECT id, installment_no FROM loan_schedule WHERE loan_id = ? AND due_date > ? AND status <> 'PAID' ORDER BY due_date LIMIT 1", r.loan_id, vd,
    );
    const accruedPaid = next ? Math.min(Number(r.accrued_interest), total - penaltyPaid) : 0;
    const schedule = await all<LoanScheduleRow>('SELECT * FROM loan_schedule WHERE loan_id = ? ORDER BY installment_no', r.loan_id);
    const collectable = schedule.filter((s) => s.due_date <= vd);
    const alloc = allocateRepayment(collectable, total - penaltyPaid - accruedPaid);
    if (accruedPaid > 0) {
      alloc.allocations.push({ installment_no: next!.installment_no, interest: accruedPaid, principal: 0 });
      alloc.interest += accruedPaid;
    }
    // Principal beyond what fell due is still principal — settle it against the latest instalments.
    if (alloc.unallocated > 0) {
      let rest = alloc.unallocated;
      for (const s of [...schedule].reverse()) {
        if (rest <= 0) break;
        if (collectable.some((c) => c.id === s.id)) continue;
        const room = Math.max(Number(s.principal_due) - Number(s.principal_paid), 0);
        const take = Math.min(room, rest);
        if (take > 0) { alloc.allocations.push({ installment_no: s.installment_no, interest: 0, principal: take }); rest -= take; }
      }
      alloc.principal += alloc.unallocated - rest;
      alloc.unallocated = rest;
    }
    if (alloc.unallocated > 0) throw new PostingError('The recovery exceeds what the loan owes', 'OVERPAYMENT');

    if (penaltyPaid > 0) journalLines.push({ account: loan.gl_penalty_income_id, debit: 0, credit: penaltyPaid, narration: 'Penalty recovered' });
    if (alloc.interest > 0) journalLines.push({ account: loan.gl_interest_income_id, debit: 0, credit: alloc.interest, narration: 'Interest recovered' });
    if (alloc.principal > 0) journalLines.push({ account: loan.gl_receivable_id, debit: 0, credit: alloc.principal, narration: 'Principal recovered' });

    const j = await postJournal({
      valueDate: vd, module: 'LOAN', eventType: 'RECOVERY', description: narration, reference: no,
      memberId: loan.member_id, user, idempotencyKey: `LOAN_RECOVERY-${no}`, lines: journalLines,
    });

    const UPD_SCHEDULE =
      `UPDATE loan_schedule SET principal_paid = principal_paid + ?, interest_paid = interest_paid + ?,
        status = CASE WHEN principal_paid + ? >= principal_due AND interest_paid + ? >= interest_due THEN 'PAID' ELSE 'PARTIAL' END
       WHERE loan_id = ? AND installment_no = ?`;
    for (const a of alloc.allocations) await run(UPD_SCHEDULE, a.principal, a.interest, a.principal, a.interest, r.loan_id, a.installment_no);

    const newPrincipal = Number(loan.principal_balance) - alloc.principal;
    const newPenalty = Number(loan.penalty_balance) - penaltyPaid;
    interestBalance = Math.max(interestBalance - alloc.interest, 0);
    const closed = newPrincipal <= 0 && newPenalty <= 0;
    if (closed) {
      // AL closes on Loan Balance = 0: the future scheduled interest is waived, not owed.
      await run("UPDATE loan_schedule SET interest_due = interest_paid, principal_due = principal_paid, status = 'PAID' WHERE loan_id = ? AND status <> 'PAID'", r.loan_id);
      interestBalance = 0;
      totalInterest = Number(loan.interest_paid) + alloc.interest;
    }
    await run(
      `UPDATE loan SET principal_balance = ?, interest_balance = ?, penalty_balance = ?, total_interest = ?,
         principal_paid = principal_paid + ?, interest_paid = interest_paid + ?, status = CASE WHEN ? THEN 'CLOSED' ELSE status END,
         arrears_amount = CASE WHEN ? THEN 0 ELSE arrears_amount END, version = version + 1
       WHERE id = ? AND version = ?`,
      newPrincipal, interestBalance, newPenalty, totalInterest, alloc.principal, alloc.interest, closed, closed, r.loan_id, lockedLoan.version,
    );

    // Statement rows: each deposit debited, each liability loan disbursed, and the recovery on the loan.
    for (const t of memberTxns) {
      const loanId = (t as { loanId?: number }).loanId;
      if (loanId) {
        await run(
          `INSERT INTO txn (txn_ref, value_date, created_at, module, txn_type, member_id, loan_id, amount, running_balance, channel, description, journal_id, created_by)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          await nextSequence('TXN'), vd, new Date().toISOString(), 'LOAN', 'DISBURSEMENT', t.memberId, loanId, t.amount, t.balance, 'SYSTEM', t.narration, j.id, user.username,
        );
      } else {
        await run(
          `INSERT INTO txn (txn_ref, value_date, created_at, module, txn_type, member_id, savings_account_id, loan_id, amount, running_balance, channel, description, journal_id, created_by)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          await nextSequence('TXN'), vd, new Date().toISOString(), 'SAVINGS', 'WITHDRAWAL', t.memberId, t.accountId, r.loan_id, -t.amount, t.balance, 'SYSTEM', t.narration, j.id, user.username,
        );
      }
    }
    await run(
      `INSERT INTO txn (txn_ref, value_date, created_at, module, txn_type, member_id, loan_id, amount, running_balance, channel, description, journal_id, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      await nextSequence('TXN'), vd, new Date().toISOString(), 'LOAN', 'REPAYMENT', loan.member_id, r.loan_id, -total, newPrincipal, 'SYSTEM',
      `Recovery: penalty ${(penaltyPaid / 100).toFixed(2)}, interest ${(alloc.interest / 100).toFixed(2)}, principal ${(alloc.principal / 100).toFixed(2)}`, j.id, user.username,
    );
    await run(
      'UPDATE loan_recovery SET processed = true, processed_at = ?, processed_by = ?, journal_id = ?, recovered_amount = ? WHERE no = ?',
      new Date().toISOString(), user.username, j.id, total, no,
    );
    await audit(user, 'LOAN_RECOVERY_POST', 'loan_recovery', no, { journalNo: j.journal_no, recovered: total, closed, liabilityLoans });
    return { journalNo: j.journal_no, recovered: total, penalty: penaltyPaid, interest: alloc.interest, principal: alloc.principal, closed, liabilityLoans };
  });
}
