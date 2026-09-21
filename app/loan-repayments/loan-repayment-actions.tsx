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
  requestLoanRepayment, saveLoanRepayment, deleteLoanRepaymentRequest, addRepaymentLine, saveRepaymentLine, removeRepaymentLine,
  postLoanRepaymentRequest, sourceAccountsForRepayment, loansForRepayment, previewRepaymentCharge,
} from '@/app/actions/loanRepayments';
import type { LoanRepaymentLineView, LoanRepaymentView, Member } from '@/lib/types';

type EligibleMember = Pick<Member, 'id' | 'member_no' | 'first_name' | 'last_name'>;
type SourceAccount = { id: number; account_no: string; product_name: string; balance: number; hold_amount: number; min_balance: number; available: number };
type PayableLoan = { id: number; loan_no: string; product_name: string; penalty_balance: number; interest_balance: number; principal_balance: number; loan_balance: number };

/* ------------------------------------------------------------------ header */

function HeaderFields({ members, initial }: { members: EligibleMember[]; initial?: LoanRepaymentView | null }) {
  const { cur } = useFormat();
  const [memberId, setMemberId] = useState(String(initial?.member_id ?? ''));
  const [accounts, setAccounts] = useState<SourceAccount[]>(initial ? [{
    id: initial.savings_account_id, account_no: initial.account_no, product_name: initial.account_product_name,
    balance: initial.account_balance, hold_amount: initial.account_hold_amount, min_balance: initial.account_min_balance, available: initial.account_available,
  }] : []);
  const [savingsAccountId, setSavingsAccountId] = useState(String(initial?.savings_account_id ?? ''));

  useEffect(() => {
    let cancelled = false;
    if (!memberId) { setAccounts([]); return; }
    sourceAccountsForRepayment(Number(memberId)).then((res) => { if (!cancelled && res.ok) setAccounts(res.data); });
    return () => { cancelled = true; };
  }, [memberId]);
  const acct = accounts.find((a) => String(a.id) === savingsAccountId);

  return (
    <>
      <div className="grid g2">
        <MemberSelect id="f_memberId" name="memberId" members={members} value={memberId}
          onChange={(id) => { setMemberId(id); setSavingsAccountId(''); }} required />
        <Field name="postingDate" label="Posting date" type="date" required defaultValue={initial?.posting_date ?? today()} />
      </div>
      <SearchableSelect id="f_savingsAccountId" name="savingsAccountId" label="Pay from account" required
        items={accounts} getValue={(a) => String(a.id)} getLabel={(a) => `${a.account_no} — ${a.product_name}`}
        value={savingsAccountId} onChange={setSavingsAccountId} disabled={!memberId}
        placeholder={!memberId ? 'Pick a member first' : accounts.length ? 'Search account…' : 'No withdrawable account for this member'}
        emptyText="No matching accounts"
        hint={acct ? `Balance ${cur(acct.balance)} · held ${cur(acct.hold_amount)} · available ${cur(acct.available)}` : undefined} />
      <Field name="description" label="Description" defaultValue={initial?.description ?? ''} hint="Optional — shown on every repayment this document posts" />
      {initial ? <div className="note">Changing the member removes the loan lines already on this document.</div> : null}
    </>
  );
}

export function NewLoanRepaymentButton({ members }: { members: EligibleMember[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>New loan repayment</button>
      {open ? (
        <FormModal title="New loan repayment" wide onClose={() => setOpen(false)} onSubmit={requestLoanRepayment}
          submitLabel="Create" successTitle="Loan repayment created" successDetail={(d) => `${d.no} — now add the loans to pay`} redirectTo={(d) => `/loan-repayments/view/${d.no}`}>
          <HeaderFields members={members} />
        </FormModal>
      ) : null}
    </>
  );
}

export function EditHeaderForm({ repayment, members }: { repayment: LoanRepaymentView; members: EligibleMember[] }) {
  const { close } = useEditableCard();
  return (
    <FormModal inline title={`Edit ${repayment.no}`} wide onClose={close} onSubmit={(v) => saveLoanRepayment(repayment.no, v)}
      submitLabel="Save changes" successTitle="Loan repayment updated">
      <HeaderFields members={members} initial={repayment} />
    </FormModal>
  );
}

/* ------------------------------------------------------------------ lines */

/** The inline "add a loan" row at the foot of the lines table. */
export function AddLineRow({ no, memberId, available, existingLoanIds }: { no: string; memberId: number; available: number; existingLoanIds: number[] }) {
  const { run, busy } = useRunAction();
  const { cur } = useFormat();
  const [loans, setLoans] = useState<PayableLoan[]>([]);
  const [loanId, setLoanId] = useState('');
  const [amount, setAmount] = useState('');
  const [charge, setCharge] = useState<{ chargeAmount: number; chargeCode: string | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    loansForRepayment(memberId).then((res) => { if (!cancelled && res.ok) setLoans(res.data.filter((l) => !existingLoanIds.includes(l.id))); });
    return () => { cancelled = true; };
  }, [memberId, existingLoanIds]);
  useEffect(() => {
    const n = Number(amount);
    if (!(n > 0)) { setCharge(null); return; }
    let cancelled = false;
    previewRepaymentCharge(n).then((res) => { if (!cancelled && res.ok) setCharge(res.data); });
    return () => { cancelled = true; };
  }, [amount]);
  const loan = loans.find((l) => String(l.id) === loanId);
  const n = Number(amount);
  const ok = !!loan && n > 0 && n * 100 <= loan.loan_balance && n * 100 + (charge?.chargeAmount ?? 0) <= available;
  return (
    <tr>
      <td colSpan={2}>
        <SearchableSelect id="f_loanId" name="loanId" ariaLabel="Loan" items={loans} getValue={(l) => String(l.id)}
          getLabel={(l) => `${l.loan_no} — ${l.product_name} (owes ${cur(l.loan_balance)})`} value={loanId} onChange={(v) => { setLoanId(v); setAmount(''); }}
          placeholder={loans.length ? 'Add a loan…' : 'No further loans to pay'} emptyText="No matching loans" />
      </td>
      <td className="num">{loan ? <Money cents={loan.loan_balance} /> : '—'}</td>
      <td className="num">
        <input type="number" step="0.01" min="0" max={loan ? (loan.loan_balance / 100).toFixed(2) : undefined} value={amount}
          onChange={(e) => setAmount(e.target.value)} aria-label="Payment amount" placeholder="0.00" style={{ width: 130, textAlign: 'right' }} disabled={!loan} />
      </td>
      <td className="num">{charge ? <Money cents={charge.chargeAmount} /> : '—'}</td>
      <td className="num">
        <button type="button" className="btn sm" disabled={busy || !ok}
          onClick={() => run(() => addRepaymentLine(no, { loanId, paymentAmount: amount }), 'Loan added').then(() => { setLoanId(''); setAmount(''); })}>
          {busy ? 'Adding…' : 'Add'}
        </button>
      </td>
    </tr>
  );
}

