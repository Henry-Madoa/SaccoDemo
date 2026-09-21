'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { FormModal } from '@/components/ui/form-modal';
import { Field, MoneyInput } from '@/components/ui/field';
import { AppliesToPicker } from '@/components/ui/applies-to-picker';
import { MemberSelect } from '@/components/ui/member-select';
import { EmployeeImprestPicker, EmployeePicker } from './employee-pickers';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useFormat } from '@/components/ui/format-provider';
import { today } from '@/lib/format';
import {
  createReceiptRequest, memberReceiptOptions, type ReceiptLineDraft,
} from '@/app/actions/cashMgmt';
import type {
  MemberReceiptAccount, MemberReceiptLoan, Member, ReceiptDetail, ReceiptLineType,
} from '@/lib/types';

interface MemberOptions { accounts: MemberReceiptAccount[]; loans: MemberReceiptLoan[] }
const EMPTY_OPTIONS: MemberOptions = { accounts: [], loans: [] };

/**
 * AL Enum-Ext52204000: the header's Receipt Type is what a line's Account No relates to, so the
 * type is chosen once and every line follows it. There is no per-line type.
 */
const RECEIPT_TYPES: ReceiptLineType[] = ['Member', 'Employee', 'G/L Account', 'Customer', 'Vendor', 'Bank Account'];

type Opt = { code: string; name: string };
type EligibleMember = Pick<Member, 'id' | 'member_no' | 'first_name' | 'last_name'>;

export interface ReceiptFormProps {
  banks: { id: number; code: string; name: string; currency_code: string }[];
  accounts: Opt[];
  customers: { no: string; name: string }[];
  vendors: { no: string; name: string }[];
  currencies: { code: string }[];
  payMethods: { code: string; description: string }[];
  members: EligibleMember[];
  employees: { id: number; employee_no: string; first_name: string; last_name: string }[];
}

const emptyLine = (): ReceiptLineDraft => ({
  lineType: '', accountNo: '', description: '', amount: '', appliesToDocNo: '',
  savingsAccountId: '', loanId: '', memberId: '',
});

const sumLines = (lines: ReceiptLineDraft[]): number =>
  lines.reduce((s, l) => s + Math.round((Number(l.amount) || 0) * 100), 0);

