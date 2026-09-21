'use client';

import { useEffect, useState } from 'react';
import { FormModal } from '@/components/ui/form-modal';
import { useEditableCard } from '@/components/ui/editable-card';
import { Field } from '@/components/ui/field';
import { MemberSelect } from '@/components/ui/member-select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useRunAction } from '@/components/ui/run-action';
import { useFormat } from '@/components/ui/format-provider';
import { today } from '@/lib/format';
import {
  requestLoanWriteOff, saveLoanWriteOff, deleteLoanWriteOffRequest, submitLoanWriteOffRequest, cancelLoanWriteOffApprovalRequest,
  approveLoanWriteOffRequest, rejectLoanWriteOffRequest, reopenLoanWriteOffRequest, postLoanWriteOffRequest, loansForWriteOff,
} from '@/app/actions/loanWriteOffs';
import type { LoanWriteOffView, Member } from '@/lib/types';

type EligibleMember = Pick<Member, 'id' | 'member_no' | 'first_name' | 'last_name'>;
type WriteOffableLoan = { id: number; loan_no: string; product_name: string; principal_balance: number; interest_balance: number; penalty_balance: number; classification: string; days_in_arrears: number };

/* ------------------------------------------------------------------ header */

function WriteOffFields({ members, initial }: { members: EligibleMember[]; initial?: LoanWriteOffView | null }) {
  const { cur } = useFormat();
  const [memberId, setMemberId] = useState(String(initial?.member_id ?? ''));
  const [loans, setLoans] = useState<WriteOffableLoan[]>([]);
  const [loanId, setLoanId] = useState(String(initial?.loan_id ?? ''));
  useEffect(() => {
    let cancelled = false;
    if (!memberId) { setLoans([]); return; }
    loansForWriteOff(Number(memberId)).then((res) => { if (!cancelled && res.ok) setLoans(res.data); });
    return () => { cancelled = true; };
  }, [memberId]);
  const loan = loans.find((l) => String(l.id) === loanId);
  return (
    <>
      <div className="grid g2">
        <MemberSelect id="f_memberId" name="memberId" members={members} value={memberId} onChange={(id) => { setMemberId(id); setLoanId(''); }} required disabled={!!initial} />
        <Field name="postingDate" label="Posting date" type="date" required defaultValue={initial?.posting_date ?? today()} hint="The date the write-off is booked in the ledger" />
      </div>
      <SearchableSelect id="f_loanId" name="loanId" label="Loan to write off" required items={loans} getValue={(l) => String(l.id)}
        getLabel={(l) => `${l.loan_no} — ${l.product_name} (${l.classification.toLowerCase()}, ${l.days_in_arrears} days)`} value={loanId} onChange={setLoanId}
        disabled={!memberId} placeholder={!memberId ? 'Pick a member first' : loans.length ? 'Search loan…' : 'No disbursed loan with a balance'} emptyText="No matching loans" />
      {loan ? (
        <div className="note">
          Principal {cur(loan.principal_balance)} · interest {cur(loan.interest_balance)} · penalties {cur(loan.penalty_balance)} = <b>{cur(loan.principal_balance + loan.interest_balance + loan.penalty_balance)}</b> to be written off.
          The figures are taken as they stand now; posting refuses if the loan moves in between.
        </div>
      ) : null}
      <Field name="reason" label="Reason" type="textarea" required defaultValue={initial?.reason ?? ''}
        hint="What collection was attempted — notices served, recovery run, guarantors charged — and why the balance is uncollectable" />
    </>
  );
}

