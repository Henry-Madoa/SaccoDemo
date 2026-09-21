/*
 * Loan Moratorium / Restructure — AL Tab52204142 "Loan Moratorium", Pages 52204227-8,
 * Cod52204008.PostLoanMoratorium / PostLoanRestructure, Enum52204031 "Moratorium Types".
 *
 * A maker-checker document on one disbursed loan that replaces its remaining repayment schedule:
 *   RESTRUCTURE           the outstanding principal over a new term from a Restructure Date
 *   PRINCIPAL / INTEREST /
 *   FULL moratorium       a pause of N months from the end of the Moratorium Date's month, after
 *                         which the balance is spread over what is left of the original term
 * The arithmetic is in lib/loanMoratoriumCalc.ts (pure). Posting archives the rows it replaces
 * to loan_schedule_archive (AL renames them "<Loan No>_V<n>"), writes the new rows, and updates
 * the loan's instalment, interest balance, term and moratorium dates. No G/L is posted — the
 * principal owed does not change; only when it is owed. Interest in this system is recognised
 * when paid, so the rescheduled interest simply becomes the new interest_balance.
 *
 * Lifecycle: Open -> Pending Approval -> Approved -> Posted, plus Reopen while Approved.
 * Every figure on the document is a snapshot of the loan at capture; posting refuses if the
 * loan's principal has moved since (a repayment landed in between), so what was approved is
 * what gets posted — reopen, refresh and resubmit instead.
 */
import {
  one, all, run, tx, nextSequence, audit, hasAnyRow,
} from './db.ts';
import { AppError } from './errors.ts';
import { findMatchingWorkflow, findPendingRoutedTask, pickConditionFields, startWorkflow } from './workflow.ts';
import { buildFilterClause, type FilterCondition, type FilterFieldDef } from './listFilters.ts';
import { buildOrderClause, type SortState } from './listSort.ts';
import { today } from './format.ts';
import {
  moratoriumWindow, monthsBetween, planMoratoriumSchedule, restructureStartDate, type MoratoriumPlan,
} from './loanMoratoriumCalc.ts';
import { addMonths } from './loans.ts';
import type {
  Actor, Cents, IsoDate, LoanMoratorium, LoanMoratoriumView, LoanScheduleArchiveRow, LoanScheduleRow,
  MoratoriumType, ScheduleDraftRow,
} from './types.ts';

export type MoratoriumView = 'open' | 'pending' | 'approved' | 'posted';

const VIEW_CLAUSE: Record<MoratoriumView, string> = {
  open: "d.status = 'Open'",
  pending: "d.status = 'Pending Approval'",
  approved: "d.status = 'Approved' AND d.posted = false",
  posted: 'd.posted = true',
};

export const MORATORIUM_TYPES: { value: MoratoriumType; label: string }[] = [
  { value: 'RESTRUCTURE', label: 'Restructure' },
  { value: 'PRINCIPAL', label: 'Principal moratorium' },
  { value: 'INTEREST', label: 'Interest moratorium' },
  { value: 'FULL', label: 'Full repayment moratorium' },
];
export const moratoriumTypeLabel = (t: string): string => MORATORIUM_TYPES.find((x) => x.value === t)?.label ?? t;

const SELECT_ROW = `
  SELECT d.*,
         m.member_no, m.first_name AS member_first_name, m.last_name AS member_last_name,
         l.loan_no, l.status AS loan_status, l.interest_rate, l.interest_method,
         l.principal_balance AS loan_principal_balance, l.installment AS loan_installment,
         p.code AS product_code, p.name AS product_name
  FROM loan_moratorium d
  JOIN member m ON m.id = d.member_id
  JOIN loan l ON l.id = d.loan_id
  JOIN loan_product p ON p.id = l.product_id`;

export const MORATORIUM_FILTER_FIELDS: FilterFieldDef[] = [
  { key: 'no', label: 'No.', type: 'text', column: 'd.no' },
  { key: 'type', label: 'Type', type: 'select', column: 'd.type', options: MORATORIUM_TYPES },
  { key: 'member_id', label: 'Member', type: 'select', column: 'm.id' },
  { key: 'loan_no', label: 'Loan No.', type: 'text', column: 'l.loan_no' },
  { key: 'created_by', label: 'Created By', type: 'text', column: 'd.created_by' },
  { key: 'created_at', label: 'Created', type: 'date', column: 'd.created_at', datetime: true },
];

