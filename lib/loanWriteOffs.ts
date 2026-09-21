/*
 * Loan Write-off — a maker-checker document taking a loan off the book.
 *
 * When collections are exhausted (notices served, recovery run, guarantors charged) the balance
 * still outstanding is written off. Posting:
 *     DR  Allowance for loan losses (Sacco Setup)   — the loss was provided for, so the
 *                                                     allowance absorbs it; failing that,
 *     DR  Bad debts written off (expense)
 *     CR  the loan product's receivable               for the principal outstanding
 * Interest and penalties owed are memo balances in this system (recognised when collected), so
 * writing them off moves nothing in the ledger — they are simply zeroed with the loan.
 * The loan goes to WRITTEN OFF, keeps its written_off_amount, and any later payment against it
 * (lib/loanService.ts repay() on a WRITTEN OFF loan) is bad-debt recovery income, not principal.
 *
 * Lifecycle: Open -> Pending Approval -> Approved -> Posted, plus Reopen while Approved. Figures
 * are a snapshot at capture; posting refuses if the loan's balances moved since (STALE_FIGURES).
 */
import { one, all, run, tx, nextSequence, audit, hasAnyRow } from './db.ts';
import { AppError } from './errors.ts';
import { postJournal } from './accounting.ts';
import { getOrg } from './org.ts';
import { findMatchingWorkflow, findPendingRoutedTask, pickConditionFields, startWorkflow } from './workflow.ts';
import { buildFilterClause, type FilterCondition, type FilterFieldDef } from './listFilters.ts';
import { buildOrderClause, type SortState } from './listSort.ts';
import type { Actor, Cents, IsoDate, LoanWriteOff, LoanWriteOffView } from './types.ts';

export type WriteOffView = 'open' | 'pending' | 'approved' | 'posted';
const VIEW_CLAUSE: Record<WriteOffView, string> = {
  open: "w.status = 'Open'", pending: "w.status = 'Pending Approval'", approved: "w.status = 'Approved' AND w.posted = false", posted: 'w.posted = true',
};

const SELECT_ROW = `
  SELECT w.*, m.member_no, m.first_name AS member_first_name, m.last_name AS member_last_name,
         l.loan_no, l.status AS loan_status, l.classification, l.days_in_arrears, l.recovered_after_write_off,
         p.code AS product_code, p.name AS product_name, j.journal_no
  FROM loan_write_off w
  JOIN member m ON m.id = w.member_id
  JOIN loan l ON l.id = w.loan_id
  JOIN loan_product p ON p.id = l.product_id
  LEFT JOIN journal j ON j.id = w.journal_id`;

export const WRITE_OFF_FILTER_FIELDS: FilterFieldDef[] = [
  { key: 'no', label: 'No.', type: 'text', column: 'w.no' },
  { key: 'member_id', label: 'Member', type: 'select', column: 'm.id' },
  { key: 'loan_no', label: 'Loan No.', type: 'text', column: 'l.loan_no' },
  { key: 'posting_date', label: 'Posting Date', type: 'date', column: 'w.posting_date' },
  { key: 'created_by', label: 'Created By', type: 'text', column: 'w.created_by' },
];
const SORT_COLUMNS: Record<string, string> = { no: 'w.no', member: 'm.first_name', loan: 'l.loan_no', amount: '(w.principal + w.interest + w.penalty)', status: 'w.status', posting_date: 'w.posting_date' };

export interface ListWriteOffsOptions { view?: WriteOffView; search?: string; filters?: FilterCondition[]; sort?: SortState | null }

