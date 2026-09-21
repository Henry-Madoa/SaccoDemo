/*
 * Demand Notices — AL Tab52204032 "Defaulter Notice" / Tab52204033 "Defaulter Notice Lines",
 * Pages 52204052-054, Reports 52204055-057 "Defaulter 1st/2nd/3rd Notice",
 * Cod52204008.PopulateDefaulters / SendNotice.
 *
 * A notice run is dated; "Populate" lists every disbursed loan with an instalment unpaid at that
 * date, classifying each by how long the oldest unpaid instalment has been outstanding —
 * AL's bands: 1–30 days → 1st notice, 31–60 → 2nd, beyond → 3rd. Lines already sent are kept
 * (AL deletes only the un-notified ones on re-populate); a line can be skipped with a reason.
 * "Send 1st / 2nd / 3rd notices" emails the corresponding letter (lib/defaulterNoticePrint.ts, the
 * wording of the AL's RDL layouts) to every un-notified, un-skipped line of that type that has an
 * address on file — copying the Credit Department (Sacco Setup) and, from the 2nd notice on, the
 * loan's guarantors, exactly as the AL does — and stamps the line and the run.
 *
 * No G/L. A 3rd notice is the last step before a Loan Recovery (lib/loanRecoveries.ts).
 */
import {
  one, all, run, tx, nextSequence, audit, hasAnyRow,
} from './db.ts';
import { AppError } from './errors.ts';
import { daysBetween } from './loans.ts';
import { sendMail } from './mailer.ts';
import { getOrg } from './org.ts';
import { buildFilterClause, type FilterCondition, type FilterFieldDef } from './listFilters.ts';
import { buildOrderClause, type SortState } from './listSort.ts';
import type {
  Actor, Cents, DefaulterNotice, DefaulterNoticeLine, DefaulterNoticeLineView, DefaulterNoticeType, DefaulterNoticeView, IsoDate,
} from './types.ts';

export type NoticeView = 'open' | 'processed';
const VIEW_CLAUSE: Record<NoticeView, string> = { open: 'n.processed = false', processed: 'n.processed = true' };

export const NOTICE_TYPES: { value: DefaulterNoticeType; label: string; ordinal: string }[] = [
  { value: '1ST', label: '1st notice', ordinal: '1st' },
  { value: '2ND', label: '2nd notice', ordinal: '2nd' },
  { value: '3RD', label: '3rd notice', ordinal: '3rd' },
];
export const noticeTypeLabel = (t: string): string => NOTICE_TYPES.find((x) => x.value === t)?.label ?? t;

/** AL PopulateDefaulters' bands on Defaulted Days. */
export const noticeTypeForDays = (days: number): DefaulterNoticeType => (days <= 30 ? '1ST' : days <= 60 ? '2ND' : '3RD');

const SELECT_ROW = `
  SELECT n.*,
         (SELECT COUNT(*) FROM defaulter_notice_line l WHERE l.notice_no = n.no) AS line_count,
         (SELECT COUNT(*) FROM defaulter_notice_line l WHERE l.notice_no = n.no AND l.notice_type = '1ST') AS first_count,
         (SELECT COUNT(*) FROM defaulter_notice_line l WHERE l.notice_no = n.no AND l.notice_type = '2ND') AS second_count,
         (SELECT COUNT(*) FROM defaulter_notice_line l WHERE l.notice_no = n.no AND l.notice_type = '3RD') AS third_count,
         (SELECT COUNT(*) FROM defaulter_notice_line l WHERE l.notice_no = n.no AND l.notified) AS notified_count,
         COALESCE((SELECT SUM(l.total_arrears) FROM defaulter_notice_line l WHERE l.notice_no = n.no), 0) AS total_arrears
  FROM defaulter_notice n`;

