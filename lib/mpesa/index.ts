/*
 * M-Pesa — how money arriving through Safaricom reaches a member's account or loan.
 *
 * Two ways in:
 *   STK push   staff (or, later, the member portal) asks a handset to pay a known amount for a
 *              known account/loan; the row starts PENDING with the CheckoutRequestID and the
 *              callback (app/api/mpesa/stk) — or the MPESA_STK_QUERY job, if the callback never
 *              comes — settles it.
 *   C2B        a member pays the paybill from their phone typing an account number; Safaricom
 *              confirms to app/api/mpesa/c2b/confirmation and the row is RECEIVED, matched by
 *              what they typed (account no → loan no → member no → phone) and, when the match
 *              is unambiguous, POSTED at once.
 *
 * Posting is the ordinary engine: lib/savings.ts deposit() with the paybill bank account's G/L as
 * the contra (so bank_account_ledger_entry and the bank's balance follow, and the Bank
 * Reconciliation screen can tick it against the paybill statement), or lib/loanService.ts repay()
 * with Pay Mode MPESA and the receipt as the reference. Anything that cannot be matched, or whose
 * posting is refused (an overpayment against a loan, a frozen account), stays RECEIVED on the
 * M-Pesa screen with the reason, for a person to allocate.
 *
 * A receipt number is Safaricom's own idempotency key (unique index): a replayed confirmation
 * is acknowledged and ignored.
 */
import { one, all, run, audit } from '../db.ts';
import { AppError } from '../errors.ts';
import { getOrg } from '../org.ts';
import { deposit } from '../savings.ts';
import { repay } from '../loanService.ts';
import { today } from '../format.ts';
import { normalisePhone } from '../sms.ts';
import { mpesaConfig, stkPush, stkQuery, stkMetadata, type C2bPayload, type StkCallbackPayload } from './daraja.ts';
import type { Actor, Cents, MpesaStatus, MpesaTransaction, MpesaTransactionView } from '../types.ts';

export { mpesaConfigured, mpesaConfig, registerC2bUrls, callbackUrl } from './daraja.ts';

const SYSTEM: Actor = { id: 1, username: 'system' };
const nowIso = () => new Date().toISOString();

/* ------------------------------------------------------------------ reads */

export type MpesaView = 'unmatched' | 'pending' | 'posted' | 'failed' | 'all';
const VIEW_CLAUSE: Record<MpesaView, string> = {
  unmatched: "t.status = 'RECEIVED'", pending: "t.status = 'PENDING'", posted: "t.status = 'POSTED'", failed: "t.status IN ('FAILED', 'CANCELLED')", all: '1 = 1',
};

const SELECT_ROW = `
  SELECT t.*, m.member_no, m.first_name AS member_first_name, m.last_name AS member_last_name,
         sa.account_no, sp.name AS account_product_name, l.loan_no, j.journal_no
  FROM mpesa_transaction t
  LEFT JOIN member m ON m.id = t.member_id
  LEFT JOIN savings_account sa ON sa.id = t.savings_account_id
  LEFT JOIN savings_product sp ON sp.id = sa.product_id
  LEFT JOIN loan l ON l.id = t.loan_id
  LEFT JOIN journal j ON j.id = t.journal_id`;

export const listMpesaTransactions = (view: MpesaView = 'unmatched', search = '', limit = 300): Promise<MpesaTransactionView[]> =>
  all<MpesaTransactionView>(
    `${SELECT_ROW}
     WHERE ${VIEW_CLAUSE[view]}
       AND (COALESCE(t.mpesa_receipt, '') ILIKE @like OR COALESCE(t.phone, '') ILIKE @like OR COALESCE(t.account_reference, '') ILIKE @like
            OR COALESCE(t.payer_name, '') ILIKE @like OR COALESCE(m.member_no, '') ILIKE @like OR COALESCE(m.first_name, '') ILIKE @like OR COALESCE(m.last_name, '') ILIKE @like)
     ORDER BY t.id DESC LIMIT @limit`,
    { like: `%${search.trim()}%`, limit },
  );
export const getMpesaTransaction = (id: number): Promise<MpesaTransactionView | undefined> => one<MpesaTransactionView>(`${SELECT_ROW} WHERE t.id = ?`, id);
export const hasAnyMpesaTransactions = async (view: MpesaView): Promise<boolean> =>
  !!(await one<{ x: number }>(`SELECT 1 AS x FROM mpesa_transaction t WHERE ${VIEW_CLAUSE[view]} LIMIT 1`));