export const listLoanWriteOffs = ({ view, search = '', filters = [], sort = null }: ListWriteOffsOptions = {}): Promise<LoanWriteOffView[]> => {
  const { clause, params } = buildFilterClause(WRITE_OFF_FILTER_FIELDS, filters);
  const orderBy = buildOrderClause(SORT_COLUMNS, sort, 'w.no DESC');
  return all<LoanWriteOffView>(
    `${SELECT_ROW}
     WHERE (w.no ILIKE @like OR m.member_no ILIKE @like OR m.first_name ILIKE @like OR m.last_name ILIKE @like OR l.loan_no ILIKE @like)
       ${view ? `AND ${VIEW_CLAUSE[view]}` : ''} ${clause}
     ${orderBy}`,
    { like: `%${String(search).trim()}%`, ...params },
  );
};
export const getLoanWriteOff = (no: string): Promise<LoanWriteOffView | undefined> => one<LoanWriteOffView>(`${SELECT_ROW} WHERE w.no = ?`, no);
export const hasAnyLoanWriteOffs = (view?: WriteOffView): Promise<boolean> => hasAnyRow('loan_write_off w', view ? VIEW_CLAUSE[view] : undefined);
export async function getAdjacentWriteOffNos(no: string, view?: WriteOffView): Promise<{ prevNo: string | null; nextNo: string | null }> {
  const clause = view ? `AND ${VIEW_CLAUSE[view]}` : '';
  const [prev, next] = await Promise.all([
    one<{ no: string }>(`SELECT w.no FROM loan_write_off w WHERE w.no < ? ${clause} ORDER BY w.no DESC LIMIT 1`, no),
    one<{ no: string }>(`SELECT w.no FROM loan_write_off w WHERE w.no > ? ${clause} ORDER BY w.no ASC LIMIT 1`, no),
  ]);
  return { prevNo: prev?.no ?? null, nextNo: next?.no ?? null };
}
export const listLoanWriteOffHistory = (loanId: number): Promise<LoanWriteOffView[]> => all<LoanWriteOffView>(`${SELECT_ROW} WHERE w.loan_id = ? ORDER BY w.no DESC`, loanId);

/** Disbursed loans with a balance — typically after a recovery left a shortfall. */
export const writeOffableLoansForMember = (memberId: number): Promise<{ id: number; loan_no: string; product_name: string; principal_balance: Cents; interest_balance: Cents; penalty_balance: Cents; classification: string; days_in_arrears: number }[]> =>
  all(
    `SELECT l.id, l.loan_no, p.name AS product_name, l.principal_balance, l.interest_balance, l.penalty_balance, l.classification, l.days_in_arrears
     FROM loan l JOIN loan_product p ON p.id = l.product_id
     WHERE l.member_id = ? AND l.status = 'DISBURSED' AND (l.principal_balance + l.interest_balance + l.penalty_balance) > 0
     ORDER BY l.days_in_arrears DESC, l.loan_no`, memberId,
  );

export interface WriteOffInput { memberId: number; loanId: number; postingDate: IsoDate; reason?: string | null }

async function loanFigures(input: WriteOffInput): Promise<{ principal: Cents; interest: Cents; penalty: Cents }> {
  if (!input.memberId) throw new AppError('Member is required', 'VALIDATION');
  if (!input.loanId) throw new AppError('A loan is required', 'VALIDATION');
  if (!input.postingDate) throw new AppError('A posting date is required', 'VALIDATION');
  const l = await one<{ member_id: number; status: string; principal_balance: Cents; interest_balance: Cents; penalty_balance: Cents }>(
    'SELECT member_id, status, principal_balance, interest_balance, penalty_balance FROM loan WHERE id = ?', input.loanId,
  );
  if (!l) throw new AppError('Loan not found', 'NOT_FOUND');
  if (l.member_id !== input.memberId) throw new AppError('That loan does not belong to this member', 'VALIDATION');
  if (l.status !== 'DISBURSED') throw new AppError(`Loan is ${l.status} — only a disbursed loan can be written off`, 'VALIDATION');
  const principal = Number(l.principal_balance); const interest = Number(l.interest_balance); const penalty = Number(l.penalty_balance);
  if (principal + interest + penalty <= 0) throw new AppError('The loan has nothing outstanding to write off', 'VALIDATION');
  return { principal, interest, penalty };
}