const SORT_COLUMNS: Record<string, string> = {
  no: 'd.no', member: 'm.first_name', loan: 'l.loan_no', type: 'd.type', status: 'd.status',
  new_installment: 'd.new_monthly_installment', created_at: 'd.created_at',
};

export interface ListMoratoriumsOptions { view?: MoratoriumView; search?: string; filters?: FilterCondition[]; sort?: SortState | null }

export const listLoanMoratoriums = (
  { view, search = '', filters = [], sort = null }: ListMoratoriumsOptions = {},
): Promise<LoanMoratoriumView[]> => {
  const { clause, params } = buildFilterClause(MORATORIUM_FILTER_FIELDS, filters);
  const orderBy = buildOrderClause(SORT_COLUMNS, sort, 'd.no DESC');
  return all<LoanMoratoriumView>(
    `${SELECT_ROW}
     WHERE (d.no ILIKE @like OR m.member_no ILIKE @like OR m.first_name ILIKE @like OR m.last_name ILIKE @like OR l.loan_no ILIKE @like)
       ${view ? `AND ${VIEW_CLAUSE[view]}` : ''}
       ${clause}
     ${orderBy}`,
    { like: `%${String(search).trim()}%`, ...params },
  );
};

export const getLoanMoratorium = (no: string): Promise<LoanMoratoriumView | undefined> =>
  one<LoanMoratoriumView>(`${SELECT_ROW} WHERE d.no = ?`, no);

export const hasAnyLoanMoratoriums = (view?: MoratoriumView): Promise<boolean> =>
  hasAnyRow('loan_moratorium d', view ? VIEW_CLAUSE[view] : undefined);

export async function getAdjacentMoratoriumNos(no: string, view?: MoratoriumView): Promise<{ prevNo: string | null; nextNo: string | null }> {
  const clause = view ? `AND ${VIEW_CLAUSE[view]}` : '';
  const [prev, next] = await Promise.all([
    one<{ no: string }>(`SELECT d.no FROM loan_moratorium d WHERE d.no < ? ${clause} ORDER BY d.no DESC LIMIT 1`, no),
    one<{ no: string }>(`SELECT d.no FROM loan_moratorium d WHERE d.no > ? ${clause} ORDER BY d.no ASC LIMIT 1`, no),
  ]);
  return { prevNo: prev?.no ?? null, nextNo: next?.no ?? null };
}

/** Every posted moratorium/restructure on a loan — its reschedule history, for the loan card. */
export const listLoanMoratoriumHistory = (loanId: number): Promise<LoanMoratoriumView[]> =>
  all<LoanMoratoriumView>(`${SELECT_ROW} WHERE d.loan_id = ? AND d.posted = true ORDER BY d.posted_at DESC`, loanId);

/** The schedule versions a loan has been through, oldest first, grouped by the document that replaced each. */
export const listArchivedSchedules = (loanId: number): Promise<LoanScheduleArchiveRow[]> =>
  all<LoanScheduleArchiveRow>(
    'SELECT * FROM loan_schedule_archive WHERE loan_id = ? ORDER BY version, installment_no', loanId,
  );

/** AL's TableRelation on Loan No.: the member's disbursed loans with a balance. */
export const reschedulableLoansForMember = (memberId: number): Promise<{
  id: number; loan_no: string; product_name: string; principal_balance: Cents; installment: Cents;
  interest_method: string; interest_rate: number; term_months: number; max_term_months: number;
  repayment_cutoff_date: number; last_due_date: IsoDate | null; first_due_date: IsoDate | null;
}[]> =>
  all(
    `SELECT l.id, l.loan_no, p.name AS product_name, l.principal_balance, l.installment, l.interest_method,
            l.interest_rate, l.term_months, p.max_term_months, p.repayment_cutoff_date, l.first_due_date,
            (SELECT MAX(due_date) FROM loan_schedule s WHERE s.loan_id = l.id) AS last_due_date
     FROM loan l JOIN loan_product p ON p.id = l.product_id
     WHERE l.member_id = ? AND l.status = 'DISBURSED' AND l.principal_balance > 0
     ORDER BY l.loan_no`,
    memberId,
  );

/* ------------------------------------------------------------ derive + validate */