export interface MpesaStats { unmatched: number; unmatched_amount: Cents; pending: number; posted_today: number; posted_today_amount: Cents }
export const mpesaStats = async (): Promise<MpesaStats> => {
  const r = await one<MpesaStats>(
    `SELECT COUNT(*) FILTER (WHERE status = 'RECEIVED') AS unmatched,
            COALESCE(SUM(amount) FILTER (WHERE status = 'RECEIVED'), 0) AS unmatched_amount,
            COUNT(*) FILTER (WHERE status = 'PENDING') AS pending,
            COUNT(*) FILTER (WHERE status = 'POSTED' AND posted_at >= ?) AS posted_today,
            COALESCE(SUM(amount) FILTER (WHERE status = 'POSTED' AND posted_at >= ?), 0) AS posted_today_amount
     FROM mpesa_transaction`, `${today()}T00:00:00.000Z`, `${today()}T00:00:00.000Z`,
  );
  return { unmatched: Number(r?.unmatched ?? 0), unmatched_amount: Number(r?.unmatched_amount ?? 0), pending: Number(r?.pending ?? 0), posted_today: Number(r?.posted_today ?? 0), posted_today_amount: Number(r?.posted_today_amount ?? 0) };
};

/** A member's M-Pesa history — for the member and account cards. */
export const listMemberMpesa = (memberId: number, limit = 20): Promise<MpesaTransactionView[]> =>
  all<MpesaTransactionView>(`${SELECT_ROW} WHERE t.member_id = ? ORDER BY t.id DESC LIMIT ?`, memberId, limit);

/* ------------------------------------------------------------------ matching */

export interface MatchResult { memberId: number | null; savingsAccountId: number | null; loanId: number | null; note: string }

/**
 * What the payer typed, read the way a member would write it: an account number, a loan
 * number, or their member number; failing those, the phone the money came from.
 */
export async function matchReference(reference: string | null, phone: string | null): Promise<MatchResult> {
  const ref = (reference ?? '').trim();
  if (ref) {
    const acct = await one<{ id: number; member_id: number; status: string }>('SELECT id, member_id, status FROM savings_account WHERE account_no ILIKE ?', ref);
    if (acct) return { memberId: acct.member_id, savingsAccountId: acct.id, loanId: null, note: `Account ${ref}` };
    const loan = await one<{ id: number; member_id: number; status: string }>("SELECT id, member_id, status FROM loan WHERE loan_no ILIKE ? AND status IN ('DISBURSED', 'WRITTEN OFF')", ref);
    if (loan) return { memberId: loan.member_id, savingsAccountId: null, loanId: loan.id, note: `Loan ${ref}` };
    const member = await one<{ id: number }>('SELECT id FROM member WHERE member_no ILIKE ?', ref);
    if (member) return { ...(await defaultAccountFor(member.id)), note: `Member ${ref}` };
  }
  const number = phone ? normalisePhone(phone) : null;
  if (number) {
    const member = await one<{ id: number }>(
      "SELECT id FROM member WHERE regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') LIKE '%' || ? ORDER BY id LIMIT 1", number.replace(/\D/g, '').slice(-9),
    );
    if (member) return { ...(await defaultAccountFor(member.id)), note: `Phone ${number}${ref ? ` (reference "${ref}" not recognised)` : ''}` };
  }
  return { memberId: null, savingsAccountId: null, loanId: null, note: ref ? `Reference "${ref}" not recognised` : 'No reference given' };
}

/** A member with exactly one active deposit account is unambiguous; otherwise a person picks. */
async function defaultAccountFor(memberId: number): Promise<Omit<MatchResult, 'note'>> {
  const accounts = await all<{ id: number }>("SELECT id FROM savings_account WHERE member_id = ? AND status = 'ACTIVE'", memberId);
  return { memberId, savingsAccountId: accounts.length === 1 ? accounts[0].id : null, loanId: null };
}

/* ------------------------------------------------------------------ posting */