export async function createLoanWriteOff(input: WriteOffInput, user: Actor): Promise<{ no: string }> {
  const f = await loanFigures(input);
  const no = await nextSequence('LOAN_WRITE_OFF');
  await run(
    'INSERT INTO loan_write_off (no, member_id, loan_id, posting_date, principal, interest, penalty, reason, created_at, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
    no, input.memberId, input.loanId, input.postingDate, f.principal, f.interest, f.penalty, input.reason?.trim() || null, new Date().toISOString(), user.username,
  );
  await audit(user, 'LOAN_WRITE_OFF_CREATE', 'loan_write_off', no, { loanId: input.loanId, ...f });
  return { no };
}

async function openDoc(no: string, user: Actor | null): Promise<LoanWriteOff> {
  const w = await one<LoanWriteOff>('SELECT * FROM loan_write_off WHERE no = ?', no);
  if (!w) throw new AppError('Write-off not found', 'NOT_FOUND');
  if (w.status !== 'Open') throw new AppError('Only an open write-off can be changed', 'VALIDATION');
  if (user && w.created_by !== user.username) throw new AppError('Only the person who created this write-off can change it', 'NOT_CREATOR');
  return w;
}

export async function updateLoanWriteOff(no: string, input: WriteOffInput, user: Actor): Promise<LoanWriteOffView> {
  await openDoc(no, user);
  const f = await loanFigures(input);
  await run('UPDATE loan_write_off SET member_id = ?, loan_id = ?, posting_date = ?, principal = ?, interest = ?, penalty = ?, reason = ? WHERE no = ?',
    input.memberId, input.loanId, input.postingDate, f.principal, f.interest, f.penalty, input.reason?.trim() || null, no);
  await audit(user, 'LOAN_WRITE_OFF_UPDATE', 'loan_write_off', no, {});
  return (await getLoanWriteOff(no))!;
}

export async function deleteLoanWriteOff(no: string, user: Actor): Promise<void> {
  await openDoc(no, user);
  await run('DELETE FROM loan_write_off WHERE no = ?', no);
  await audit(user, 'LOAN_WRITE_OFF_DELETE', 'loan_write_off', no, {});
}

export async function submitLoanWriteOff(no: string, user: Actor): Promise<{ autoApproved: boolean }> {
  const w = await openDoc(no, null);
  if (!w.reason?.trim()) throw new AppError('A reason is required before sending for approval — what collection steps were taken', 'VALIDATION');
  await loanFigures({ memberId: w.member_id, loanId: w.loan_id, postingDate: w.posting_date });
  const org = await getOrg();
  if (!org?.loan_loss_allowance_account_id && !org?.loan_write_off_account_id) {
    throw new AppError('No write-off account is set up (Admin Centre → Sacco Setup → Provisioning & Write-offs)', 'VALIDATION');
  }
  const matched = await findMatchingWorkflow('LOAN_WRITE_OFF', await pickConditionFields('LOAN_WRITE_OFF', w));
  if (!matched) throw new AppError('There is no enabled workflow for this document', 'NO_WORKFLOW');
  await tx(async () => {
    await run("UPDATE loan_write_off SET status = 'Pending Approval' WHERE no = ?", no);
    await startWorkflow(matched.workflow, matched.steps, { documentType: 'LOAN_WRITE_OFF', entityId: no, requestedBy: user.username, amount: Number(w.principal) + Number(w.interest) + Number(w.penalty) });
  });
  const after = await one<{ status: string }>('SELECT status FROM loan_write_off WHERE no = ?', no);
  return { autoApproved: after?.status === 'Approved' };
}

