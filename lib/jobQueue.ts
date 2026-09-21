/*
 * System Automation (Job Queue) — mirrors Business Central's Job Queue Entry: an admin-managed
 * list of recurring background tasks, each dispatched by `job_type` (JOB_HANDLERS below) and
 * polled unattended by the in-process scheduler (instrumentation.ts's setInterval, since this
 * app has no separate worker process). AL's own Recurrence (a Day/Time-of-day pattern) is
 * simplified here to a plain "every N minutes" interval plus an optional earliest-start date —
 * the same kind of simplification lib/memberExits.ts's member_exit_notice_days already applies
 * to a DateFormula elsewhere in this port.
 *
 * Implemented jobs: Entrance Fee Recovery (lib/entranceFeeRecovery.ts), Member Status Update
 * (lib/memberStatusUpdate.ts) and Standing Order Run (lib/standingOrders.ts). JOB_HANDLERS is
 * where a future job type would register its own runner.
 */
import { one, all, run, audit } from './db.ts';
import { AppError } from './errors.ts';
import { runEntranceFeeRecovery } from './entranceFeeRecovery.ts';
import { runMemberStatusUpdate } from './memberStatusUpdate.ts';
import { runStandingOrders } from './standingOrders.ts';
import { purgeStaleSessions } from './auth.ts';
import { runArrearsAging } from './loanService.ts';
import { runPenaltyAccrual } from './loanPenalties.ts';
import { runProvisioning } from './loanProvisioning.ts';
import { dispatchOutbox } from './outbox.ts';
import { chasePendingStk } from './mpesa/index.ts';
// The transports register themselves with the outbox when these load — the dispatcher needs them.
import './mailer.ts';
import './sms.ts';
import { hostname } from 'node:os';
import type { Actor, JobQueueEntry, JobQueueRunStatus, JobQueueStatus, JobQueueType } from './types.ts';

/** One named runner per JobQueueType — the dispatch table both the manual "Run now" button and
 *  the unattended poller call through. A handler throws to signal failure (caught and recorded
 *  by the caller) and returns a short human-readable outcome to store as last_run_message. */
const JOB_HANDLERS: Record<JobQueueType, (user: Actor) => Promise<string>> = {
  ENTRANCE_FEE_RECOVERY: async (user) => {
    const summary = await runEntranceFeeRecovery(user);
    const base = `${summary.membersRecovered} member(s) recovered, ${summary.membersActivated} activated, `
      + `total ${(summary.totalPosted / 100).toFixed(2)} posted`;
    // A per-member posting failure (a misconfigured GL account, say) doesn't roll back everyone
    // else already recovered in the same run — but it must not be reported as a plain SUCCESS
    // either, or it goes just as unnoticed as it did before this failure was even distinguished
    // from recoverOne()'s own benign skips. Throwing (rather than returning) is what makes
    // execute() mark this run ERROR, so it stands out in the Job Queue Entries list itself
    // rather than only inside a message nobody is looking at.
    const failures = summary.results.filter((r) => r.skipped_reason?.startsWith('Posting failed'));
    if (failures.length) {
      throw new Error(
        `${base} — ${failures.length} posting failure(s): ${failures[0].member_no} ${failures[0].skipped_reason}`
        + (failures.length > 1 ? ` (+${failures.length - 1} more)` : ''),
      );
    }
    return base;
  },
  MEMBER_STATUS_UPDATE: async (user) => {
    const summary = await runMemberStatusUpdate(user);
    return `${summary.markedDormant} member(s) marked Dormant, ${summary.reactivated} reactivated, `
      + `total ${(summary.totalCharged / 100).toFixed(2)} charged`;
  },
  STANDING_ORDER_RUN: async (user) => {
    const summary = await runStandingOrders(user);
    return `${summary.posted} order(s) posted, ${summary.terminated} auto-terminated, `
      + `total ${(summary.totalPosted / 100).toFixed(2)} moved`;
  },
  // Nightly arrears ageing and SASRA classification of every disbursed loan — the Loans page's
  // "Run arrears ageing" button, unattended (lib/loanService.ts runArrearsAging).
  LOAN_ARREARS_AGING: async () => {
    const r = await runArrearsAging();
    return `${r.loansProcessed} loan(s) aged as at ${r.asOf}`;
  },
  // Expired and idle sign-in sessions (lib/auth.ts purgeStaleSessions).
  SESSION_PURGE: async () => `${await purgeStaleSessions()} stale session(s) removed`,
  // Each product's monthly penalty rate on every overdue instalment, once per month (lib/loanPenalties.ts).
  LOAN_PENALTY_ACCRUAL: async (user) => {
    const r = await runPenaltyAccrual(user);
    return `${r.period}: ${r.instalments} instalment(s) on ${r.loans} loan(s) charged ${(r.totalCharged / 100).toFixed(2)}`;
  },
  // The month's loan-loss allowance movement (lib/loanProvisioning.ts).
  LOAN_PROVISIONING: async (user) => {
    const r = await runProvisioning(user);
    if (r.skipped) return r.skipped;
    return `${r.period}: allowance ${(r.previous / 100).toFixed(2)} → ${(r.required / 100).toFixed(2)} (${r.movement >= 0 ? '+' : ''}${(r.movement / 100).toFixed(2)})${r.journalNo ? ` ${r.journalNo}` : ''}`;
  },
  // Queued e-mails and SMS (lib/outbox.ts) — retries with back-off, parks what cannot be sent.
  OUTBOX_DISPATCH: async () => {
    const r = await dispatchOutbox();
    return `${r.sent} sent, ${r.retried} to retry, ${r.failed} failed`;
  },
  // STK pushes whose callback never came (lib/mpesa chasePendingStk).
  MPESA_STK_QUERY: async () => {
    const r = await chasePendingStk();
    return `${r.checked} pending request(s) checked, ${r.settled} settled`;
  },
};

