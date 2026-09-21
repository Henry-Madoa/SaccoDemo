'use client';

import { useEffect, useState } from 'react';
import { FormModal } from '@/components/ui/form-modal';
import { useEditableCard } from '@/components/ui/editable-card';
import { Field } from '@/components/ui/field';
import { MemberSelect } from '@/components/ui/member-select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useRunAction } from '@/components/ui/run-action';
import { useFormat } from '@/components/ui/format-provider';
import { Money } from '@/components/ui/money';
import { today } from '@/lib/format';
import {
  requestLoanRecovery, saveLoanRecovery, deleteLoanRecoveryRequest, apportionLoanRecoveryRequest, saveRecoveryAccount, addRecoveryAccountRequest,
  removeRecoveryAccountRequest, saveRecoveryLine, removeRecoveryLineRequest, submitLoanRecoveryRequest, cancelLoanRecoveryApprovalRequest,
  approveLoanRecoveryRequest, rejectLoanRecoveryRequest, reopenLoanRecoveryRequest, postLoanRecoveryRequest, loansForRecovery,
  depositAccountsForRecovery, previewRecoveryFigures,
} from '@/app/actions/loanRecoveries';
import type { GuarantorRecoveryType, LoanProduct, LoanRecoveryAccountView, LoanRecoveryLineView, LoanRecoveryView, Member } from '@/lib/types';

type EligibleMember = Pick<Member, 'id' | 'member_no' | 'first_name' | 'last_name'>;
type RecoverableLoan = { id: number; loan_no: string; product_name: string; principal_balance: number; classification: string; days_in_arrears: number };
type DepositAccount = { id: number; account_no: string; product_name: string; balance: number };

/* ------------------------------------------------------------------ header */

function RecoveryFields({ members, initial }: { members: EligibleMember[]; initial?: LoanRecoveryView | null }) {
  const { cur } = useFormat();
  const [memberId, setMemberId] = useState(String(initial?.member_id ?? ''));
  const [loans, setLoans] = useState<RecoverableLoan[]>([]);
  const [loanId, setLoanId] = useState(String(initial?.loan_id ?? ''));
  const [postingDate, setPostingDate] = useState(initial?.posting_date ?? today());
  const [figures, setFigures] = useState<{ loanBalance: number; accruedInterest: number; totalRecoverable: number; memberDeposits: number } | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!memberId) { setLoans([]); return; }
    loansForRecovery(Number(memberId)).then((res) => { if (!cancelled && res.ok) setLoans(res.data); });
    return () => { cancelled = true; };
  }, [memberId]);
  useEffect(() => {
    let cancelled = false;
    if (!loanId || !postingDate) { setFigures(null); return; }
    previewRecoveryFigures(Number(loanId), postingDate).then((res) => { if (!cancelled) setFigures(res.ok ? res.data : null); });
    return () => { cancelled = true; };
  }, [loanId, postingDate]);
  return (
    <>
      <div className="grid g2">
        <MemberSelect id="f_memberId" name="memberId" members={members} value={memberId} onChange={(id) => { setMemberId(id); setLoanId(''); }} required disabled={!!initial} />
        <Field name="postingDate" label="Posting date" type="date" required defaultValue={postingDate} onChange={(e) => setPostingDate(e.target.value)}
          hint="What the loan owes is measured at this date" />
      </div>
      <SearchableSelect id="f_loanId" name="loanId" label="Defaulted loan" required items={loans} getValue={(l) => String(l.id)}
        getLabel={(l) => `${l.loan_no} — ${l.product_name} (${l.classification.toLowerCase()}, ${l.days_in_arrears} days)`} value={loanId} onChange={setLoanId}
        disabled={!memberId} placeholder={!memberId ? 'Pick a member first' : loans.length ? 'Search loan…' : 'No disbursed loan with a balance'} emptyText="No matching loans" />
      {figures ? (
        <div className="note">
          Balance due {cur(figures.loanBalance)} + accrued interest {cur(figures.accruedInterest)} = <b>{cur(figures.totalRecoverable)}</b> recoverable ·
          member&apos;s deposits {cur(figures.memberDeposits)}
        </div>
      ) : null}
      <Field name="reason" label="Reason" type="textarea" required defaultValue={initial?.reason ?? ''}
        hint="The notices served and why recovery is now being enforced — required before it can be sent for approval" />
      {initial ? <div className="note">Changing the loan or member clears the recovery sources — apportion again afterwards.</div> : null}
    </>
  );
}