export async function cancelLoanWriteOffApproval(no: string, user: Actor): Promise<void> {
  const w = await one<Pick<LoanWriteOff, 'status' | 'created_by'>>('SELECT status, created_by FROM loan_write_off WHERE no = ?', no);
  if (!w) throw new AppError('Write-off not found', 'NOT_FOUND');
  if (w.status !== 'Pending Approval') throw new AppError('Only a write-off pending approval can be recalled', 'VALIDATION');
  const routed = await findPendingRoutedTask('LOAN_WRITE_OFF', no);
  if ((routed?.requested_by ?? w.created_by) !== user.username) throw new AppError('Only the person who submitted this write-off can recall it', 'NOT_REQUESTER');
  await run("UPDATE loan_write_off SET status = 'Open' WHERE no = ?", no);
  await audit(user, 'LOAN_WRITE_OFF_CANCEL_APPROVAL', 'loan_write_off', no, {});
}
export async function approveLoanWriteOff(no: string, user: Actor): Promise<void> {
  const w = await one<LoanWriteOff>('SELECT * FROM loan_write_off WHERE no = ?', no);
  if (!w) throw new AppError('Write-off not found', 'NOT_FOUND');
  if (w.status !== 'Pending Approval') throw new AppError('Only a write-off pending approval can be approved', 'VALIDATION');
  await run("UPDATE loan_write_off SET status = 'Approved', decision_reason = NULL WHERE no = ?", no);
  await audit(user, 'LOAN_WRITE_OFF_APPROVE', 'loan_write_off', no, {});
}
export async function rejectLoanWriteOff(no: string, reason: string | null, user: Actor): Promise<void> {
  if (!reason?.trim()) throw new AppError('A reason is required to reject', 'VALIDATION');
  const w = await one<LoanWriteOff>('SELECT * FROM loan_write_off WHERE no = ?', no);
  if (!w) throw new AppError('Write-off not found', 'NOT_FOUND');
  if (w.status !== 'Pending Approval') throw new AppError('Only a write-off pending approval can be rejected', 'VALIDATION');
  await run("UPDATE loan_write_off SET status = 'Open', decision_reason = ? WHERE no = ?", reason, no);
  await audit(user, 'LOAN_WRITE_OFF_REJECT', 'loan_write_off', no, { reason });
}
export async function reopenLoanWriteOff(no: string, user: Actor): Promise<void> {
  const w = await one<LoanWriteOff>('SELECT * FROM loan_write_off WHERE no = ?', no);
  if (!w) throw new AppError('Write-off not found', 'NOT_FOUND');
  if (w.status !== 'Approved' || w.posted) throw new AppError('Only an approved, unposted write-off can be reopened', 'VALIDATION');
  await run("UPDATE loan_write_off SET status = 'Open' WHERE no = ?", no);
  await audit(user, 'LOAN_WRITE_OFF_REOPEN', 'loan_write_off', no, {});
}

export interface PostWriteOffResult { journalNo: string | null; principal: Cents; interest: Cents; penalty: Cents; chargedTo: 'ALLOWANCE' | 'EXPENSE' | 'NONE' }