export function NewWriteOffButton({ members }: { members: EligibleMember[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>New write-off</button>
      {open ? (
        <FormModal title="New loan write-off" wide onClose={() => setOpen(false)} onSubmit={requestLoanWriteOff}
          submitLabel="Create" successTitle="Write-off created" successDetail={(d) => `${d.no} — review it and send it for approval`} redirectTo={(d) => `/loan-write-offs/view/${d.no}`}>
          <WriteOffFields members={members} />
        </FormModal>
      ) : null}
    </>
  );
}

export function EditWriteOffForm({ writeOff, members }: { writeOff: LoanWriteOffView; members: EligibleMember[] }) {
  const { close } = useEditableCard();
  return (
    <FormModal inline title={`Edit ${writeOff.no}`} wide onClose={close} onSubmit={(v) => saveLoanWriteOff(writeOff.no, v)}
      submitLabel="Save changes" successTitle="Write-off updated" successDetail={() => 'The balances were refreshed from the loan'}>
      <WriteOffFields members={members} initial={writeOff} />
    </FormModal>
  );
}

/* ------------------------------------------------------------------ document actions */

export function SubmitButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => submitLoanWriteOffRequest(no), {
        confirm: { title: 'Send for approval?', message: 'The write-off can no longer be edited while pending.', confirmLabel: 'Send for approval' },
        successTitle: (d) => (d.autoApproved ? 'Approved — ready to post' : 'Sent for approval'),
      })}>{busy ? 'Working…' : 'Send for approval'}</button>
  );
}

export function CancelApprovalButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => cancelLoanWriteOffApprovalRequest(no), {
        confirm: { title: 'Recall this write-off?', message: 'It goes back to Open so you can amend and resubmit it.', confirmLabel: 'Recall' },
        successTitle: 'Recalled — back to Open',
      })}>{busy ? 'Working…' : 'Cancel approval request'}</button>
  );
}

export { DelegateButton } from '@/components/ui/delegate-button';

export function ApproveButton({ no, className = 'btn sm' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => approveLoanWriteOffRequest(no), {
        confirm: { title: 'Approve this write-off?', message: 'It becomes ready to post. Nothing leaves the book until it is posted.', confirmLabel: 'Approve' },
        successTitle: 'Approved — ready to post',
      })}>{busy ? 'Working…' : 'Approve'}</button>
  );
}

export function RejectButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>Reject</button>
      {open ? (
        <FormModal title="Reject write-off" onClose={() => setOpen(false)} onSubmit={(v) => rejectLoanWriteOffRequest(no, String(v.reason || ''))}
          submitLabel="Reject" submitClass="btn danger" successTitle="Rejected — back to Open" resultStyle="popup">
          <Field name="reason" label="Reason" type="textarea" required />
        </FormModal>
      ) : null}
    </>
  );
}

export function ReopenButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => reopenLoanWriteOffRequest(no), {
        confirm: { title: 'Reopen this write-off?', message: 'It goes back to Open for amendment and must be approved again.', confirmLabel: 'Reopen' },
        successTitle: 'Reopened — back to Open',
      })}>{busy ? 'Working…' : 'Reopen'}</button>
  );
}

export function PostButton({ no, total, className = 'btn sm' }: { no: string; total: number; className?: string }) {
  const { run, busy } = useRunAction();
  const { cur } = useFormat();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => postLoanWriteOffRequest(no), {
        confirm: { title: 'Post this write-off?', message: `${cur(total)} is taken off the loan book: the principal is charged to the loan-loss allowance (or bad debts) and the loan is marked written off. Anything the member pays later is recorded as bad-debt recovery. This cannot be undone from here.`, confirmLabel: 'Post write-off' },
        successTitle: 'Loan written off',
        successDetail: (d) => `${d.journalNo ?? 'No ledger entry (no principal)'} · principal ${cur(d.principal)} charged to ${d.chargedTo === 'ALLOWANCE' ? 'the allowance' : d.chargedTo === 'EXPENSE' ? 'bad debts' : 'nothing'}, interest ${cur(d.interest)} and penalties ${cur(d.penalty)} cleared`,
      })}>{busy ? 'Posting…' : 'Post write-off'}</button>
  );
}

export function DeleteButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => deleteLoanWriteOffRequest(no), {
        confirm: { title: 'Delete this write-off?', message: 'It is removed permanently. Only an open write-off can be deleted.', confirmLabel: 'Delete' },
        successTitle: 'Deleted', redirectTo: '/loan-write-offs',
      })}>{busy ? 'Working…' : 'Delete'}</button>
  );
}