/** Human-readable names for the job types, for the Admin Centre picker. */
export const JOB_TYPE_LABELS: Record<JobQueueType, string> = {
  ENTRANCE_FEE_RECOVERY: 'Entrance Fee Recovery',
  MEMBER_STATUS_UPDATE: 'Member Status Update',
  STANDING_ORDER_RUN: 'Standing Order Run',
  LOAN_ARREARS_AGING: 'Loan Arrears Ageing',
  SESSION_PURGE: 'Session Purge',
  LOAN_PENALTY_ACCRUAL: 'Loan Penalty Accrual',
  LOAN_PROVISIONING: 'Loan Provisioning',
  OUTBOX_DISPATCH: 'Message Outbox Dispatch',
  MPESA_STK_QUERY: 'M-Pesa Payment Request Status',
};

/** This instance's name on a lease — the host plus the process, so two replicas on one box differ. */
const INSTANCE = `${hostname()}#${process.pid}`;
/** A run may hold its lease this long before another instance may assume it died mid-run. */
const LEASE_MINUTES = 30;

export const listJobQueueEntries = (): Promise<JobQueueEntry[]> =>
  all<JobQueueEntry>('SELECT * FROM job_queue_entry ORDER BY code');

export const getJobQueueEntry = (id: number): Promise<JobQueueEntry | undefined> =>
  one<JobQueueEntry>('SELECT * FROM job_queue_entry WHERE id = ?', id);

/** now + run_every_minutes, expressed the way every other IsoDateTime in this app is: a plain
 *  ISO string, not a DB-side interval — keeps computeNextRunAt trivially testable and mirrors
 *  how the rest of the codebase (e.g. lib/format.ts's addMonths) does date arithmetic in JS. */
const minutesFromNow = (minutes: number): string => new Date(Date.now() + minutes * 60_000).toISOString();

export interface JobQueueEntryInput {
  code: string;
  description: string;
  job_type: JobQueueType;
  run_every_minutes: number;
  earliest_start_date?: string | null;
}

/** Shared by create and update. Code is deliberately not checked here — the edit form disables
 *  its Code field (immutable once created), and a disabled <input> is omitted from FormData
 *  entirely, so requiring it here would reject every edit. createJobQueueEntry() checks it
 *  separately, since only creation actually needs one. */
