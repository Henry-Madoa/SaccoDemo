'use client';

import { useState } from 'react';
import { FormModal } from '@/components/ui/form-modal';
import { useEditableCard } from '@/components/ui/editable-card';
import { Field } from '@/components/ui/field';
import { useRunAction } from '@/components/ui/run-action';
import { today } from '@/lib/format';
import {
  requestDefaulterNotice, saveDefaulterNotice, deleteDefaulterNoticeRequest, closeDefaulterNoticeRequest, populateDefaultersRequest,
  skipNoticeLine, changeNoticeLineType, sendDefaulterNoticesRequest,
} from '@/app/actions/defaulterNotices';
import type { DefaulterNoticeLineView, DefaulterNoticeType, DefaulterNoticeView } from '@/lib/types';

const TYPES: { value: DefaulterNoticeType; label: string }[] = [
  { value: '1ST', label: '1st notice' }, { value: '2ND', label: '2nd notice' }, { value: '3RD', label: '3rd notice' },
];

export function NewNoticeRunButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>New notice run</button>
      {open ? (
        <FormModal title="New demand notice run" onClose={() => setOpen(false)} onSubmit={requestDefaulterNotice}
          submitLabel="Create" successTitle="Notice run created" successDetail={(d) => `${d.no} — now populate the defaulters`} redirectTo={(d) => `/defaulter-notices/view/${d.no}`}>
          <Field name="noticeDate" label="Notice date" type="date" required defaultValue={today()}
            hint="Arrears are measured at this date, and it is the date printed on every letter" />
        </FormModal>
      ) : null}
    </>
  );
}

export function EditNoticeForm({ notice }: { notice: DefaulterNoticeView }) {
  const { close } = useEditableCard();
  return (
    <FormModal inline title={`Edit ${notice.no}`} onClose={close} onSubmit={(v) => saveDefaulterNotice(notice.no, v)}
      submitLabel="Save changes" successTitle="Notice run updated">
      <Field name="noticeDate" label="Notice date" type="date" required defaultValue={notice.notice_date}
        hint="Re-populate after changing the date — the arrears on each line were measured at the old one" />
    </FormModal>
  );
}

export function PopulateButton({ no, className = 'btn' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => populateDefaultersRequest(no), {
        confirm: { title: 'Populate defaulters?', message: 'Every loan with an instalment unpaid at the notice date is listed. Lines already sent are kept; the rest are replaced.', confirmLabel: 'Populate' },
        successTitle: 'Defaulters populated',
        successDetail: (d) => `${d.added} loan${d.added === 1 ? '' : 's'} listed, ${d.kept} already-sent kept, ${d.removed} replaced`,
      })}>{busy ? 'Populating…' : 'Populate defaulters'}</button>
  );
}

export function SendNoticesButton({ no, type, count, className = 'btn sm' }: { no: string; type: DefaulterNoticeType; count: number; className?: string }) {
  const { run, busy } = useRunAction();
  const label = TYPES.find((t) => t.value === type)!.label;
  return (
    <button type="button" className={className} disabled={busy || count === 0}
      onClick={() => run(() => sendDefaulterNoticesRequest(no, type), {
        confirm: {
          title: `Send the ${label} to ${count} member${count === 1 ? '' : 's'}?`,
          message: `Each member with an e-mail address on file gets the letter${type === '1ST' ? '' : ', copied to their guarantors'}, with the Credit Department copied. Lines without an address are left for printing.`,
          confirmLabel: 'Send',
        },
        successTitle: (d) => `${d.sent} ${label}${d.sent === 1 ? '' : 's'} sent`,
        successDetail: (d) => `${d.skippedNoEmail} without an e-mail address${d.failed.length ? ` · ${d.failed.length} failed: ${d.failed.map((f) => f.loan_no).join(', ')}` : ''}`,
      })}>{busy ? 'Sending…' : `Send ${label}s`}</button>
  );
}

export function CloseRunButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => closeDefaulterNoticeRequest(no), {
        confirm: { title: 'Close this notice run?', message: 'It can no longer be re-populated or sent from. Letters can still be printed.', confirmLabel: 'Close run' },
        successTitle: 'Notice run closed',
      })}>{busy ? 'Working…' : 'Close run'}</button>
  );
}

export function DeleteRunButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => deleteDefaulterNoticeRequest(no), {
        confirm: { title: 'Delete this notice run?', message: 'It and its lines are removed. A run that has sent notices cannot be deleted.', confirmLabel: 'Delete' },
        successTitle: 'Deleted', redirectTo: '/defaulter-notices',
      })}>{busy ? 'Working…' : 'Delete'}</button>
  );
}

/** A notice line's own controls: move it to another notice, or skip it with a reason. */
export function LineControls({ no, line, canEdit }: { no: string; line: DefaulterNoticeLineView; canEdit: boolean }) {
  const { run, busy } = useRunAction();
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState(line.skip_reason ?? '');
  if (line.notified || !canEdit) return null;
  if (!editing) {
    return (
      <div className="inline" style={{ justifyContent: 'flex-end' }}>
        <select aria-label="Notice type" value={line.notice_type} disabled={busy}
          onChange={(e) => run(() => changeNoticeLineType(no, line.id, e.target.value as DefaulterNoticeType), 'Moved')}>
          {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        <button type="button" className="btn sm ghost" onClick={() => setEditing(true)}>{line.skip ? 'Edit skip' : 'Skip'}</button>
      </div>
    );
  }
  return (
    <div className="inline" style={{ justifyContent: 'flex-end' }}>
      <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason to skip (blank = un-skip)" aria-label="Skip reason" style={{ width: 220 }} />
      <button type="button" className="btn sm" disabled={busy}
        onClick={() => run(() => skipNoticeLine(no, line.id, { reason }), reason.trim() ? 'Line skipped' : 'Line back in the run').then(() => setEditing(false))}>{busy ? 'Saving…' : 'Save'}</button>
      <button type="button" className="btn sm ghost" disabled={busy} onClick={() => { setReason(line.skip_reason ?? ''); setEditing(false); }}>Cancel</button>
    </div>
  );
}