export async function postLoanWriteOff(no: string, user: Actor): Promise<PostWriteOffResult> {
  return tx(async () => {
    const w = await one<LoanWriteOff>('SELECT * FROM loan_write_off WHERE no = ? FOR UPDATE', no);
    if (!w) throw new AppError('Write-off not found', 'NOT_FOUND');
    if (w.status !== 'Approved') throw new AppError('Only an approved write-off can be posted', 'VALIDATION');
    if (w.posted) throw new AppError('This write-off has already been posted', 'VALIDATION');
    const loan = await one<{ status: string; principal_balance: Cents; interest_balance: Cents; penalty_balance: Cents; loan_no: string; member_id: number; gl_receivable_id: number | null; version: number }>(
      `SELECT l.status, l.principal_balance, l.interest_balance, l.penalty_balance, l.loan_no, l.member_id, p.gl_receivable_id, l.version
       FROM loan l JOIN loan_product p ON p.id = l.product_id WHERE l.id = ? FOR UPDATE`, w.loan_id,
    );
    if (!loan || loan.status !== 'DISBURSED') throw new AppError('The loan is no longer disbursed', 'VALIDATION');
    if (Number(loan.principal_balance) !== Number(w.principal) || Number(loan.interest_balance) !== Number(w.interest) || Number(loan.penalty_balance) !== Number(w.penalty)) {
      throw new AppError('The loan’s balances have changed since this write-off was captured — reopen it, refresh and resubmit', 'STALE_FIGURES');
    }
    const org = await getOrg();
    const principal = Number(w.principal);
    let journalNo: string | null = null;
    let journalId: number | null = null;
    let chargedTo: PostWriteOffResult['chargedTo'] = 'NONE';
    if (principal > 0) {
      if (!loan.gl_receivable_id) throw new AppError('The loan product has no receivable account', 'VALIDATION');
      // Use the allowance where it exists and covers the loss; the expense account otherwise.
      let debit = org?.loan_loss_allowance_account_id ?? null;
      chargedTo = 'ALLOWANCE';
      if (debit) {
        const carried = await one<{ balance: Cents; type: string }>('SELECT balance, type FROM gl_account WHERE id = ?', debit);
        const available = carried ? (carried.type === 'ASSET' ? -Number(carried.balance) : Number(carried.balance)) : 0;
        if (available < principal) debit = null;
      }
      if (!debit) { debit = org?.loan_write_off_account_id ?? null; chargedTo = 'EXPENSE'; }
      if (!debit) throw new AppError('No write-off account is set up (Admin Centre → Sacco Setup → Provisioning & Write-offs)', 'VALIDATION');
      const j = await postJournal({
        valueDate: w.posting_date, module: 'LOAN', eventType: 'WRITE_OFF', description: `Loan ${loan.loan_no} written off — ${no}`, reference: no,
        memberId: loan.member_id, user, idempotencyKey: `LOAN_WRITE_OFF-${no}`,
        lines: [
          { account: debit, debit: principal, credit: 0, narration: chargedTo === 'ALLOWANCE' ? 'Written off against the allowance' : 'Bad debt written off' },
          { account: loan.gl_receivable_id, debit: 0, credit: principal, narration: `Write-off ${loan.loan_no}` },
        ],
      });
      journalNo = j.journal_no; journalId = j.id;
    }
    await run(
      `UPDATE loan SET status = 'WRITTEN OFF', written_off_date = ?, written_off_amount = ?, principal_balance = 0, interest_balance = 0, penalty_balance = 0,
         arrears_amount = 0, classification = 'LOSS', version = version + 1 WHERE id = ? AND version = ?`,
      w.posting_date, principal + Number(w.interest) + Number(w.penalty), w.loan_id, loan.version,
    );
    await run("UPDATE loan_schedule SET status = 'PAID', principal_due = principal_paid, interest_due = interest_paid WHERE loan_id = ? AND status <> 'PAID'", w.loan_id);
    await run(
      `INSERT INTO txn (txn_ref, value_date, created_at, module, txn_type, member_id, loan_id, amount, running_balance, channel, description, journal_id, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      await nextSequence('TXN'), w.posting_date, new Date().toISOString(), 'LOAN', 'WRITE_OFF', loan.member_id, w.loan_id,
      -(principal + Number(w.interest) + Number(w.penalty)), 0, 'SYSTEM', `Written off — ${no}`, journalId, user.username,
    );
    await run('UPDATE loan_write_off SET posted = true, posted_at = ?, posted_by = ?, journal_id = ? WHERE no = ?', new Date().toISOString(), user.username, journalId, no);
    await audit(user, 'LOAN_WRITE_OFF_POST', 'loan_write_off', no, { journalNo, principal, chargedTo });
    return { journalNo, principal, interest: Number(w.interest), penalty: Number(w.penalty), chargedTo };
  });
}