export interface MoratoriumInput {
  memberId: number;
  loanId: number;
  type: MoratoriumType;
  /** RESTRUCTURE */
  restructureDate?: IsoDate | null;
  installments?: number;
  /** PRINCIPAL / INTEREST / FULL */
  moratoriumDate?: IsoDate | null;
  moratoriumPeriod?: number;
  reason?: string | null;
}

interface LoanFigures {
  id: number; member_id: number; status: string; principal_balance: Cents; installment: Cents;
  interest_method: 'REDUCING' | 'FLAT'; interest_rate: number; term_months: number;
  max_term_months: number; repayment_cutoff_date: number; first_due_date: IsoDate | null; last_due_date: IsoDate | null;
}

async function loanFigures(loanId: number): Promise<LoanFigures> {
  const l = await one<LoanFigures>(
    `SELECT l.id, l.member_id, l.status, l.principal_balance, l.installment, l.interest_method, l.interest_rate,
            l.term_months, p.max_term_months, p.repayment_cutoff_date, l.first_due_date,
            (SELECT MAX(due_date) FROM loan_schedule s WHERE s.loan_id = l.id) AS last_due_date
     FROM loan l JOIN loan_product p ON p.id = l.product_id WHERE l.id = ?`,
    loanId,
  );
  if (!l) throw new AppError('Loan not found', 'NOT_FOUND');
  return l;
}

/** Everything the document stores that is derived, computed the way AL's field triggers do. */
export interface DerivedMoratorium {
  current_principal_balance: Cents;
  monthly_installment: Cents;
  repayment_period: number;
  loan_repayment_end_date: IsoDate | null;
  moratorium_start_date: IsoDate | null;
  moratorium_end_date: IsoDate | null;
  remaining_installments: number;
  repayment_start_date: IsoDate | null;
  repayment_end_date: IsoDate | null;
  new_monthly_installment: Cents;
  plan: MoratoriumPlan;
}

export async function deriveMoratorium(input: MoratoriumInput): Promise<DerivedMoratorium> {
  if (!input.memberId) throw new AppError('Member is required', 'VALIDATION');
  if (!input.loanId) throw new AppError('A loan is required', 'VALIDATION');
  if (!MORATORIUM_TYPES.some((t) => t.value === input.type)) throw new AppError('Invalid moratorium type', 'VALIDATION');
  const loan = await loanFigures(input.loanId);
  if (loan.member_id !== input.memberId) throw new AppError('That loan does not belong to this member', 'VALIDATION');
  if (loan.status !== 'DISBURSED') throw new AppError(`Loan is ${loan.status} — only a disbursed loan can be rescheduled`, 'VALIDATION');
  if (loan.principal_balance <= 0) throw new AppError('The loan has no principal outstanding', 'VALIDATION');

  const base = {
    current_principal_balance: loan.principal_balance,
    monthly_installment: loan.installment,
    repayment_period: loan.max_term_months,
    loan_repayment_end_date: loan.last_due_date,
  };

  if (input.type === 'RESTRUCTURE') {
    const installments = Number(input.installments ?? 0);
    if (!input.restructureDate) throw new AppError('A restructure date is required', 'VALIDATION');
    if (!(installments > 0)) throw new AppError('The number of instalments is required', 'VALIDATION');
    // AL: "You Cannot exceed %1 months" — the product's maximum term.
    if (installments > loan.max_term_months) throw new AppError(`You cannot exceed ${loan.max_term_months} months on this product`, 'VALIDATION');
    const repaymentStart = restructureStartDate(input.restructureDate, loan.repayment_cutoff_date);
    const plan = planMoratoriumSchedule({
      type: 'RESTRUCTURE', principal: loan.principal_balance, annualRate: loan.interest_rate, method: loan.interest_method,
      repaymentStart, installments,
    });
    return {
      ...base, moratorium_start_date: null, moratorium_end_date: null, remaining_installments: 0,
      repayment_start_date: repaymentStart, repayment_end_date: plan.lastDueDate,
      new_monthly_installment: plan.newInstallment, plan,
    };
  }

  const period = Number(input.moratoriumPeriod ?? 0);
  if (!input.moratoriumDate) throw new AppError('A moratorium date is required', 'VALIDATION');
  if (!(period > 0)) throw new AppError('The moratorium period (months) is required', 'VALIDATION');
  const { start, end } = moratoriumWindow(input.moratoriumDate, period);
  // AL: the pause must sit inside the loan's own repayment window.
  if (loan.first_due_date && start < loan.first_due_date) {
    throw new AppError(`The moratorium cannot start before the loan's first instalment (${loan.first_due_date})`, 'VALIDATION');
  }
  if (!loan.last_due_date) throw new AppError('The loan has no repayment schedule to pause', 'VALIDATION');
  if (end > loan.last_due_date) {
    throw new AppError(`The moratorium would run past the loan's last instalment (${loan.last_due_date}) — shorten the period`, 'VALIDATION');
  }
  // AL: Remaining Installments Months = months between the moratorium end and the repayment end, less one.
  const remaining = Math.max(monthsBetween(end, loan.last_due_date), 0);
  if (remaining <= 0) throw new AppError('The moratorium leaves no instalments after it to repay the loan over', 'VALIDATION');
  const plan = planMoratoriumSchedule({
    type: input.type, principal: loan.principal_balance, annualRate: loan.interest_rate, method: loan.interest_method,
    moratoriumStart: start, moratoriumPeriod: period, remainingInstallments: remaining,
  });
  return {
    ...base, moratorium_start_date: start, moratorium_end_date: end, remaining_installments: remaining,
    repayment_start_date: addMonths(start, period), repayment_end_date: plan.lastDueDate,
    new_monthly_installment: plan.newInstallment, plan,
  };
}