const SELECT_LINE = `
  SELECT l.*, ln.loan_no, p.code AS product_code, p.name AS product_name,
         m.member_no, m.first_name AS member_first_name, m.last_name AS member_last_name, m.phone AS member_phone
  FROM defaulter_notice_line l
  JOIN loan ln ON ln.id = l.loan_id
  JOIN loan_product p ON p.id = ln.product_id
  JOIN member m ON m.id = l.member_id`;

export const NOTICE_FILTER_FIELDS: FilterFieldDef[] = [
  { key: 'no', label: 'No.', type: 'text', column: 'n.no' },
  { key: 'notice_date', label: 'Notice Date', type: 'date', column: 'n.notice_date' },
  { key: 'created_by', label: 'Created By', type: 'text', column: 'n.created_by' },
];
const SORT_COLUMNS: Record<string, string> = { no: 'n.no', notice_date: 'n.notice_date', lines: 'line_count', arrears: 'total_arrears', created_at: 'n.created_at' };

export interface ListNoticesOptions { view?: NoticeView; search?: string; filters?: FilterCondition[]; sort?: SortState | null }

export const listDefaulterNotices = ({ view, search = '', filters = [], sort = null }: ListNoticesOptions = {}): Promise<DefaulterNoticeView[]> => {
  const { clause, params } = buildFilterClause(NOTICE_FILTER_FIELDS, filters);
  const orderBy = buildOrderClause(SORT_COLUMNS, sort, 'n.no DESC');
  return all<DefaulterNoticeView>(
    `${SELECT_ROW} WHERE (n.no ILIKE @like OR n.notice_date ILIKE @like) ${view ? `AND ${VIEW_CLAUSE[view]}` : ''} ${clause} ${orderBy}`,
    { like: `%${String(search).trim()}%`, ...params },
  );
};

export const getDefaulterNotice = (no: string): Promise<DefaulterNoticeView | undefined> =>
  one<DefaulterNoticeView>(`${SELECT_ROW} WHERE n.no = ?`, no);

export const hasAnyDefaulterNotices = (view?: NoticeView): Promise<boolean> =>
  hasAnyRow('defaulter_notice n', view ? VIEW_CLAUSE[view] : undefined);

export async function getAdjacentNoticeNos(no: string, view?: NoticeView): Promise<{ prevNo: string | null; nextNo: string | null }> {
  const clause = view ? `AND ${VIEW_CLAUSE[view]}` : '';
  const [prev, next] = await Promise.all([
    one<{ no: string }>(`SELECT n.no FROM defaulter_notice n WHERE n.no < ? ${clause} ORDER BY n.no DESC LIMIT 1`, no),
    one<{ no: string }>(`SELECT n.no FROM defaulter_notice n WHERE n.no > ? ${clause} ORDER BY n.no ASC LIMIT 1`, no),
  ]);
  return { prevNo: prev?.no ?? null, nextNo: next?.no ?? null };
}

export interface ListNoticeLinesOptions { type?: DefaulterNoticeType | null; search?: string }

export const listDefaulterNoticeLines = (no: string, { type = null, search = '' }: ListNoticeLinesOptions = {}): Promise<DefaulterNoticeLineView[]> =>
  all<DefaulterNoticeLineView>(
    `${SELECT_LINE}
     WHERE l.notice_no = ? AND (?::text IS NULL OR l.notice_type = ?)
       AND (m.member_no ILIKE ? OR m.first_name ILIKE ? OR m.last_name ILIKE ? OR ln.loan_no ILIKE ?)
     ORDER BY l.notice_type, l.defaulted_days DESC, ln.loan_no`,
    no, type, type, `%${search.trim()}%`, `%${search.trim()}%`, `%${search.trim()}%`, `%${search.trim()}%`,
  );

export const getDefaulterNoticeLine = (id: number): Promise<DefaulterNoticeLineView | undefined> =>
  one<DefaulterNoticeLineView>(`${SELECT_LINE} WHERE l.id = ?`, id);

