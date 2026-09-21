'use client';

import { useEffect, useState } from 'react';
import { FormModal } from '@/components/ui/form-modal';
import { useEditableCard } from '@/components/ui/editable-card';
import { Field } from '@/components/ui/field';
import { MemberSelect } from '@/components/ui/member-select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useRunAction } from '@/components/ui/run-action';
import { useFormat } from '@/components/ui/format-provider';
import { formatDate, today } from '@/lib/format';
import {
  requestLoanMoratorium, saveLoanMoratorium, deleteLoanMoratoriumRequest, submitLoanMoratoriumRequest, cancelLoanMoratoriumApprovalRequest,
  approveLoanMoratoriumRequest, rejectLoanMoratoriumRequest, reopenLoanMoratoriumRequest, postLoanMoratoriumRequest, loansForMoratorium, previewMoratorium,
} from '@/app/actions/loanMoratoriums';
import type { LoanMoratoriumView, Member, MoratoriumType } from '@/lib/types';

type EligibleMember = Pick<Member, 'id' | 'member_no' | 'first_name' | 'last_name'>;
type ReschedulableLoan = {
  id: number; loan_no: string; product_name: string; principal_balance: number; installment: number; interest_method: string;
  interest_rate: number; term_months: number; max_term_months: number; repayment_cutoff_date: number; last_due_date: string | null; first_due_date: string | null;
};
type Preview = {
  current_principal_balance: number; monthly_installment: number; repayment_period: number; loan_repayment_end_date: string | null;
  moratorium_start_date: string | null; moratorium_end_date: string | null; remaining_installments: number;
  repayment_start_date: string | null; repayment_end_date: string | null; new_monthly_installment: number;
  rows: { installment_no: number; due_date: string; principal_due: number; interest_due: number }[]; totalRows: number; totalInterest: number;
};

const TYPES: { value: MoratoriumType; label: string; hint: string }[] = [
  { value: 'RESTRUCTURE', label: 'Restructure', hint: 'A fresh schedule for the outstanding principal over a new term' },
  { value: 'PRINCIPAL', label: 'Principal moratorium', hint: 'No principal falls due for the period; interest still does' },
  { value: 'INTEREST', label: 'Interest moratorium', hint: 'No interest falls due for the period; principal still does' },
  { value: 'FULL', label: 'Full repayment moratorium', hint: 'Nothing falls due for the period' },
];