async function paybillBank(): Promise<{ id: number; gl_account_id: number; code: string }> {
  const org = await getOrg();
  if (!org?.mpesa_bank_account_id) throw new AppError('No M-Pesa bank account is set up (Admin Centre → Sacco Setup → Cash & Tellering)', 'VALIDATION');
  const bank = await one<{ id: number; gl_account_id: number; code: string }>("SELECT id, gl_account_id, code FROM bank_account WHERE id = ? AND status = 'ACTIVE'", org.mpesa_bank_account_id);
  if (!bank) throw new AppError('The M-Pesa bank account is missing or inactive', 'VALIDATION');
  return bank;
}

/** Post a RECEIVED transaction to its matched account or loan. Refusals are recorded, not thrown. */
export async function postMpesaTransaction(id: number, user: Actor = SYSTEM): Promise<{ ok: boolean; error?: string }> {
  const t = await one<MpesaTransaction>('SELECT * FROM mpesa_transaction WHERE id = ?', id);
  if (!t) throw new AppError('M-Pesa transaction not found', 'NOT_FOUND');
  if (t.status === 'POSTED') return { ok: true };
  if (t.status !== 'RECEIVED') throw new AppError(`Only a received payment can be posted (this one is ${t.status.toLowerCase()})`, 'VALIDATION');
  if (!t.savings_account_id && !t.loan_id) return { ok: false, error: t.match_note ?? 'Not matched to an account or loan' };
  const amount = Number(t.amount);
  const label = `M-Pesa ${t.mpesa_receipt ?? `request ${t.checkout_request_id ?? t.id}`}${t.phone ? ` from ${t.phone}` : ''}${t.payer_name ? ` (${t.payer_name})` : ''}`;
  try {
    const bank = await paybillBank();
    let journalId: number | null = null;
    if (t.loan_id) {
      const r = await repay({
        loanId: t.loan_id, amount, channel: 'MPESA', description: label, bankAccountId: bank.id, payMode: 'MPESA',
        referenceNo: t.mpesa_receipt ?? t.checkout_request_id ?? String(t.id), user, idempotencyKey: `MPESA-${t.id}`,
      });
      journalId = (await one<{ id: number }>('SELECT id FROM journal WHERE journal_no = ?', r.journal_no))?.id ?? null;
    } else if (t.savings_account_id) {
      const r = await deposit({
        accountId: t.savings_account_id, amount, channel: 'MPESA', contraGlAccount: bank.gl_account_id, description: label,
        reference: t.mpesa_receipt ?? null, user, idempotencyKey: `MPESA-${t.id}`,
      });
      journalId = r.txn.journal_id ?? null;
    }
    await run("UPDATE mpesa_transaction SET status = 'POSTED', journal_id = ?, posted_at = ?, posted_by = ?, match_note = NULL WHERE id = ?", journalId, nowIso(), user.username, id);
    await audit(user, 'MPESA_POST', 'mpesa_transaction', id, { amount, loanId: t.loan_id, savingsAccountId: t.savings_account_id, journalId });
    return { ok: true };
  } catch (e) {
    const error = (e instanceof Error ? e.message : String(e)).slice(0, 400);
    await run('UPDATE mpesa_transaction SET match_note = ? WHERE id = ?', `Posting refused: ${error}`, id);
    return { ok: false, error };
  }
}

/** A person points a RECEIVED payment at the right account or loan, and it posts. */
export async function allocateMpesaTransaction(id: number, target: { savingsAccountId?: number | null; loanId?: number | null }, user: Actor): Promise<{ ok: boolean; error?: string }> {
  const t = await one<MpesaTransaction>('SELECT * FROM mpesa_transaction WHERE id = ?', id);
  if (!t) throw new AppError('M-Pesa transaction not found', 'NOT_FOUND');
  if (t.status !== 'RECEIVED') throw new AppError('Only a received, unposted payment can be allocated', 'VALIDATION');
  if (!target.savingsAccountId && !target.loanId) throw new AppError('Pick a deposit account or a loan', 'VALIDATION');
  let memberId: number | null = null;
  if (target.loanId) {
    const l = await one<{ member_id: number; status: string }>('SELECT member_id, status FROM loan WHERE id = ?', target.loanId);
    if (!l) throw new AppError('Loan not found', 'NOT_FOUND');
    memberId = l.member_id;
  } else {
    const a = await one<{ member_id: number }>('SELECT member_id FROM savings_account WHERE id = ?', target.savingsAccountId);
    if (!a) throw new AppError('Account not found', 'NOT_FOUND');
    memberId = a.member_id;
  }
  await run('UPDATE mpesa_transaction SET member_id = ?, savings_account_id = ?, loan_id = ?, match_note = ? WHERE id = ?',
    memberId, target.loanId ? null : target.savingsAccountId ?? null, target.loanId ?? null, `Allocated by ${user.username}`, id);
  await audit(user, 'MPESA_ALLOCATE', 'mpesa_transaction', id, target);
  return postMpesaTransaction(id, user);
}