/** Every notice ever issued on a loan — for the loan card and the recovery document. */
export const listLoanNoticeHistory = (loanId: number): Promise<(DefaulterNoticeLineView & { notice_date: IsoDate })[]> =>
  all(
    `SELECT l.*, n.notice_date, ln.loan_no, p.code AS product_code, p.name AS product_name,
            m.member_no, m.first_name AS member_first_name, m.last_name AS member_last_name, m.phone AS member_phone
     FROM defaulter_notice_line l
     JOIN defaulter_notice n ON n.no = l.notice_no
     JOIN loan ln ON ln.id = l.loan_id
     JOIN loan_product p ON p.id = ln.product_id
     JOIN member m ON m.id = l.member_id
     WHERE l.loan_id = ? ORDER BY n.notice_date DESC, l.id DESC`,
    loanId,
  );

/* ------------------------------------------------------------ header */

export async function createDefaulterNotice(noticeDate: IsoDate, user: Actor): Promise<{ no: string }> {
  if (!noticeDate) throw new AppError('A notice date is required', 'VALIDATION');
  const no = await nextSequence('DEFAULTER_NOTICE');
  await run('INSERT INTO defaulter_notice (no, notice_date, created_at, created_by) VALUES (?,?,?,?)', no, noticeDate, new Date().toISOString(), user.username);
  await audit(user, 'DEFAULTER_NOTICE_CREATE', 'defaulter_notice', no, { noticeDate });
  return { no };
}

async function openNotice(no: string): Promise<DefaulterNotice> {
  const n = await one<DefaulterNotice>('SELECT * FROM defaulter_notice WHERE no = ?', no);
  if (!n) throw new AppError('Notice run not found', 'NOT_FOUND');
  if (n.processed) throw new AppError('This notice run has been closed', 'VALIDATION');
  return n;
}

export async function updateDefaulterNotice(no: string, noticeDate: IsoDate, user: Actor): Promise<void> {
  await openNotice(no);
  if (!noticeDate) throw new AppError('A notice date is required', 'VALIDATION');
  await run('UPDATE defaulter_notice SET notice_date = ? WHERE no = ?', noticeDate, no);
  await audit(user, 'DEFAULTER_NOTICE_UPDATE', 'defaulter_notice', no, { noticeDate });
}

export async function deleteDefaulterNotice(no: string, user: Actor): Promise<void> {
  await openNotice(no);
  if (await one('SELECT 1 FROM defaulter_notice_line WHERE notice_no = ? AND notified LIMIT 1', no)) {
    throw new AppError('Notices have already been sent from this run — it cannot be deleted', 'VALIDATION');
  }
  await run('DELETE FROM defaulter_notice WHERE no = ?', no);
  await audit(user, 'DEFAULTER_NOTICE_DELETE', 'defaulter_notice', no, {});
}

/** Closes the run so it can no longer be re-populated or sent from. AL's `Processed`. */
export async function closeDefaulterNotice(no: string, user: Actor): Promise<void> {
  await openNotice(no);
  await run('UPDATE defaulter_notice SET processed = true WHERE no = ?', no);
  await audit(user, 'DEFAULTER_NOTICE_CLOSE', 'defaulter_notice', no, {});
}

/* ------------------------------------------------------------ populate */

interface DefaultingLoan {
  id: number; member_id: number; email: string | null;
  penalty_balance: Cents; principal_balance: Cents; interest_balance: Cents;
  arrears: Cents; oldest: IsoDate | null; defaulted_installments: number; other_guarantors: number;
}