export function NewRecoveryButton({ members }: { members: EligibleMember[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>New loan recovery</button>
      {open ? (
        <FormModal title="New loan recovery" wide onClose={() => setOpen(false)} onSubmit={requestLoanRecovery}
          submitLabel="Create" successTitle="Recovery created" successDetail={(d) => `${d.no} — now apportion the balance across the member's deposits and guarantors`} redirectTo={(d) => `/loan-recoveries/view/${d.no}`}>
          <RecoveryFields members={members} />
        </FormModal>
      ) : null}
    </>
  );
}

export function EditRecoveryForm({ recovery, members }: { recovery: LoanRecoveryView; members: EligibleMember[] }) {
  const { close } = useEditableCard();
  return (
    <FormModal inline title={`Edit ${recovery.no}`} wide onClose={close} onSubmit={(v) => saveLoanRecovery(recovery.no, v)}
      submitLabel="Save changes" successTitle="Recovery updated">
      <RecoveryFields members={members} initial={recovery} />
    </FormModal>
  );
}

export function ApportionButton({ no, className = 'btn' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  const { cur } = useFormat();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => apportionLoanRecoveryRequest(no), {
        confirm: { title: 'Apportion the loan balance?', message: 'The member’s non-withdrawable deposits are taken first; any shortfall is split across the guarantors pro rata to what each guaranteed, as liability loans. Existing sources are replaced.', confirmLabel: 'Apportion' },
        successTitle: 'Balance apportioned',
        successDetail: (d) => `${cur(d.selfRecovery)} from ${d.accounts} own account${d.accounts === 1 ? '' : 's'}, ${cur(d.guarantorRecovery)} across ${d.guarantors} guarantor${d.guarantors === 1 ? '' : 's'}${d.shortfall > 0 ? ` · ${cur(d.shortfall)} still unsourced` : ''}`,
      })}>{busy ? 'Working…' : 'Apportion loan balance'}</button>
  );
}

/* ------------------------------------------------------------------ own deposit accounts */

export function AccountRow({ no, account, canEdit }: { no: string; account: LoanRecoveryAccountView; canEdit: boolean }) {
  const { run, busy } = useRunAction();
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState((Number(account.recovery_amount) / 100).toFixed(2));
  if (!editing) {
    return (
      <tr>
        <td className="mono">{account.account_no}</td>
        <td>{account.product_name}</td>
        <td className="num"><Money cents={account.live_balance} /></td>
        <td className="num"><b><Money cents={account.recovery_amount} /></b></td>
        <td className="num">{canEdit ? (
          <div className="inline" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn sm ghost" onClick={() => setEditing(true)}>Edit</button>
            <button type="button" className="btn sm ghost" disabled={busy}
              onClick={() => run(() => removeRecoveryAccountRequest(no, account.id), { confirm: { title: 'Remove this account from the recovery?', message: account.account_no, confirmLabel: 'Remove' }, successTitle: 'Removed' })}>Remove</button>
          </div>) : null}</td>
      </tr>
    );
  }
  return (
    <tr>
      <td className="mono">{account.account_no}</td>
      <td>{account.product_name}</td>
      <td className="num"><Money cents={account.live_balance} /></td>
      <td className="num"><input type="number" step="0.01" min="0" max={(Number(account.live_balance) / 100).toFixed(2)} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Recovery amount" style={{ width: 130, textAlign: 'right' }} /></td>
      <td className="num"><div className="inline" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => saveRecoveryAccount(no, account.id, { amount }), 'Updated').then(() => setEditing(false))}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn sm ghost" disabled={busy} onClick={() => { setAmount((Number(account.recovery_amount) / 100).toFixed(2)); setEditing(false); }}>Cancel</button>
      </div></td>
    </tr>
  );
}