function MoratoriumFields({ members, initial }: { members: EligibleMember[]; initial?: LoanMoratoriumView | null }) {
  const { cur } = useFormat();
  const editing = !!initial;
  const [memberId, setMemberId] = useState(String(initial?.member_id ?? ''));
  const [loans, setLoans] = useState<ReschedulableLoan[]>([]);
  const [loanId, setLoanId] = useState(String(initial?.loan_id ?? ''));
  const [type, setType] = useState<MoratoriumType>(initial?.type ?? 'RESTRUCTURE');
  const [restructureDate, setRestructureDate] = useState(initial?.restructure_date ?? today());
  const [installments, setInstallments] = useState(String(initial?.installments || ''));
  const [moratoriumDate, setMoratoriumDate] = useState(initial?.moratorium_date ?? today());
  const [moratoriumPeriod, setMoratoriumPeriod] = useState(String(initial?.moratorium_period || ''));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!memberId) { setLoans([]); return; }
    loansForMoratorium(Number(memberId)).then((res) => { if (!cancelled && res.ok) setLoans(res.data); });
    return () => { cancelled = true; };
  }, [memberId]);
  const loan = loans.find((l) => String(l.id) === loanId);
  const isRestructure = type === 'RESTRUCTURE';

  // AL's field triggers, live: the derived dates and the new instalment as the officer types.
  useEffect(() => {
    let cancelled = false;
    const ready = memberId && loanId && (isRestructure ? (restructureDate && Number(installments) > 0) : (moratoriumDate && Number(moratoriumPeriod) > 0));
    if (!ready) { setPreview(null); setPreviewError(null); return; }
    previewMoratorium({ memberId, loanId, type, restructureDate, installments, moratoriumDate, moratoriumPeriod }).then((res) => {
      if (cancelled) return;
      if (res.ok) { setPreview(res.data); setPreviewError(null); } else { setPreview(null); setPreviewError(res.error); }
    });
    return () => { cancelled = true; };
  }, [memberId, loanId, type, isRestructure, restructureDate, installments, moratoriumDate, moratoriumPeriod]);

  return (
    <>
      <div className="grid g2">
        <MemberSelect id="f_memberId" name="memberId" members={members} value={memberId}
          onChange={(id) => { setMemberId(id); setLoanId(''); }} required disabled={editing} />
        <SearchableSelect id="f_loanId" name="loanId" label="Loan" required items={loans} getValue={(l) => String(l.id)}
          getLabel={(l) => `${l.loan_no} — ${l.product_name}`} value={loanId} onChange={setLoanId} disabled={!memberId}
          placeholder={!memberId ? 'Pick a member first' : loans.length ? 'Search loan…' : 'No disbursed loan with a balance'} emptyText="No matching loans"
          hint={loan ? `Principal outstanding ${cur(loan.principal_balance)} · instalment ${cur(loan.installment)} · ${loan.interest_method === 'FLAT' ? 'flat' : 'reducing balance'} at ${loan.interest_rate}% · last instalment ${loan.last_due_date ? formatDate(loan.last_due_date) : '—'}` : undefined} />
      </div>
      <div className="field">
        <label htmlFor="f_type">Type <span className="req">*</span></label>
        <select id="f_type" name="type" value={type} onChange={(e) => setType(e.target.value as MoratoriumType)}>
          {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        <div className="hint">{TYPES.find((t) => t.value === type)?.hint}</div>
      </div>
      {isRestructure ? (
        <div className="grid g2">
          <Field name="restructureDate" label="Restructure date" type="date" required defaultValue={restructureDate} onChange={(e) => setRestructureDate(e.target.value)}
            hint="The first instalment follows the product's repayment cut-off day, like a new disbursement" />
          <Field name="installments" label="New term (months)" type="number" step="1" min={1} max={loan?.max_term_months} required defaultValue={installments}
            onChange={(e) => setInstallments(e.target.value)} hint={loan ? `Up to ${loan.max_term_months} months on this product` : undefined} />
        </div>
      ) : (
        <div className="grid g2">
          <Field name="moratoriumDate" label="Moratorium date" type="date" required defaultValue={moratoriumDate} onChange={(e) => setMoratoriumDate(e.target.value)}
            hint="The pause starts at the end of this month" />
          <Field name="moratoriumPeriod" label="Moratorium period (months)" type="number" step="1" min={1} required defaultValue={moratoriumPeriod}
            onChange={(e) => setMoratoriumPeriod(e.target.value)} />
        </div>
      )}
      <Field name="reason" label="Reason" type="textarea" required defaultValue={initial?.reason ?? ''}
        hint="Why the loan is being rescheduled — required before it can be sent for approval" />

      {previewError ? <div className="note" style={{ color: 'var(--danger)' }}>{previewError}</div> : null}
      {preview ? (
        <div className="note">
          <b>What this does:</b>{' '}
          {isRestructure
            ? <>{cur(preview.current_principal_balance)} over <b>{preview.totalRows} months</b> from {formatDate(preview.repayment_start_date)} to {formatDate(preview.repayment_end_date)}.</>
            : <>Pause {formatDate(preview.moratorium_start_date)} – {formatDate(preview.moratorium_end_date)}, then <b>{preview.remaining_installments} months</b> to {formatDate(preview.repayment_end_date)}.</>}
          {' '}Instalment {cur(preview.monthly_installment)} → <b>{cur(preview.new_monthly_installment)}</b>; interest still to come {cur(preview.totalInterest)}.
          <div className="tiny muted-cell" style={{ marginTop: 4 }}>
            First rows: {preview.rows.map((r) => `#${r.installment_no} ${formatDate(r.due_date)}: ${cur(r.principal_due + r.interest_due)}`).join(' · ')}{preview.totalRows > preview.rows.length ? ' · …' : ''}
          </div>
        </div>
      ) : null}
    </>
  );
}