/** Every disbursed loan with an instalment unpaid at `asOf`, with the figures a notice line carries. */
export const defaultingLoansAt = (asOf: IsoDate): Promise<DefaultingLoan[]> =>
  all<DefaultingLoan>(
    `SELECT l.id, l.member_id, m.email, l.penalty_balance, l.principal_balance, l.interest_balance,
            COALESCE(SUM((s.principal_due - s.principal_paid) + (s.interest_due - s.interest_paid)), 0) AS arrears,
            MIN(s.due_date) AS oldest,
            COUNT(s.id) AS defaulted_installments,
            (SELECT COUNT(*) FROM loan_guarantor g WHERE g.loan_id = l.id AND g.status = 'COMMITTED' AND g.member_id <> l.member_id) AS other_guarantors
     FROM loan l
     JOIN member m ON m.id = l.member_id
     JOIN loan_schedule s ON s.loan_id = l.id AND s.due_date <= ? AND s.status <> 'PAID'
     WHERE l.status = 'DISBURSED'
     GROUP BY l.id, m.email
     HAVING COALESCE(SUM((s.principal_due - s.principal_paid) + (s.interest_due - s.interest_paid)), 0) > 0
     ORDER BY l.id`,
    asOf,
  );

export interface PopulateResult { added: number; kept: number; removed: number }