export async function cancelMpesaTransaction(id: number, reason: string, user: Actor): Promise<void> {
  if (!reason?.trim()) throw new AppError('A reason is required', 'VALIDATION');
  const t = await one<MpesaTransaction>('SELECT status FROM mpesa_transaction WHERE id = ?', id);
  if (!t) throw new AppError('M-Pesa transaction not found', 'NOT_FOUND');
  if (t.status === 'POSTED') throw new AppError('A posted payment cannot be cancelled here — reverse its journal instead', 'VALIDATION');
  await run("UPDATE mpesa_transaction SET status = 'CANCELLED', match_note = ? WHERE id = ?", `Cancelled by ${user.username}: ${reason.trim()}`, id);
  await audit(user, 'MPESA_CANCEL', 'mpesa_transaction', id, { reason });
}

/* ------------------------------------------------------------------ C2B (paybill) */

/** Daraja's TransTime "20260920141530" → ISO. */
const transTimeToIso = (s: string | null | undefined): string | null => {
  const m = String(s ?? '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+03:00` : null;
};

/** A paybill confirmation: record it (once), match it, and post what matches. */
export async function recordC2bPayment(p: C2bPayload): Promise<{ id: number; duplicate: boolean; posted: boolean; error?: string }> {
  const receipt = String(p.TransID ?? '').trim();
  if (!receipt) throw new AppError('Confirmation without a TransID', 'VALIDATION');
  const existing = await one<{ id: number; status: MpesaStatus }>('SELECT id, status FROM mpesa_transaction WHERE mpesa_receipt = ?', receipt);
  if (existing) return { id: existing.id, duplicate: true, posted: existing.status === 'POSTED' };
  const amount = Math.round(Number(p.TransAmount) * 100);
  const phone = normalisePhone(String(p.MSISDN ?? '')) ?? String(p.MSISDN ?? '');
  const name = [p.FirstName, p.MiddleName, p.LastName].filter(Boolean).join(' ') || null;
  const match = await matchReference(p.BillRefNumber ?? null, phone);
  const ins = await run(
    `INSERT INTO mpesa_transaction (kind, status, phone, payer_name, amount, account_reference, description, mpesa_receipt, transaction_time, raw_payload,
       member_id, savings_account_id, loan_id, match_note, created_at, created_by)
     VALUES ('C2B', 'RECEIVED', ?,?,?,?,?,?,?,?,?,?,?,?,?, 'system')`,
    phone, name, amount, p.BillRefNumber ?? null, p.TransactionType ?? 'Pay Bill', receipt, transTimeToIso(p.TransTime), JSON.stringify(p).slice(0, 8000),
    match.memberId, match.savingsAccountId, match.loanId, match.note, nowIso(),
  );
  const id = Number(ins.lastInsertRowid);
  await audit(SYSTEM, 'MPESA_C2B_RECEIVED', 'mpesa_transaction', id, { receipt, amount, reference: p.BillRefNumber ?? null, match: match.note });
  const r = await postMpesaTransaction(id, SYSTEM);
  return { id, duplicate: false, posted: r.ok, error: r.error };
}

/* ------------------------------------------------------------------ STK push */

export interface StkRequestInput { phone: string; amount: Cents; savingsAccountId?: number | null; loanId?: number | null; description?: string | null }

/** Ask a handset to pay: the row is PENDING until the callback or the query job settles it. */
export async function requestStkPayment(input: StkRequestInput, user: Actor): Promise<{ id: number; customerMessage: string }> {
  const c = mpesaConfig();
  if (!c) throw new AppError('M-Pesa is not configured on this server (MPESA_CONSUMER_KEY / SECRET / SHORTCODE)', 'VALIDATION');
  const amount = Math.round(Number(input.amount));
  if (!(amount >= 100)) throw new AppError('The amount must be at least one shilling', 'VALIDATION');
  if (amount % 100) throw new AppError('M-Pesa takes whole shillings', 'VALIDATION');
  const phone = normalisePhone(input.phone);
  if (!phone) throw new AppError('A valid phone number is required', 'VALIDATION');
  if (!input.savingsAccountId && !input.loanId) throw new AppError('Pick the deposit account or loan the payment is for', 'VALIDATION');
  let memberId: number; let reference: string;
  if (input.loanId) {
    const l = await one<{ member_id: number; loan_no: string; status: string }>('SELECT member_id, loan_no, status FROM loan WHERE id = ?', input.loanId);
    if (!l) throw new AppError('Loan not found', 'NOT_FOUND');
    if (l.status !== 'DISBURSED' && l.status !== 'WRITTEN OFF') throw new AppError(`Loan is ${l.status}; nothing to pay`, 'VALIDATION');
    memberId = l.member_id; reference = l.loan_no;
  } else {
    const a = await one<{ member_id: number; account_no: string; status: string }>('SELECT member_id, account_no, status FROM savings_account WHERE id = ?', input.savingsAccountId);
    if (!a) throw new AppError('Account not found', 'NOT_FOUND');
    if (a.status !== 'ACTIVE') throw new AppError(`Account is ${a.status}`, 'VALIDATION');
    memberId = a.member_id; reference = a.account_no;
  }
  const description = (input.description?.trim() || (input.loanId ? 'Loan payment' : 'Deposit')).slice(0, 13);
  const res = await stkPush(c, { phone, amountShillings: amount / 100, accountReference: reference, description });
  const ins = await run(
    `INSERT INTO mpesa_transaction (kind, status, phone, amount, account_reference, description, merchant_request_id, checkout_request_id, result_desc,
       member_id, savings_account_id, loan_id, match_note, created_at, created_by)
     VALUES ('STK', 'PENDING', ?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    phone, amount, reference, description, res.MerchantRequestID, res.CheckoutRequestID, res.CustomerMessage ?? res.ResponseDescription,
    memberId, input.loanId ? null : input.savingsAccountId ?? null, input.loanId ?? null, `Requested by ${user.username}`, nowIso(), user.username,
  );
  const id = Number(ins.lastInsertRowid);
  await audit(user, 'MPESA_STK_REQUEST', 'mpesa_transaction', id, { phone, amount, reference });
  return { id, customerMessage: res.CustomerMessage ?? 'Payment request sent to the handset' };
}

/** The STK callback: success → RECEIVED (+ receipt, amount as paid) and post; anything else → FAILED. */
export async function handleStkCallback(p: StkCallbackPayload): Promise<{ id: number | null; posted: boolean }> {
  const cb = p.Body?.stkCallback;
  if (!cb?.CheckoutRequestID) throw new AppError('Malformed STK callback', 'VALIDATION');
  const t = await one<MpesaTransaction>('SELECT * FROM mpesa_transaction WHERE checkout_request_id = ?', cb.CheckoutRequestID);
  if (!t) return { id: null, posted: false };
  if (t.status !== 'PENDING') return { id: t.id, posted: t.status === 'POSTED' };
  if (Number(cb.ResultCode) === 0) {
    const md = stkMetadata(p);
    await run(
      `UPDATE mpesa_transaction SET status = 'RECEIVED', mpesa_receipt = ?, amount = COALESCE(?, amount), phone = COALESCE(?, phone), transaction_time = ?,
         result_code = ?, result_desc = ?, raw_payload = ? WHERE id = ?`,
      md.receipt, md.amount == null ? null : Math.round(md.amount * 100), md.phone ? normalisePhone(md.phone) : null, transTimeToIso(md.transactionDate),
      String(cb.ResultCode), cb.ResultDesc, JSON.stringify(p).slice(0, 8000), t.id,
    );
    const r = await postMpesaTransaction(t.id, SYSTEM);
    return { id: t.id, posted: r.ok };
  }
  await run("UPDATE mpesa_transaction SET status = 'FAILED', result_code = ?, result_desc = ?, raw_payload = ? WHERE id = ?", String(cb.ResultCode), cb.ResultDesc, JSON.stringify(p).slice(0, 8000), t.id);
  await audit(SYSTEM, 'MPESA_STK_FAILED', 'mpesa_transaction', t.id, { code: cb.ResultCode, desc: cb.ResultDesc });
  return { id: t.id, posted: false };
}

/** Ask Safaricom about one pending push (the screen's "Check status", and the job). */
export async function queryStkStatus(id: number): Promise<{ status: MpesaStatus; desc: string }> {
  const c = mpesaConfig();
  if (!c) throw new AppError('M-Pesa is not configured on this server', 'VALIDATION');
  const t = await one<MpesaTransaction>('SELECT * FROM mpesa_transaction WHERE id = ?', id);
  if (!t) throw new AppError('M-Pesa transaction not found', 'NOT_FOUND');
  if (t.status !== 'PENDING' || !t.checkout_request_id) return { status: t.status, desc: t.result_desc ?? '' };
  let q;
  try {
    q = await stkQuery(c, t.checkout_request_id);
  } catch (e) {
    // "The transaction is being processed" comes back as an error body — still pending.
    const msg = e instanceof Error ? e.message : String(e);
    if (/processed|processing/i.test(msg)) return { status: 'PENDING', desc: 'Still being processed' };
    throw e;
  }
  const code = String(q.ResultCode);
  if (code === '0') {
    // The query confirms payment but carries no receipt; the callback fills that in if it ever lands.
    await run("UPDATE mpesa_transaction SET status = 'RECEIVED', result_code = ?, result_desc = ?, match_note = COALESCE(match_note, '') || ' · confirmed by status query' WHERE id = ? AND status = 'PENDING'", code, q.ResultDesc, id);
    await postMpesaTransaction(id, SYSTEM);
    const after = await one<{ status: MpesaStatus }>('SELECT status FROM mpesa_transaction WHERE id = ?', id);
    return { status: after?.status ?? 'RECEIVED', desc: q.ResultDesc };
  }
  await run("UPDATE mpesa_transaction SET status = 'FAILED', result_code = ?, result_desc = ? WHERE id = ? AND status = 'PENDING'", code, q.ResultDesc, id);
  return { status: 'FAILED', desc: q.ResultDesc };
}

/** The job: pushes older than two minutes with no callback, up to a day old. */
export async function chasePendingStk(): Promise<{ checked: number; settled: number }> {
  if (!mpesaConfig()) return { checked: 0, settled: 0 };
  const rows = await all<{ id: number }>(
    "SELECT id FROM mpesa_transaction WHERE status = 'PENDING' AND kind = 'STK' AND created_at < ? AND created_at > ? ORDER BY id LIMIT 50",
    new Date(Date.now() - 2 * 60_000).toISOString(), new Date(Date.now() - 24 * 3_600_000).toISOString(),
  );
  let settled = 0;
  for (const { id } of rows) {
    try { if ((await queryStkStatus(id)).status !== 'PENDING') settled++; } catch (e) { console.warn('[mpesa] status query failed', id, e); }
  }
  // Anything older than a day with no answer is dead.
  await run("UPDATE mpesa_transaction SET status = 'FAILED', result_desc = 'No response from M-Pesa within 24 hours' WHERE status = 'PENDING' AND kind = 'STK' AND created_at < ?", new Date(Date.now() - 24 * 3_600_000).toISOString());
  return { checked: rows.length, settled };
}

/* ------------------------------------------------------------------ allocation helpers */

export const memberTargetsForAllocation = (memberId: number): Promise<{ accounts: { id: number; account_no: string; product_name: string; balance: Cents; status: string }[]; loans: { id: number; loan_no: string; product_name: string; outstanding: Cents; status: string }[] }> =>
  Promise.all([
    all<{ id: number; account_no: string; product_name: string; balance: Cents; status: string }>(
      "SELECT sa.id, sa.account_no, p.name AS product_name, sa.balance, sa.status FROM savings_account sa JOIN savings_product p ON p.id = sa.product_id WHERE sa.member_id = ? AND sa.status = 'ACTIVE' ORDER BY sa.account_no", memberId,
    ),
    all<{ id: number; loan_no: string; product_name: string; outstanding: Cents; status: string }>(
      `SELECT l.id, l.loan_no, p.name AS product_name, CASE WHEN l.status = 'WRITTEN OFF' THEN l.written_off_amount - l.recovered_after_write_off ELSE l.principal_balance + l.interest_balance + l.penalty_balance END AS outstanding, l.status
       FROM loan l JOIN loan_product p ON p.id = l.product_id WHERE l.member_id = ? AND l.status IN ('DISBURSED', 'WRITTEN OFF') ORDER BY l.loan_no`, memberId,
    ),
  ]).then(([accounts, loans]) => ({ accounts, loans }));