export function LineRow({ no, line, canEdit, available }: { no: string; line: LoanRepaymentLineView; canEdit: boolean; available: number }) {
  const { run, busy } = useRunAction();
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState((Number(line.payment_amount) / 100).toFixed(2));
  const [charge, setCharge] = useState<number>(Number(line.charge_amount));
  useEffect(() => {
    if (!editing) return;
    const n = Number(amount);
    if (!(n > 0)) return;
    let cancelled = false;
    previewRepaymentCharge(n).then((res) => { if (!cancelled && res.ok) setCharge(res.data.chargeAmount); });
    return () => { cancelled = true; };
  }, [amount, editing]);
  const n = Number(amount);
  const otherLines = available; // the server re-checks the whole document; this is only a hint
  const ok = n > 0 && n * 100 <= Number(line.loan_balance) && n * 100 + charge <= otherLines + Number(line.payment_amount) + Number(line.charge_amount);
  if (!editing) {
    return (
      <tr>
        <td className="mono">{line.loan_no}</td>
        <td>{line.product_name}<div className="tiny muted-cell">Penalty <Money cents={line.penalty_balance} /> · Interest <Money cents={line.interest_balance} /> · Principal <Money cents={line.principal_balance} /></div></td>
        <td className="num"><Money cents={line.loan_balance} /></td>
        <td className="num"><b><Money cents={line.payment_amount} /></b></td>
        <td className="num"><Money cents={line.charge_amount} />{line.charge_code ? <div className="tiny muted-cell">{line.charge_code}</div> : null}</td>
        <td className="num">
          {canEdit ? (
            <div className="inline" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn sm ghost" onClick={() => setEditing(true)}>Edit</button>
              <button type="button" className="btn sm ghost" disabled={busy}
                onClick={() => run(() => removeRepaymentLine(no, line.id), { confirm: { title: 'Remove this loan from the document?', message: line.loan_no, confirmLabel: 'Remove' }, successTitle: 'Removed' })}>Remove</button>
            </div>
          ) : line.journal_no ? <span className="mono tiny">{line.journal_no}</span> : null}
        </td>
      </tr>
    );
  }
  return (
    <tr>
      <td className="mono">{line.loan_no}</td>
      <td>{line.product_name}</td>
      <td className="num"><Money cents={line.loan_balance} /></td>
      <td className="num">
        <input type="number" step="0.01" min="0" max={(Number(line.loan_balance) / 100).toFixed(2)} value={amount} onChange={(e) => setAmount(e.target.value)}
          aria-label="Payment amount" style={{ width: 130, textAlign: 'right' }} />
      </td>
      <td className="num"><Money cents={charge} /></td>
      <td className="num"><div className="inline" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn sm" disabled={busy || !ok}
          onClick={() => run(() => saveRepaymentLine(no, line.id, { paymentAmount: amount }), 'Line updated').then(() => setEditing(false))}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn sm ghost" disabled={busy} onClick={() => { setAmount((Number(line.payment_amount) / 100).toFixed(2)); setEditing(false); }}>Cancel</button>
      </div></td>
    </tr>
  );
}

/* ------------------------------------------------------------------ document actions */

export function PostButton({ no, total, className = 'btn sm' }: { no: string; total: number; className?: string }) {
  const { run, busy } = useRunAction();
  const { cur } = useFormat();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => postLoanRepaymentRequest(no), {
        confirm: { title: 'Post this loan repayment?', message: `${cur(total)} (payments plus charges) is debited from the member's account and applied to each loan. This cannot be undone from here.`, confirmLabel: 'Post' },
        successTitle: 'Loan repayment posted',
        successDetail: (d) => `${d.lines} loan${d.lines === 1 ? '' : 's'} paid ${cur(d.paid)}, charges ${cur(d.charged)} · account balance now ${cur(d.balance)}`,
      })}>
      {busy ? 'Posting…' : 'Post'}
    </button>
  );
}

export function DeleteButton({ no, className = 'btn sm ghost' }: { no: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => deleteLoanRepaymentRequest(no), {
        confirm: { title: 'Delete this loan repayment?', message: 'It and its lines are removed permanently.', confirmLabel: 'Delete' },
        successTitle: 'Deleted', redirectTo: '/loan-repayments',
      })}>
      {busy ? 'Working…' : 'Delete'}
    </button>
  );
}