/** AL PopulateDefaulters: replace every un-notified line with today's defaulters; sent lines stay. */
export async function populateDefaulters(no: string, user: Actor): Promise<PopulateResult> {
  const n = await openNotice(no);
  return tx(async () => {
    const removed = (await run('DELETE FROM defaulter_notice_line WHERE notice_no = ? AND notified = false', no)).changes;
    const sent = new Set((await all<{ loan_id: number }>('SELECT loan_id FROM defaulter_notice_line WHERE notice_no = ?', no)).map((r) => r.loan_id));
    let added = 0;
    for (const l of await defaultingLoansAt(n.notice_date)) {
      if (sent.has(l.id) || !l.oldest) continue;
      const days = Math.max(daysBetween(l.oldest, n.notice_date), 0);
      if (days <= 0) continue;
      await run(
        `INSERT INTO defaulter_notice_line
           (notice_no, loan_id, member_id, total_arrears, loan_balance, defaulted_days, defaulted_installments, notice_type, email, self_guarantee)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        no, l.id, l.member_id, Number(l.arrears) + Number(l.penalty_balance),
        Number(l.principal_balance) + Number(l.interest_balance) + Number(l.penalty_balance),
        days, l.defaulted_installments, noticeTypeForDays(days), l.email, Number(l.other_guarantors) === 0,
      );
      added++;
    }
    await audit(user, 'DEFAULTER_NOTICE_POPULATE', 'defaulter_notice', no, { added, kept: sent.size, removed });
    return { added, kept: sent.size, removed };
  });
}

/** AL Tab52204033 "Skip Reason" OnValidate — a reason skips the line; clearing it un-skips. */
export async function setNoticeLineSkip(lineId: number, reason: string | null, user: Actor): Promise<void> {
  const line = await one<DefaulterNoticeLine>('SELECT * FROM defaulter_notice_line WHERE id = ?', lineId);
  if (!line) throw new AppError('Line not found', 'NOT_FOUND');
  await openNotice(line.notice_no);
  if (line.notified) throw new AppError('This notice has already been sent', 'VALIDATION');
  const r = reason?.trim() || null;
  await run('UPDATE defaulter_notice_line SET skip = ?, skip_reason = ? WHERE id = ?', !!r, r, lineId);
  await audit(user, 'DEFAULTER_NOTICE_LINE_SKIP', 'defaulter_notice', line.notice_no, { lineId, reason: r });
}

/** An officer can move a line to a different notice than the day-band put it on. */
export async function setNoticeLineType(lineId: number, type: DefaulterNoticeType, user: Actor): Promise<void> {
  const line = await one<DefaulterNoticeLine>('SELECT * FROM defaulter_notice_line WHERE id = ?', lineId);
  if (!line) throw new AppError('Line not found', 'NOT_FOUND');
  await openNotice(line.notice_no);
  if (line.notified) throw new AppError('This notice has already been sent', 'VALIDATION');
  if (!NOTICE_TYPES.some((t) => t.value === type)) throw new AppError('Invalid notice type', 'VALIDATION');
  await run('UPDATE defaulter_notice_line SET notice_type = ? WHERE id = ?', type, lineId);
  await audit(user, 'DEFAULTER_NOTICE_LINE_TYPE', 'defaulter_notice', line.notice_no, { lineId, type });
}

/* ------------------------------------------------------------ send */

export interface SendNoticesResult { sent: number; skippedNoEmail: number; failed: { loan_no: string; error: string }[] }

/** The addresses a notice goes to: the member, the Credit Department, and (2nd/3rd) the guarantors. */
export async function noticeRecipients(line: DefaulterNoticeLineView, type: DefaulterNoticeType): Promise<string[]> {
  const to = new Set<string>();
  if (line.email?.trim()) to.add(line.email.trim());
  const org = await getOrg();
  if (org?.credit_department_email?.trim()) to.add(org.credit_department_email.trim());
  if (type !== '1ST') {
    const guarantors = await all<{ email: string | null }>(
      `SELECT m.email FROM loan_guarantor g JOIN member m ON m.id = g.member_id
       WHERE g.loan_id = ? AND g.status = 'COMMITTED' AND m.id <> ? AND m.email IS NOT NULL AND m.email <> ''`,
      line.loan_id, line.member_id,
    );
    for (const g of guarantors) if (g.email?.trim()) to.add(g.email.trim());
  }
  return [...to];
}

/**
 * AL SendNotice — one letter per un-notified, un-skipped line of `type` that has an address,
 * attaching the same document the "Print notice" button renders. Each line is stamped as it
 * goes (AL COMMITs per line), so a failure part-way leaves the sent ones sent.
 */
export async function sendDefaulterNotices(no: string, type: DefaulterNoticeType, user: Actor): Promise<SendNoticesResult> {
  const n = await openNotice(no);
  const { buildDefaulterNoticePrint } = await import('./defaulterNoticePrint.ts');
  const { renderDocument } = await import('./documentPrint.ts');
  const lines = await all<DefaulterNoticeLineView>(
    `${SELECT_LINE} WHERE l.notice_no = ? AND l.notice_type = ? AND l.notified = false AND l.skip = false ORDER BY ln.loan_no`, no, type,
  );
  const ordinal = NOTICE_TYPES.find((t) => t.value === type)!.ordinal;
  let sent = 0;
  let skippedNoEmail = 0;
  const failed: SendNoticesResult['failed'] = [];
  for (const line of lines) {
    const to = await noticeRecipients(line, type);
    if (!line.email?.trim()) { skippedNoEmail++; continue; }
    try {
      const doc = await buildDefaulterNoticePrint(`${no}-${line.loan_id}`);
      if (!doc) throw new Error('Letter could not be built');
      await sendMail({
        to,
        subject: `Loan Repayment Default ${ordinal} Notice - ${line.member_no}`,
        html: renderDocument(doc),
        reference: { type: 'DEFAULTER_NOTICE', no: `${no}-${line.loan_id}` },
      });
      await run('UPDATE defaulter_notice_line SET notified = true, notified_at = ?, notified_to = ? WHERE id = ?', new Date().toISOString(), to.join(', '), line.id);
      sent++;
    } catch (e) {
      failed.push({ loan_no: line.loan_no, error: (e as Error).message });
    }
  }
  if (sent) {
    const col = type === '1ST' ? 'first_notice_sent_at' : type === '2ND' ? 'second_notice_sent_at' : 'third_notice_sent_at';
    await run(`UPDATE defaulter_notice SET ${col} = ? WHERE no = ?`, new Date().toISOString(), no);
  }
  await audit(user, 'DEFAULTER_NOTICE_SEND', 'defaulter_notice', no, { type, sent, skippedNoEmail, failed: failed.length, noticeDate: n.notice_date });
  return { sent, skippedNoEmail, failed };
}