function assertValid(input: JobQueueEntryInput): void {
  if (!input.description?.trim()) throw new AppError('Description is required', 'VALIDATION');
  if (!JOB_HANDLERS[input.job_type]) throw new AppError('Invalid job type', 'VALIDATION');
  if (!Number.isFinite(input.run_every_minutes) || input.run_every_minutes < 1) {
    throw new AppError('Run every (minutes) must be at least 1', 'VALIDATION');
  }
}

/** New entries start ON HOLD — the same "an admin must deliberately switch this on" default a
 *  freshly seeded system automation should have, rather than silently moving money the moment
 *  it's created. next_run_at is still seeded to now so it is immediately due the moment the
 *  admin flips it to Ready, instead of waiting a full run_every_minutes first. */
export async function createJobQueueEntry(input: JobQueueEntryInput, user: Actor): Promise<{ id: number }> {
  if (!input.code?.trim()) throw new AppError('Code is required', 'VALIDATION');
  assertValid(input);
  const code = input.code.trim().toUpperCase();
  if (await one('SELECT 1 FROM job_queue_entry WHERE code = ?', code)) {
    throw new AppError('Job Queue Entry code already exists', 'DUPLICATE');
  }
  const now = new Date().toISOString();
  const info = await run(
    `INSERT INTO job_queue_entry
       (code, description, job_type, run_every_minutes, earliest_start_date, status, next_run_at,
        created_at, created_by)
     VALUES (?,?,?,?,?,'ON HOLD',?,?,?)`,
    code, input.description.trim(), input.job_type, Math.round(input.run_every_minutes),
    input.earliest_start_date || null, now, now, user.username,
  );
  await audit(user, 'JOB_QUEUE_ENTRY_CREATE', 'job_queue_entry', info.lastInsertRowid, { code, jobType: input.job_type });
  return { id: Number(info.lastInsertRowid) };
}

export async function updateJobQueueEntry(
  id: number, input: JobQueueEntryInput, user: Actor,
): Promise<JobQueueEntry> {
  const before = await getJobQueueEntry(id);
  if (!before) throw new AppError('Job Queue Entry not found', 'NOT_FOUND');
  assertValid(input);
  await run(
    `UPDATE job_queue_entry
     SET description = ?, job_type = ?, run_every_minutes = ?, earliest_start_date = ?, updated_at = ?, updated_by = ?
     WHERE id = ?`,
    input.description.trim(), input.job_type, Math.round(input.run_every_minutes),
    input.earliest_start_date || null, new Date().toISOString(), user.username, id,
  );
  await audit(user, 'JOB_QUEUE_ENTRY_UPDATE', 'job_queue_entry', id, { fields: Object.keys(input) });
  return (await getJobQueueEntry(id))!;
}

/** Ready <-> On Hold — flipping to Ready also seeds next_run_at to now, the same "immediately
 *  due" treatment createJobQueueEntry gives a brand new entry, so re-enabling a long-dormant
 *  entry doesn't silently wait out a full interval before its first run. */
export async function setJobQueueEntryStatus(id: number, status: JobQueueStatus, user: Actor): Promise<void> {
  const before = await getJobQueueEntry(id);
  if (!before) throw new AppError('Job Queue Entry not found', 'NOT_FOUND');
  await run(
    'UPDATE job_queue_entry SET status = ?, next_run_at = ?, updated_at = ?, updated_by = ? WHERE id = ?',
    status, status === 'READY' ? new Date().toISOString() : before.next_run_at,
    new Date().toISOString(), user.username, id,
  );
  await audit(user, 'JOB_QUEUE_ENTRY_SET_STATUS', 'job_queue_entry', id, { status });
}

export async function deleteJobQueueEntry(id: number, user: Actor): Promise<void> {
  const before = await getJobQueueEntry(id);
  if (!before) throw new AppError('Job Queue Entry not found', 'NOT_FOUND');
  await run('DELETE FROM job_queue_entry WHERE id = ?', id);
  await audit(user, 'JOB_QUEUE_ENTRY_DELETE', 'job_queue_entry', id, { code: before.code });
}