export function NewMoratoriumButton({ members }: { members: EligibleMember[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>New moratorium / restructure</button>
      {open ? (
        <FormModal title="New loan moratorium / restructure" wide onClose={() => setOpen(false)} onSubmit={requestLoanMoratorium}
          submitLabel="Save" successTitle="Document captured" successDetail={(d) => `${d.no} saved — review the schedule, then send it for approval`} redirectTo={(d) => `/loan-moratoriums/view/${d.no}`}>
          <MoratoriumFields members={members} />
        </FormModal>
      ) : null}
    </>
  );
}

export function EditForm({ doc, members }: { doc: LoanMoratoriumView; members: EligibleMember[] }) {
  const { close } = useEditableCard();
  return (
    <FormModal inline title={`Edit ${doc.no}`} wide onClose={close} onSubmit={(v) => saveLoanMoratorium(doc.no, v)}
      submitLabel="Save changes" successTitle="Document updated">
      <MoratoriumFields members={members} initial={doc} />
    </FormModal>
  );
}

export function SubmitButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => submitLoanMoratoriumRequest(no), {
        confirm: { title: 'Send for approval?', message: 'The document can no longer be edited while pending.', confirmLabel: 'Send for approval' },
        successTitle: (d) => (d.autoApproved ? 'Approved — ready to post' : 'Sent for approval'),
      })}>{busy ? 'Working…' : 'Send for approval'}</button>
  );
}

export function CancelApprovalButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => cancelLoanMoratoriumApprovalRequest(no), {
        confirm: { title: 'Recall this document?', message: 'It goes back to Open so you can amend and resubmit it.', confirmLabel: 'Recall' },
        successTitle: 'Recalled — back to Open',
      })}>{busy ? 'Working…' : 'Cancel approval request'}</button>
  );
}

export { DelegateButton } from '@/components/ui/delegate-button';

export function ApproveButton({ no, className = 'btn sm' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => approveLoanMoratoriumRequest(no), {
        confirm: { title: 'Approve this reschedule?', message: 'It becomes ready to post. The loan’s schedule only changes when it is posted.', confirmLabel: 'Approve' },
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
        <FormModal title="Reject" onClose={() => setOpen(false)} onSubmit={(v) => rejectLoanMoratoriumRequest(no, String(v.reason || ''))}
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
      onClick={() => run(() => reopenLoanMoratoriumRequest(no), {
        confirm: { title: 'Reopen this document?', message: 'It goes back to Open for amendment and must be approved again.', confirmLabel: 'Reopen' },
        successTitle: 'Reopened — back to Open',
      })}>{busy ? 'Working…' : 'Reopen'}</button>
  );
}

export function PostButton({ no, className = 'btn sm' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  const { cur } = useFormat();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => postLoanMoratoriumRequest(no), {
        confirm: { title: 'Post this reschedule?', message: 'The loan’s remaining schedule is replaced by the one on this document. The replaced instalments are archived, not lost.', confirmLabel: 'Post' },
        successTitle: 'Schedule replaced',
        successDetail: (d) => `${d.archived} instalment${d.archived === 1 ? '' : 's'} archived, ${d.scheduled} scheduled · new instalment ${cur(d.newInstallment)}`,
      })}>{busy ? 'Posting…' : 'Post'}</button>
  );
}

export function DeleteButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => deleteLoanMoratoriumRequest(no), {
        confirm: { title: 'Delete this document?', message: 'It is removed permanently. Only an open document can be deleted.', confirmLabel: 'Delete' },
        successTitle: 'Deleted', redirectTo: '/loan-moratoriums',
      })}>{busy ? 'Working…' : 'Delete'}</button>
  );
}