/** The schedule the document would post — what the card previews and what the print shows. */
export async function previewMoratoriumSchedule(no: string): Promise<{ kept: LoanScheduleRow[]; planned: ScheduleDraftRow[] }> {
  const d = await getLoanMoratorium(no);
  if (!d) throw new AppError('Document not found', 'NOT_FOUND');
  const derived = await deriveMoratorium(toInput(d));
  const kept = d.type === 'RESTRUCTURE' ? [] : await all<LoanScheduleRow>(
    'SELECT * FROM loan_schedule WHERE loan_id = ? AND due_date < ? ORDER BY installment_no', d.loan_id, derived.moratorium_start_date,
  );
  const offset = kept.length;
  return { kept, planned: derived.plan.rows.map((r) => ({ ...r, installment_no: r.installment_no + offset })) };
}

const toInput = (d: LoanMoratorium): MoratoriumInput => ({
  memberId: d.member_id, loanId: d.loan_id, type: d.type, restructureDate: d.restructure_date, installments: d.installments,
  moratoriumDate: d.moratorium_date, moratoriumPeriod: d.moratorium_period, reason: d.reason,
});

/* ------------------------------------------------------------ create / edit */

export async function createLoanMoratorium(input: MoratoriumInput, user: Actor): Promise<{ no: string }> {
  const x = await deriveMoratorium(input);
  const no = await nextSequence('LOAN_MORATORIUM');
  await run(
    `INSERT INTO loan_moratorium
       (no, member_id, loan_id, type, current_principal_balance, monthly_installment, repayment_period, loan_repayment_end_date,
        moratorium_date, moratorium_period, moratorium_start_date, moratorium_end_date, remaining_installments,
        restructure_date, repayment_start_date, installments, repayment_end_date, new_monthly_installment, reason,
        created_at, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    no, input.memberId, input.loanId, input.type, x.current_principal_balance, x.monthly_installment, x.repayment_period,
    x.loan_repayment_end_date, input.type === 'RESTRUCTURE' ? null : input.moratoriumDate, input.type === 'RESTRUCTURE' ? 0 : Number(input.moratoriumPeriod ?? 0),
    x.moratorium_start_date, x.moratorium_end_date, x.remaining_installments,
    input.type === 'RESTRUCTURE' ? input.restructureDate : null, x.repayment_start_date,
    input.type === 'RESTRUCTURE' ? Number(input.installments ?? 0) : x.plan.rows.length, x.repayment_end_date,
    x.new_monthly_installment, input.reason?.trim() || null, new Date().toISOString(), user.username,
  );
  await audit(user, 'LOAN_MORATORIUM_CREATE', 'loan_moratorium', no, { type: input.type, loanId: input.loanId });
  return { no };
}

export async function updateLoanMoratorium(no: string, input: MoratoriumInput, user: Actor): Promise<LoanMoratoriumView> {
  const before = await one<LoanMoratorium>('SELECT * FROM loan_moratorium WHERE no = ?', no);
  if (!before) throw new AppError('Document not found', 'NOT_FOUND');
  if (before.status !== 'Open') throw new AppError('Only an open document can be edited', 'VALIDATION');
  if (before.created_by !== user.username) throw new AppError('Only the person who created this document can edit it', 'NOT_CREATOR');
  const x = await deriveMoratorium(input);
  await run(
    `UPDATE loan_moratorium SET member_id = ?, loan_id = ?, type = ?, current_principal_balance = ?, monthly_installment = ?,
       repayment_period = ?, loan_repayment_end_date = ?, moratorium_date = ?, moratorium_period = ?, moratorium_start_date = ?,
       moratorium_end_date = ?, remaining_installments = ?, restructure_date = ?, repayment_start_date = ?, installments = ?,
       repayment_end_date = ?, new_monthly_installment = ?, reason = ?
     WHERE no = ?`,
    input.memberId, input.loanId, input.type, x.current_principal_balance, x.monthly_installment, x.repayment_period,
    x.loan_repayment_end_date, input.type === 'RESTRUCTURE' ? null : input.moratoriumDate, input.type === 'RESTRUCTURE' ? 0 : Number(input.moratoriumPeriod ?? 0),
    x.moratorium_start_date, x.moratorium_end_date, x.remaining_installments,
    input.type === 'RESTRUCTURE' ? input.restructureDate : null, x.repayment_start_date,
    input.type === 'RESTRUCTURE' ? Number(input.installments ?? 0) : x.plan.rows.length, x.repayment_end_date,
    x.new_monthly_installment, input.reason?.trim() || null, no,
  );
  await audit(user, 'LOAN_MORATORIUM_UPDATE', 'loan_moratorium', no, {});
  return (await getLoanMoratorium(no))!;
}

export async function deleteLoanMoratorium(no: string, user: Actor): Promise<void> {
  const before = await one<Pick<LoanMoratorium, 'status' | 'created_by'>>('SELECT status, created_by FROM loan_moratorium WHERE no = ?', no);
  if (!before) throw new AppError('Document not found', 'NOT_FOUND');
  if (before.status !== 'Open') throw new AppError('Only an open document can be deleted', 'VALIDATION');
  if (before.created_by !== user.username) throw new AppError('Only the person who created this document can delete it', 'NOT_CREATOR');
  await run('DELETE FROM loan_moratorium WHERE no = ?', no);
  await audit(user, 'LOAN_MORATORIUM_DELETE', 'loan_moratorium', no, {});
}

/* -------------------------------------------------------------- maker-checker */

export async function submitLoanMoratorium(no: string, user: Actor): Promise<{ autoApproved: boolean }> {
  const d = await one<LoanMoratorium>('SELECT * FROM loan_moratorium WHERE no = ?', no);
  if (!d) throw new AppError('Document not found', 'NOT_FOUND');
  if (d.status !== 'Open') throw new AppError('Only an open document can be submitted for approval', 'VALIDATION');
  if (!d.reason?.trim()) throw new AppError('A reason is required before sending for approval', 'VALIDATION');
  await deriveMoratorium(toInput(d)); // AL OnBeforeSendLoanRestructureForApproval's TestFields, plus the live checks

  const matched = await findMatchingWorkflow('LOAN_MORATORIUM', await pickConditionFields('LOAN_MORATORIUM', d));
  if (!matched) throw new AppError('There is no enabled workflow for this document', 'NO_WORKFLOW');
  await tx(async () => {
    await run("UPDATE loan_moratorium SET status = 'Pending Approval' WHERE no = ?", no);
    await startWorkflow(matched.workflow, matched.steps, {
      documentType: 'LOAN_MORATORIUM', entityId: no, requestedBy: user.username, amount: Number(d.current_principal_balance),
    });
  });
  const after = await one<{ status: string }>('SELECT status FROM loan_moratorium WHERE no = ?', no);
  return { autoApproved: after?.status === 'Approved' };
}

export async function cancelLoanMoratoriumApproval(no: string, user: Actor): Promise<void> {
  const d = await one<Pick<LoanMoratorium, 'status' | 'created_by'>>('SELECT status, created_by FROM loan_moratorium WHERE no = ?', no);
  if (!d) throw new AppError('Document not found', 'NOT_FOUND');
  if (d.status !== 'Pending Approval') throw new AppError('Only a document pending approval can be recalled', 'VALIDATION');
  const routed = await findPendingRoutedTask('LOAN_MORATORIUM', no);
  if ((routed?.requested_by ?? d.created_by) !== user.username) throw new AppError('Only the person who submitted this document can recall it', 'NOT_REQUESTER');
  await run("UPDATE loan_moratorium SET status = 'Open' WHERE no = ?", no);
  await audit(user, 'LOAN_MORATORIUM_CANCEL_APPROVAL', 'loan_moratorium', no, {});
}

export async function approveLoanMoratorium(no: string, user: Actor): Promise<void> {
  const d = await one<LoanMoratorium>('SELECT * FROM loan_moratorium WHERE no = ?', no);
  if (!d) throw new AppError('Document not found', 'NOT_FOUND');
  if (d.status !== 'Pending Approval') throw new AppError('Only a document pending approval can be approved', 'VALIDATION');
  await run("UPDATE loan_moratorium SET status = 'Approved', decision_reason = NULL WHERE no = ?", no);
  await audit(user, 'LOAN_MORATORIUM_APPROVE', 'loan_moratorium', no, {});
}

export async function rejectLoanMoratorium(no: string, reason: string | null, user: Actor): Promise<void> {
  if (!reason?.trim()) throw new AppError('A reason is required to reject', 'VALIDATION');
  const d = await one<LoanMoratorium>('SELECT * FROM loan_moratorium WHERE no = ?', no);
  if (!d) throw new AppError('Document not found', 'NOT_FOUND');
  if (d.status !== 'Pending Approval') throw new AppError('Only a document pending approval can be rejected', 'VALIDATION');
  await run("UPDATE loan_moratorium SET status = 'Open', decision_reason = ? WHERE no = ?", reason, no);
  await audit(user, 'LOAN_MORATORIUM_REJECT', 'loan_moratorium', no, { reason });
}

export async function reopenLoanMoratorium(no: string, user: Actor): Promise<void> {
  const d = await one<LoanMoratorium>('SELECT * FROM loan_moratorium WHERE no = ?', no);
  if (!d) throw new AppError('Document not found', 'NOT_FOUND');
  if (d.status !== 'Approved' || d.posted) throw new AppError('Only an approved, unposted document can be reopened', 'VALIDATION');
  await run("UPDATE loan_moratorium SET status = 'Open' WHERE no = ?", no);
  await audit(user, 'LOAN_MORATORIUM_REOPEN', 'loan_moratorium', no, {});
}

/* ------------------------------------------------------------------- post */

export interface PostMoratoriumResult { archived: number; scheduled: number; newInstallment: Cents; interestBalance: Cents }

/**
 * AL PostLoanMoratorium / PostLoanRestructure. Under the loan's row lock: archive the rows being
 * replaced, insert the plan, and re-derive the loan's figures from the live schedule.
 */
export async function postLoanMoratorium(no: string, user: Actor): Promise<PostMoratoriumResult> {
  return tx(async () => {
    const d = await one<LoanMoratorium>('SELECT * FROM loan_moratorium WHERE no = ? FOR UPDATE', no);
    if (!d) throw new AppError('Document not found', 'NOT_FOUND');
    if (d.status !== 'Approved') throw new AppError('Only an approved document can be posted', 'VALIDATION');
    if (d.posted) throw new AppError('This document has already been posted', 'VALIDATION');

    const loan = await one<{ id: number; status: string; principal_balance: Cents; interest_paid: Cents; version: number }>(
      'SELECT id, status, principal_balance, interest_paid, version FROM loan WHERE id = ? FOR UPDATE', d.loan_id,
    );
    if (!loan) throw new AppError('Loan not found', 'NOT_FOUND');
    if (loan.status !== 'DISBURSED') throw new AppError(`Loan is ${loan.status} — it can no longer be rescheduled`, 'VALIDATION');
    if (Number(loan.principal_balance) !== Number(d.current_principal_balance)) {
      throw new AppError(
        'The loan’s principal has changed since this document was captured — reopen it, refresh the figures and resubmit',
        'STALE_FIGURES',
      );
    }
    const derived = await deriveMoratorium(toInput(d));

    // What goes: everything (restructure) or every instalment from the moratorium start.
    const replaced = d.type === 'RESTRUCTURE'
      ? await all<LoanScheduleRow>('SELECT * FROM loan_schedule WHERE loan_id = ? ORDER BY installment_no', d.loan_id)
      : await all<LoanScheduleRow>('SELECT * FROM loan_schedule WHERE loan_id = ? AND due_date >= ? ORDER BY installment_no', d.loan_id, derived.moratorium_start_date);
    // A moratorium must not throw away an instalment that has already been (part-)paid in the window.
    const paidInWindow = replaced.find((r) => r.principal_paid > 0 || r.interest_paid > 0);
    if (d.type !== 'RESTRUCTURE' && paidInWindow) {
      throw new AppError(`Instalment ${paidInWindow.installment_no} (${paidInWindow.due_date}) inside the moratorium has already received a payment`, 'VALIDATION');
    }
    const version = 1 + ((await one<{ v: number }>('SELECT COALESCE(MAX(version),0) v FROM loan_schedule_archive WHERE loan_id = ?', d.loan_id))?.v ?? 0);
    const now = new Date().toISOString();
    for (const r of replaced) {
      await run(
        `INSERT INTO loan_schedule_archive
           (loan_id, moratorium_no, version, installment_no, due_date, opening_balance, principal_due, interest_due, principal_paid, interest_paid, status, archived_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        d.loan_id, no, version, r.installment_no, r.due_date, r.opening_balance, r.principal_due, r.interest_due, r.principal_paid, r.interest_paid, r.status, now,
      );
    }
    if (replaced.length) {
      await run(`DELETE FROM loan_schedule WHERE id IN (${replaced.map(() => '?').join(',')})`, ...replaced.map((r) => r.id));
    }

    // A restructure that keeps paid history: the AL discards it entirely; here the paid rows of a
    // restructure are archived too (they were in `replaced`), and the paid-to-date figures live on
    // the loan itself, so nothing is lost. Renumber the plan after whatever rows remain.
    const kept = await one<{ n: number; last: number | null }>('SELECT COUNT(*) n, MAX(installment_no) last FROM loan_schedule WHERE loan_id = ?', d.loan_id);
    const offset = kept?.last ?? 0;
    for (const r of derived.plan.rows) {
      await run(
        `INSERT INTO loan_schedule (loan_id, installment_no, due_date, opening_balance, principal_due, interest_due) VALUES (?,?,?,?,?,?)`,
        d.loan_id, offset + r.installment_no, r.due_date, r.opening_balance, r.principal_due, r.interest_due,
      );
    }

    // Re-derive the loan from its live schedule: interest owed is what is scheduled and unpaid.
    const agg = (await one<{ n: number; interest_due: Cents; interest_paid: Cents; last: IsoDate | null }>(
      `SELECT COUNT(*) n, COALESCE(SUM(interest_due),0) interest_due, COALESCE(SUM(interest_paid),0) interest_paid, MAX(due_date) last
       FROM loan_schedule WHERE loan_id = ?`, d.loan_id,
    ))!;
    const interestBalance = Math.max(agg.interest_due - agg.interest_paid, 0);
    // total_interest stays interest_paid + interest_balance: a restructure archives rows whose
    // paid interest is already counted on the loan, so lifetime interest = paid so far + what
    // the new schedule still asks for.
    const totalInterest = Number(loan.interest_paid) + interestBalance;
    await run(
      `UPDATE loan SET installment = ?, new_installment = ?, total_interest = ?, interest_balance = ?, term_months = ?,
         moratorium_start_date = ?, moratorium_end_date = ?, restructured = CASE WHEN ? THEN true ELSE restructured END,
         version = version + 1
       WHERE id = ? AND version = ?`,
      d.new_monthly_installment, d.new_monthly_installment, totalInterest, interestBalance, agg.n,
      d.type === 'RESTRUCTURE' ? null : d.moratorium_start_date, d.type === 'RESTRUCTURE' ? null : d.moratorium_end_date,
      d.type === 'RESTRUCTURE', d.loan_id, loan.version,
    );
    await run(
      `UPDATE loan_moratorium SET posted = true, posted_at = ?, posted_by = ?, repayment_end_date = ?, installments = ? WHERE no = ?`,
      today(), user.username, agg.last, derived.plan.rows.length, no,
    );
    await audit(user, 'LOAN_MORATORIUM_POST', 'loan_moratorium', no, {
      type: d.type, loanId: d.loan_id, archived: replaced.length, scheduled: derived.plan.rows.length, version,
    });
    return { archived: replaced.length, scheduled: derived.plan.rows.length, newInstallment: d.new_monthly_installment, interestBalance };
  });
}
