'use client';

import { useEffect, useState } from 'react';
import { FormModal } from '@/components/ui/form-modal';
import { Field } from '@/components/ui/field';
import { MemberSelect } from '@/components/ui/member-select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useRunAction } from '@/components/ui/run-action';
import { useFormat } from '@/components/ui/format-provider';
import {
  requestStkPaymentRequest, allocateMpesaRequest, postMpesaRequest, cancelMpesaRequest, queryStkRequest, allocationTargets, registerC2bUrlsRequest,
} from '@/app/actions/mpesa';
import type { Member } from '@/lib/types';

type EligibleMember = Pick<Member, 'id' | 'member_no' | 'first_name' | 'last_name' | 'phone'>;
type Target = { value: string; label: string };

/** The member's deposit accounts and loans as one pick list: "A:<id>" or "L:<id>". */
function useTargets(memberId: string): Target[] {
  const { cur } = useFormat();
  const [targets, setTargets] = useState<Target[]>([]);
  useEffect(() => {
    let cancelled = false;
    if (!memberId) { setTargets([]); return; }
    allocationTargets(Number(memberId)).then((res) => {
      if (cancelled || !res.ok) return;
      setTargets([
        ...res.data.accounts.map((a) => ({ value: `A:${a.id}`, label: `${a.account_no} — ${a.product_name} (deposit, ${cur(a.balance)})` })),
        ...res.data.loans.map((l) => ({ value: `L:${l.id}`, label: `${l.loan_no} — ${l.product_name} (loan, ${cur(l.outstanding)} owing${l.status === 'WRITTEN OFF' ? ', written off' : ''})` })),
      ]);
    });
    return () => { cancelled = true; };
  }, [memberId, cur]);
  return targets;
}

export function RequestPaymentButton({ members, configured }: { members: EligibleMember[]; configured: boolean }) {
  const [open, setOpen] = useState(false);
  const [memberId, setMemberId] = useState('');
  const [target, setTarget] = useState('');
  const targets = useTargets(memberId);
  const member = members.find((m) => String(m.id) === memberId);
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)} disabled={!configured} title={configured ? undefined : 'M-Pesa is not configured on this server'}>Request payment</button>
      {open ? (
        <FormModal title="Request an M-Pesa payment" onClose={() => setOpen(false)} onSubmit={requestStkPaymentRequest}
          submitLabel="Send to phone" successTitle="Payment request sent" successDetail={(d) => d.customerMessage} redirectTo={(d) => `/mpesa/view/${d.id}`}>
          <MemberSelect id="f_member" name="memberId" members={members} value={memberId} onChange={(id) => { setMemberId(id); setTarget(''); }} required />
          <SearchableSelect id="f_target" name="target" label="Pay into" required items={targets} getValue={(t) => t.value} getLabel={(t) => t.label}
            value={target} onChange={setTarget} disabled={!memberId} placeholder={memberId ? 'Deposit account or loan…' : 'Pick a member first'} emptyText="No active accounts or loans" />
          <div className="grid g2">
            <Field name="phone" label="Phone" required defaultValue={member?.phone ?? ''} hint="The handset that receives the prompt" />
            <Field name="amount" label="Amount" type="currency" required hint="Whole shillings" />
          </div>
          <Field name="description" label="Shown on the phone" defaultValue={target.startsWith('L:') ? 'Loan payment' : 'Deposit'} />
        </FormModal>
      ) : null}
    </>
  );
}

export function AllocateForm({ id, members, initialMemberId }: { id: number; members: EligibleMember[]; initialMemberId: number | null }) {
  const [memberId, setMemberId] = useState(initialMemberId ? String(initialMemberId) : '');
  const [target, setTarget] = useState('');
  const targets = useTargets(memberId);
  return (
    <FormModal inline title="Allocate this payment" onClose={() => undefined} onSubmit={(v) => allocateMpesaRequest(id, v)}
      submitLabel="Allocate and post" successTitle={(d) => (d.ok ? 'Posted' : 'Allocated — posting refused')} successDetail={(d) => d.error ?? 'The payment has been posted to the member'} resultStyle="popup">
      <MemberSelect id="f_alloc_member" name="memberId" members={members} value={memberId} onChange={(m) => { setMemberId(m); setTarget(''); }} required />
      <SearchableSelect id="f_alloc_target" name="target" label="Pay into" required items={targets} getValue={(t) => t.value} getLabel={(t) => t.label}
        value={target} onChange={setTarget} disabled={!memberId} placeholder={memberId ? 'Deposit account or loan…' : 'Pick a member first'} emptyText="No active accounts or loans" />
    </FormModal>
  );
}

export function PostNowButton({ id, className = 'btn sm' }: { id: number; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => postMpesaRequest(id), { successTitle: (d) => (d.ok ? 'Posted' : 'Posting refused'), successDetail: (d) => d.error ?? 'Posted to the member' })}>
      {busy ? 'Posting…' : 'Post now'}
    </button>
  );
}

export function CheckStatusButton({ id, className = 'btn sm ghost' }: { id: number; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => queryStkRequest(id), { successTitle: (d) => `M-Pesa says: ${d.status.toLowerCase()}`, successDetail: (d) => d.desc })}>
      {busy ? 'Asking…' : 'Check status'}
    </button>
  );
}

export function CancelMpesaButton({ id, className = 'btn sm ghost' }: { id: number; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>Cancel</button>
      {open ? (
        <FormModal title="Cancel this M-Pesa record" onClose={() => setOpen(false)} onSubmit={(v) => cancelMpesaRequest(id, String(v.reason || ''))}
          submitLabel="Cancel record" submitClass="btn danger" successTitle="Cancelled" resultStyle="popup">
          <div className="note">Only the record here is cancelled — no money moves. Use this for a duplicate or a payment refunded outside the system.</div>
          <Field name="reason" label="Reason" type="textarea" required />
        </FormModal>
      ) : null}
    </>
  );
}

export function RegisterUrlsButton({ className = 'btn sm ghost' }: { className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => registerC2bUrlsRequest(), { confirm: { title: 'Register the paybill callback URLs with Safaricom?', message: 'Do this once after deployment, and again if the public URL changes.', confirmLabel: 'Register' }, successTitle: 'Registered', successDetail: (d) => d.description })}>
      {busy ? 'Registering…' : 'Register paybill URLs'}
    </button>
  );
}