/** Guards against the poller and a manual "Run now" click overlapping on the same entry — this
 *  is a single Node process (no separate worker), so an in-memory set is enough; it resets on
 *  every restart, which is fine since nothing is "in flight" across a restart anyway. */
const running = new Set<number>();

/**
 * Take the entry's lease in the database — one atomic UPDATE that only succeeds while nobody
 * else holds a live lease — so two application instances polling the same table (or the poller
 * and a "Run now" click on another instance) cannot both run it. A lease left behind by an
 * instance that died mid-run lapses after LEASE_MINUTES.
 */
async function acquireLease(entryId: number): Promise<boolean> {
  const now = new Date().toISOString();
  const res = await run(
    `UPDATE job_queue_entry SET locked_by = ?, locked_until = ?
     WHERE id = ? AND (locked_until IS NULL OR locked_until < ?)`,
    INSTANCE, minutesFromNow(LEASE_MINUTES), entryId, now,
  );
  return res.changes === 1;
}

async function execute(entry: JobQueueEntry, user: Actor): Promise<void> {
  if (running.has(entry.id)) return;
  if (!(await acquireLease(entry.id))) return;
  running.add(entry.id);
  const startedAt = new Date().toISOString();
  try {
    const message = await JOB_HANDLERS[entry.job_type](user);
    await run(
      `UPDATE job_queue_entry
       SET last_run_at = ?, last_run_status = 'SUCCESS', last_run_message = ?, next_run_at = ?, locked_by = NULL, locked_until = NULL
       WHERE id = ?`,
      startedAt, message, minutesFromNow(entry.run_every_minutes), entry.id,
    );
  } catch (e) {
    const message = (e as Error).message || 'Run failed';
    await run(
      `UPDATE job_queue_entry
       SET last_run_at = ?, last_run_status = 'ERROR', last_run_message = ?, next_run_at = ?, locked_by = NULL, locked_until = NULL
       WHERE id = ?`,
      startedAt, message, minutesFromNow(entry.run_every_minutes), entry.id,
    );
    await audit(user, 'JOB_QUEUE_ENTRY_RUN_ERROR', 'job_queue_entry', entry.id, { message });
  } finally {
    running.delete(entry.id);
  }
}

/** Runs one entry immediately regardless of next_run_at or status — the admin screen's "Run
 *  now". Still reschedules next_run_at from this run, so a manual run doesn't leave the next
 *  unattended run due sooner than run_every_minutes after it. */
export async function runJobQueueEntryNow(id: number, user: Actor): Promise<void> {
  const entry = await getJobQueueEntry(id);
  if (!entry) throw new AppError('Job Queue Entry not found', 'NOT_FOUND');
  if (running.has(id) || (entry.locked_until && entry.locked_until > new Date().toISOString())) {
    throw new AppError(`This entry is already running${entry.locked_by ? ` on ${entry.locked_by}` : ''}`, 'VALIDATION');
  }
  await execute(entry, user);
}

/** The unattended poller's own entry point — called on an interval by instrumentation.ts.
 *  Picks up every READY entry whose earliest_start_date has arrived (or is unset) and whose
 *  next_run_at is due (or unset), and runs each as the system actor. Entries run sequentially:
 *  this is a lightly loaded background sweep, not a high-throughput queue, so there is no
 *  benefit to parallelising it and every extra concurrent job is one more thing that could
 *  contend with interactive requests for a DB connection. */
export async function runDueJobQueueEntries(): Promise<void> {
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const due = await all<JobQueueEntry>(
    `SELECT * FROM job_queue_entry
     WHERE status = 'READY'
       AND (earliest_start_date IS NULL OR earliest_start_date <= ?)
       AND (next_run_at IS NULL OR next_run_at <= ?)
     ORDER BY id`,
    today, nowIso,
  );
  const system: Actor = { id: 1, username: 'system' };
  for (const entry of due) {
    await execute(entry, system);
  }
}