/** The receipt's own fields, shared by the New modal and the card's in-place editor. */
export function ReceiptFields({ p, initial, lines, setLines }: {
  p: ReceiptFormProps; initial?: ReceiptDetail | null;
  lines: ReceiptLineDraft[]; setLines: (l: ReceiptLineDraft[]) => void;
}) {
  const { cur } = useFormat();
  const [receiptType, setReceiptType] = useState<ReceiptLineType>(initial?.receipt_type ?? 'G/L Account');
  const [memberId, setMemberId] = useState(String(initial?.member_id ?? ''));
  const [employeeId, setEmployeeId] = useState(String(initial?.employee_id ?? ''));
  const isEmployee = receiptType === 'Employee';
  const [received, setReceived] = useState(initial?.received_amount ? String(initial.received_amount / 100) : '');
  const [narration, setNarration] = useState(initial?.description ?? '');
  /** Accounts and loans per member — a receipt can collect for several, so one list will not do. */
  const [optionsByMember, setOptions] = useState<Record<string, MemberOptions>>({});

  const isMember = receiptType === 'Member';
  /** The line's own member, falling back to the header's — see lib/receipts.ts resolveLine(). */
  const memberOf = (l: ReceiptLineDraft): string => l.memberId || memberId;
  const optionsFor = (l: ReceiptLineDraft): MemberOptions => optionsByMember[memberOf(l)] ?? EMPTY_OPTIONS;

  // Every member in play — the header's and each line's — has their accounts and loans fetched
  // once and cached, so retyping a line does not re-hit the server.
  const wanted = isMember
    ? [...new Set([memberId, ...lines.map((l) => l.memberId ?? '')].filter(Boolean))]
    : [];
  useEffect(() => {
    let cancelled = false;
    const missing = wanted.filter((id) => !optionsByMember[id]);
    if (!missing.length) return;
    Promise.all(missing.map(async (id) => [id, await memberReceiptOptions(Number(id))] as const))
      .then((results) => {
        if (cancelled) return;
        setOptions((prev) => {
          const next = { ...prev };
          for (const [id, res] of results) if (res.ok) next[id] = res.data;
          return next;
        });
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted.join(',')]);

  const set = (i: number, k: keyof ReceiptLineDraft, v: string) =>
    setLines(lines.map((l, idx) => (idx === i ? { ...l, [k]: v } : l)));

  /** AL Tab-Ext52204015: the line description follows the header unless the user has typed one. */
  const defaultDescription = (): string => (isMember ? 'Member Receipt' : narration.trim());

  /**
   * A member line pays into one of two things, so the picker offers both and the value says
   * which: "acct:<id>" deposits into a savings account, "loan:<id>" repays a loan.
   */
  const pickTarget = (i: number, value: string) => {
    const [kind, rawId] = value.split(':');
    const acc = kind === 'acct' ? optionsFor(lines[i]).accounts.find((a) => String(a.id) === rawId) : undefined;
    setLines(lines.map((l, idx) => (idx === i
      ? {
        ...l,
        savingsAccountId: kind === 'acct' ? rawId : '',
        loanId: kind === 'loan' ? rawId : '',
        accountNo: acc?.account_no ?? '',
        description: l.description || defaultDescription(),
      }
      : l)));
  };

  const targetOf = (l: ReceiptLineDraft): string =>
    (l.loanId ? `loan:${l.loanId}` : l.savingsAccountId ? `acct:${l.savingsAccountId}` : '');

  const accountPicker = (l: ReceiptLineDraft, i: number): ReactNode => {
    if (isEmployee) {
      const e = p.employees.find((x) => String(x.id) === employeeId);
      return <span className="muted-cell">{e ? `${e.employee_no} — ${e.first_name} ${e.last_name}` : 'Pick the employee above'}</span>;
    }
    if (isMember) {
      const { accounts, loans } = optionsFor(l);
      return (
        <select value={targetOf(l)} onChange={(e) => pickTarget(i, e.target.value)}
          aria-label="Pay into" style={{ width: '100%' }} disabled={!memberOf(l)} required>
          <option value="">{memberOf(l) ? '…' : 'Pick the member first'}</option>
          {accounts.length ? (
            <optgroup label="Deposit into">
              {accounts.map((a) => (
                <option key={`a${a.id}`} value={`acct:${a.id}`}>{a.account_no} — {a.product_name}</option>
              ))}
            </optgroup>
          ) : null}
          {loans.length ? (
            <optgroup label="Repay loan">
              {loans.map((x) => (
                <option key={`l${x.id}`} value={`loan:${x.id}`}>{x.loan_no} — {x.product_name}</option>
              ))}
            </optgroup>
          ) : null}
        </select>
      );
    }
    const rows = receiptType === 'Customer' ? p.customers.map((c) => ({ v: c.no, t: `${c.no} — ${c.name}` }))
      : receiptType === 'Vendor' ? p.vendors.map((c) => ({ v: c.no, t: `${c.no} — ${c.name}` }))
        : receiptType === 'Bank Account' ? p.banks.map((c) => ({ v: c.code, t: `${c.code} — ${c.name}` }))
          : p.accounts.map((c) => ({ v: c.code, t: `${c.code} — ${c.name}` }));
    // Searchable: a chart of accounts or a customer list is too long to scroll by eye. The hidden
    // input's name is per-row scratch — the lines travel as state, not form fields.
    return (
      <SearchableSelect name={`_lineAccount${i}`} ariaLabel="Account" items={rows} value={l.accountNo}
        getValue={(r) => r.v} getLabel={(r) => r.t} placeholder={`Search ${receiptType.toLowerCase()}…`}
        emptyText="No matches"
        onChange={(v) => setLines(lines.map((x, idx) => (idx === i
          ? { ...x, accountNo: v, description: x.description || defaultDescription() }
          : x)))} />
    );
  };

  const lineTotal = sumLines(lines);
  const receivedCents = Math.round((Number(received) || 0) * 100);
  const outOfBalance = receivedCents > 0 && receivedCents !== lineTotal;

  return (
    <>
      <div className="grid g3">
        <div className="field">
          <label htmlFor="f_receiptType">Receipt type <span className="req">*</span></label>
          <select id="f_receiptType" name="receiptType" value={receiptType}
            onChange={(e) => {
              // Changing the type invalidates every account already picked, so the lines reset.
              setReceiptType(e.target.value as ReceiptLineType);
              setLines([emptyLine()]);
            }}>
            {RECEIPT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <div className="hint">Every line on this receipt is posted to a {receiptType}.</div>
        </div>
        <Field name="bankAccountId" label="Bank account (money in)" type="select" required defaultValue={String(initial?.bank_account_id ?? '')}
          options={[{ value: '', label: '…' }, ...p.banks.map((b) => ({ value: String(b.id), label: `${b.code} — ${b.name} (${b.currency_code})` }))]} />
        <Field name="postingDate" label="Posting date" type="date" required defaultValue={initial?.posting_date ?? today()} />
      </div>

      {isMember ? (
        <div className="grid g2">
          <MemberSelect id="f_memberId" name="memberId" label="Member (receipt issued to)" members={p.members}
            value={memberId}
            onChange={(id) => {
              setMemberId(id);
              // Lines that were following the header follow the new member too; ones set to
              // somebody else explicitly are left alone.
              setLines(lines.map((l) => (l.memberId ? l : { ...emptyLine(), description: l.description, amount: l.amount })));
            }}
            required />
          <Field name="receivedAmount" label="Amount received" type="currency" required
            defaultValue={received} onChange={(e) => setReceived(e.target.value)}
            hint="What was counted at the counter — it must equal the lines below" />
        </div>
      ) : (
        <input type="hidden" name="memberId" value="" />
      )}
      {isEmployee ? (
        <div className="grid g2">
          <EmployeePicker id="f_employeeId" name="employeeId" label="Employee (received from)" employees={p.employees}
            value={employeeId} onChange={(id) => { setEmployeeId(id); setLines([emptyLine()]); }} required />
          <div className="note">Money in from a member of staff — an imprest refund, a claim recovery or any other due — is credited to their subledger. Apply a line to an imprest to settle it.</div>
        </div>
      ) : (
        <input type="hidden" name="employeeId" value="" />
      )}

      <div className="grid g3">
        <Field name="currencyCode" label="Currency" type="select" defaultValue={initial?.currency_code ?? ''} options={[{ value: '', label: '(bank currency)' }, ...p.currencies.map((c) => ({ value: c.code, label: c.code }))]} />
        <Field name="payModeCode" label="Payment mode" type="select" defaultValue={initial?.pay_mode_code ?? ''} options={[{ value: '', label: '(none)' }, ...p.payMethods.map((m) => ({ value: m.code, label: `${m.code} — ${m.description}` }))]} />
        <Field name="externalDocumentNo" label="Cheque / M-Pesa ref." defaultValue={initial?.external_document_no ?? ''} />
      </div>
      <div className="grid g2">
        <Field name="manualReceiptNo" label="Manual receipt no." defaultValue={initial?.manual_receipt_no ?? ''} placeholder="Optional" />
        <Field name="description" label="Received from / narration" required
          defaultValue={narration} onChange={(e) => setNarration(e.target.value)} />
      </div>
      {isMember ? null : (
        <div className="grid g2">
          <Field name="receivedAmount" label="Amount received" type="currency"
            defaultValue={received} onChange={(e) => setReceived(e.target.value)}
            hint="Optional control total — if set, the lines must add up to it" />
        </div>
      )}

      <div className="hint" style={{ marginTop: 8 }}>Lines</div>
      <table>
        <thead>
          <tr>
            {isMember ? <th style={{ width: '20%' }}>Member No.</th> : null}
            <th style={{ width: '22%' }}>{isMember ? 'Pay into' : receiptType}</th>
            <th>Description <span className="req">*</span></th>
            {isMember
              ? <th style={{ width: 150 }}>Owing</th>
              : <th style={{ width: '20%' }}>Applies to Doc. No.</th>}
            <th className="num" style={{ width: 130 }}>Amount</th>
            <th style={{ width: 32 }} />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => {
            const opts = optionsFor(l);
            const acc = opts.accounts.find((a) => String(a.id) === l.savingsAccountId);
            const loan = opts.loans.find((x) => String(x.id) === l.loanId);
            return (
              <tr key={i}>
                {isMember ? (
                  <td>
                    {/* Empty means the header's member — the placeholder says so. */}
                    <SearchableSelect name={`_lineMember${i}`} ariaLabel="Member" items={p.members} value={l.memberId ?? ''}
                      getValue={(m) => String(m.id)} getLabel={(m) => `${m.member_no} — ${m.first_name} ${m.last_name}`}
                      placeholder="Same as header" emptyText="No matching members"
                      onChange={(v) => setLines(lines.map((x, idx) => (idx === i
                        // A different member means a different set of accounts, so the target clears.
                        ? { ...x, memberId: v, savingsAccountId: '', loanId: '', accountNo: '' }
                        : x)))} />
                  </td>
                ) : null}
                <td>{accountPicker(l, i)}</td>
                <td>
                  <input type="text" value={l.description} onChange={(e) => set(i, 'description', e.target.value)}
                    aria-label="Description" required style={{ width: '100%' }}
                    placeholder={defaultDescription() || 'What this line is for'} />
                </td>
                {isMember ? (
                  <td className="tiny muted-cell">
                    {loan ? (
                      <>
                        <div>Owing {cur(loan.loan_balance)}</div>
                        <div>Int. {cur(loan.interest_balance)} · Pen. {cur(loan.penalty_balance)}</div>
                      </>
                    ) : acc ? `Balance ${cur(acc.balance)}` : '—'}
                  </td>
                ) : isEmployee ? (
                  <td>
                    <EmployeeImprestPicker employeeId={employeeId} mode="settle" value={l.appliesToDocNo ?? ''}
                      onChange={(v) => set(i, 'appliesToDocNo', v)} onPickAmount={(amt) => set(i, 'amount', amt)} />
                  </td>
                ) : (
                  <td>
                    <AppliesToPicker
                      partyType={receiptType === 'Customer' ? 'Customer' : receiptType === 'Vendor' ? 'Vendor' : null}
                      partyNo={l.accountNo} value={l.appliesToDocNo ?? ''}
                      onChange={(v) => set(i, 'appliesToDocNo', v)}
                      onPickAmount={(amt) => set(i, 'amount', amt)}
                    />
                  </td>
                )}
                <td className="num">
                  <MoneyInput value={l.amount} onChange={(v) => set(i, 'amount', v)}
                    ariaLabel="Amount" required min={0} style={{ width: '100%', textAlign: 'right' }} />
                </td>
                <td><button type="button" className="btn sm ghost" onClick={() => setLines(lines.filter((_, idx) => idx !== i))} aria-label="Remove">×</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="inline" style={{ marginTop: 8, justifyContent: 'space-between' }}>
        <button type="button" className="btn ghost sm" onClick={() => setLines([...lines, emptyLine()])}>Add line</button>
        <span className={outOfBalance ? 'tiny danger-text' : 'tiny muted-cell'}>
          Lines total {cur(lineTotal)}
          {receivedCents > 0 ? ` · received ${cur(receivedCents)}` : ''}
          {outOfBalance ? ` · out by ${cur(Math.abs(receivedCents - lineTotal))}` : ''}
        </span>
      </div>
      {isMember ? (
        <div className="note">
          Each line may name its own member, so one receipt can take money for several — leave it
          as <b>Same as header</b> for the usual case. The receipt itself stays issued to the member
          on the header, who is who any notification reaches.
        </div>
      ) : null}
      {isMember ? (
        <div className="note">
          A line against a loan repays it — penalties first, then interest, then principal — and the
          loan repayment charge on Cash Management Setup comes off before the rest reaches the
          loan. A line against an account is a deposit into it.
        </div>
      ) : null}
    </>
  );
}

export function NewReceiptButton(p: ReceiptFormProps) {
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<ReceiptLineDraft[]>([emptyLine()]);
  return (
    <>
      <button type="button" className="btn" onClick={() => { setLines([emptyLine()]); setOpen(true); }}>New receipt</button>
      {open ? (
        <FormModal title="New receipt" wide onClose={() => setOpen(false)} onSubmit={(v) => createReceiptRequest(v, lines)}
          submitLabel="Create" successTitle="Receipt created" successDetail={(d) => `${d.no} created — submit it for approval`} redirectTo={(d) => `/cash-management/receipts/${d.no}`}>
          <ReceiptFields p={p} lines={lines} setLines={setLines} />
        </FormModal>
      ) : null}
    </>
  );
}

/** The saved lines as editable drafts — used by the card when Edit is pressed. */
export const receiptLinesOf = (receipt: ReceiptDetail): ReceiptLineDraft[] => (receipt.lines.length
  ? receipt.lines.map((l) => ({
    lineType: l.line_type,
    accountNo: l.account_no ?? '',
    description: l.description ?? '',
    amount: String(l.amount / 100),
    appliesToDocNo: l.applies_to_doc_no ?? '',
    savingsAccountId: l.savings_account_id ? String(l.savings_account_id) : '',
    loanId: l.loan_id ? String(l.loan_id) : '',
    // Only shown as an override when it differs from the header's member.
    memberId: l.member_id && l.member_id !== receipt.member_id ? String(l.member_id) : '',
  }))
  : [emptyLine()]);