export function AddAccountRow({ no, memberId, existingAccountIds }: { no: string; memberId: number; existingAccountIds: number[] }) {
  const { run, busy } = useRunAction();
  const [accounts, setAccounts] = useState<DepositAccount[]>([]);
  const [accountId, setAccountId] = useState('');
  const [amount, setAmount] = useState('');
  useEffect(() => {
    let cancelled = false;
    depositAccountsForRecovery(memberId).then((res) => { if (!cancelled && res.ok) setAccounts(res.data.filter((a) => !existingAccountIds.includes(a.id))); });
    return () => { cancelled = true; };
  }, [memberId, existingAccountIds]);
  const acct = accounts.find((a) => String(a.id) === accountId);
  if (!accounts.length) return null;
  return (
    <tr>
      <td colSpan={2}>
        <SearchableSelect id="f_recAccount" name="savingsAccountId" ariaLabel="Account" items={accounts} getValue={(a) => String(a.id)}
          getLabel={(a) => `${a.account_no} — ${a.product_name}`} value={accountId} onChange={setAccountId} placeholder="Add another deposit account…" emptyText="No matching accounts" />
      </td>
      <td className="num">{acct ? <Money cents={acct.balance} /> : '—'}</td>
      <td className="num"><input type="number" step="0.01" min="0" max={acct ? (acct.balance / 100).toFixed(2) : undefined} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Recovery amount" placeholder="0.00" style={{ width: 130, textAlign: 'right' }} disabled={!acct} /></td>
      <td className="num"><button type="button" className="btn sm" disabled={busy || !acct || !(Number(amount) > 0)}
        onClick={() => run(() => addRecoveryAccountRequest(no, { savingsAccountId: accountId, amount }), 'Account added').then(() => { setAccountId(''); setAmount(''); })}>{busy ? 'Adding…' : 'Add'}</button></td>
    </tr>
  );
}

/* ------------------------------------------------------------------ guarantor lines */

export function GuarantorLineRow({ no, line, products, canEdit }: { no: string; line: LoanRecoveryLineView; products: LoanProduct[]; canEdit: boolean }) {
  const { run, busy } = useRunAction();
  const [editing, setEditing] = useState(false);
  const [type, setType] = useState<GuarantorRecoveryType>(line.recovery_type);
  const [amount, setAmount] = useState((Number(line.recovery_amount) / 100).toFixed(2));
  const [productId, setProductId] = useState(String(line.product_id ?? ''));
  const [accounts, setAccounts] = useState<DepositAccount[]>([]);
  const [accountId, setAccountId] = useState(String(line.savings_account_id ?? ''));
  useEffect(() => {
    if (!editing || type !== 'DEPOSITS') return;
    let cancelled = false;
    depositAccountsForRecovery(line.member_id).then((res) => { if (!cancelled && res.ok) setAccounts(res.data); });
    return () => { cancelled = true; };
  }, [editing, type, line.member_id]);
  const typeLabel = line.recovery_type === 'DEPOSITS' ? 'From deposits' : 'Liability loan';
  if (!editing) {
    return (
      <tr>
        <td><b>{line.member_first_name} {line.member_last_name}</b><div className="tiny mono">{line.member_no}</div></td>
        <td className="num"><Money cents={line.member_deposits} /></td>
        <td className="num"><Money cents={line.outstanding_guarantee} /></td>
        <td>{typeLabel}<div className="tiny muted-cell">{line.recovery_type === 'DEPOSITS' ? (line.account_no ?? 'no account set') : (line.product_name ?? 'no product set')}</div></td>
        <td className="num"><b><Money cents={line.recovery_amount} /></b></td>
        <td>{line.created_loan_no ? <span className="mono">{line.created_loan_no}</span> : '—'}</td>
        <td className="num">{canEdit ? (
          <div className="inline" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn sm ghost" onClick={() => setEditing(true)}>Edit</button>
            <button type="button" className="btn sm ghost" disabled={busy}
              onClick={() => run(() => removeRecoveryLineRequest(no, line.id), { confirm: { title: 'Remove this guarantor from the recovery?', message: `${line.member_first_name} ${line.member_last_name}`, confirmLabel: 'Remove' }, successTitle: 'Removed' })}>Remove</button>
          </div>) : null}</td>
      </tr>
    );
  }
  return (
    <tr>
      <td><b>{line.member_first_name} {line.member_last_name}</b><div className="tiny mono">{line.member_no}</div></td>
      <td className="num"><Money cents={line.member_deposits} /></td>
      <td className="num"><Money cents={line.outstanding_guarantee} /></td>
      <td>
        <select aria-label="Recovery type" value={type} onChange={(e) => setType(e.target.value as GuarantorRecoveryType)} style={{ width: '100%' }}>
          <option value="GUARANTOR_LIABILITY_LOAN">Liability loan</option>
          <option value="DEPOSITS">From deposits</option>
        </select>
        {type === 'DEPOSITS' ? (
          <select aria-label="Account" value={accountId} onChange={(e) => setAccountId(e.target.value)} style={{ width: '100%', marginTop: 4 }}>
            <option value="">{accounts.length ? 'First deposit account' : 'No deposit account with a balance'}</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.account_no} — {a.product_name}</option>)}
          </select>
        ) : (
          <select aria-label="Liability loan product" value={productId} onChange={(e) => setProductId(e.target.value)} style={{ width: '100%', marginTop: 4 }}>
            <option value="">Defaulter loan product (Sacco Setup)</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
          </select>
        )}
      </td>
      <td className="num"><input type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Recovery amount" style={{ width: 130, textAlign: 'right' }} /></td>
      <td>—</td>
      <td className="num"><div className="inline" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn sm" disabled={busy}
          onClick={() => run(() => saveRecoveryLine(no, line.id, { recoveryType: type, amount, savingsAccountId: accountId, productId }), 'Updated').then(() => setEditing(false))}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn sm ghost" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
      </div></td>
    </tr>
  );
}

/* ------------------------------------------------------------------ document actions */

export function SubmitButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => submitLoanRecoveryRequest(no), {
        confirm: { title: 'Send for approval?', message: 'The recovery can no longer be edited while pending.', confirmLabel: 'Send for approval' },
        successTitle: (d) => (d.autoApproved ? 'Approved — ready to post' : 'Sent for approval'),
      })}>{busy ? 'Working…' : 'Send for approval'}</button>
  );
}

export function CancelApprovalButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => cancelLoanRecoveryApprovalRequest(no), {
        confirm: { title: 'Recall this recovery?', message: 'It goes back to Open so you can amend and resubmit it.', confirmLabel: 'Recall' },
        successTitle: 'Recalled — back to Open',
      })}>{busy ? 'Working…' : 'Cancel approval request'}</button>
  );
}

export { DelegateButton } from '@/components/ui/delegate-button';

export function ApproveButton({ no, className = 'btn sm' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => approveLoanRecoveryRequest(no), {
        confirm: { title: 'Approve this recovery?', message: 'It becomes ready to post. Nothing moves until it is posted.', confirmLabel: 'Approve' },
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
        <FormModal title="Reject recovery" onClose={() => setOpen(false)} onSubmit={(v) => rejectLoanRecoveryRequest(no, String(v.reason || ''))}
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
      onClick={() => run(() => reopenLoanRecoveryRequest(no), {
        confirm: { title: 'Reopen this recovery?', message: 'It goes back to Open for amendment and must be approved again.', confirmLabel: 'Reopen' },
        successTitle: 'Reopened — back to Open',
      })}>{busy ? 'Working…' : 'Reopen'}</button>
  );
}

export function PostButton({ no, total, className = 'btn sm' }: { no: string; total: number; className?: string }) {
  const { run, busy } = useRunAction();
  const { cur } = useFormat();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => postLoanRecoveryRequest(no), {
        confirm: { title: 'Post this recovery?', message: `${cur(total)} is taken from the listed deposits, liability loans are raised on the guarantors, and the defaulted loan is settled. This cannot be undone from here.`, confirmLabel: 'Post recovery' },
        successTitle: (d) => (d.closed ? 'Loan recovered and closed' : 'Recovery posted'),
        successDetail: (d) => `${d.journalNo} · penalty ${cur(d.penalty)}, interest ${cur(d.interest)}, principal ${cur(d.principal)}${d.liabilityLoans.length ? ` · liability loans: ${d.liabilityLoans.map((l) => `${l.loan_no} (${l.member_no})`).join(', ')}` : ''}`,
      })}>{busy ? 'Posting…' : 'Post recovery'}</button>
  );
}

export function DeleteButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => deleteLoanRecoveryRequest(no), {
        confirm: { title: 'Delete this recovery?', message: 'It and its sources are removed permanently. Only an open recovery can be deleted.', confirmLabel: 'Delete' },
        successTitle: 'Deleted', redirectTo: '/loan-recoveries',
      })}>{busy ? 'Working…' : 'Delete'}</button>
  );
}
