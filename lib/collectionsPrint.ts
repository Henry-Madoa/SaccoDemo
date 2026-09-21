/*
 * Printouts for the loan collections documents:
 *   Loan Repayment    — a receipt-style statement of what each loan received (no AL report; the
 *                       AL confirms by SMS only)
 *   Loan Moratorium   — the rescheduled repayment schedule (AL's "Print Schedule" action, which
 *                       runs Rep52204005 "Loan Repayment Schedule" on the loan)
 *   Loan Recovery     — AL Rep52204030 "Loan Recovery": the sources drawn on and the settlement
 *   Loan Write-off    — the balances taken off the book and where the loss was charged
 */
import { formatDate } from './format.ts';
import { amountInWords } from './numberToWords.ts';
import { printBrand, documentMoney, documentSignatories, currencyLabel, type PrintDocument, type PrintRow } from './documentPrint.ts';
import { getLoanRepayment, listLoanRepaymentLines } from './loanRepayments.ts';
import { getLoanMoratorium, previewMoratoriumSchedule, moratoriumTypeLabel } from './loanMoratoriums.ts';
import { getLoanRecovery, listLoanRecoveryAccounts, listLoanRecoveryLines, recoveryTypeLabel } from './loanRecoveries.ts';
import { getLoanWriteOff } from './loanWriteOffs.ts';
import { all } from './db.ts';
import type { LoanScheduleRow } from './types.ts';

export async function buildLoanRepaymentPrint(no: string): Promise<PrintDocument | null> {
  const r = await getLoanRepayment(no);
  if (!r) return null;
  const brand = await printBrand();
  if (!brand) return null;
  const money = documentMoney(brand, null);
  const lines = await listLoanRepaymentLines(no);
  const total = Number(r.payment_amount) + Number(r.charge_amount);
  return {
    brand,
    title: 'Loan Repayment',
    subtitle: r.description,
    watermark: r.posted ? null : 'NOT POSTED',
    status: { label: r.posted ? 'Posted' : 'Open', tone: r.posted ? 'ok' : 'warn' },
    parties: [{
      heading: 'Member',
      name: `${r.member_first_name} ${r.member_last_name}`,
      lines: [`Member No. ${r.member_no}`, r.member_email || ''].filter(Boolean),
    }, {
      heading: 'Paid from',
      name: r.account_no,
      lines: [r.account_product_name, `Available at capture ${money(Number(r.available_balance))}`],
    }],
    meta: [
      { label: 'Document No.', value: r.no },
      { label: 'Posting Date', value: formatDate(r.posting_date) },
      { label: 'Loans paid', value: String(r.line_count) },
      { label: 'Total debited', value: money(total), strong: true },
    ],
    columns: [
      { key: 'loan', label: 'Loan', width: '18%' },
      { key: 'product', label: 'Product' },
      { key: 'balance', label: 'Balance before', align: 'right', width: '16%' },
      { key: 'payment', label: 'Payment', align: 'right', width: '14%' },
      { key: 'charge', label: 'Charge', align: 'right', width: '12%' },
      { key: 'journal', label: 'Journal', width: '14%' },
    ],
    rows: lines.map((l) => ({ cells: {
      loan: l.loan_no, product: l.product_name, balance: money(Number(l.loan_balance)), payment: money(Number(l.payment_amount)),
      charge: money(Number(l.charge_amount)), journal: l.journal_no ?? '',
    } })),
    totals: [
      { label: 'Repayments', value: money(Number(r.payment_amount)) },
      { label: 'Charges', value: money(Number(r.charge_amount)) },
      { label: 'Total debited', value: money(total), grand: true },
    ],
    amount_words: amountInWords(total, currencyLabel(null)),
    signatures: await documentSignatories('LOAN', r.no, r.created_by, { raisedAt: r.created_at, clearedBy: r.posted_by ?? r.created_by }),
    footnote: 'Each loan on this document received its payment through the same repayment waterfall as a counter repayment: penalties first, then each instalment’s interest and principal, oldest first.',
  };
}

const scheduleRows = (rows: { installment_no: number; due_date: string; opening_balance: number; principal_due: number; interest_due: number; principal_paid?: number; interest_paid?: number; status?: string }[], money: (c: number) => string, muted = false): PrintRow[] =>
  rows.map((s) => ({
    muted,
    cells: {
      no: String(s.installment_no), due: formatDate(s.due_date), opening: money(Number(s.opening_balance)),
      principal: money(Number(s.principal_due)), interest: money(Number(s.interest_due)),
      total: money(Number(s.principal_due) + Number(s.interest_due)),
      paid: s.principal_paid != null ? money(Number(s.principal_paid) + Number(s.interest_paid ?? 0)) : '',
      status: s.status ?? 'PLANNED',
    },
  }));

export async function buildLoanMoratoriumPrint(no: string): Promise<PrintDocument | null> {
  const d = await getLoanMoratorium(no);
  if (!d) return null;
  const brand = await printBrand();
  if (!brand) return null;
  const money = documentMoney(brand, null);
  const isRestructure = d.type === 'RESTRUCTURE';
  const columns = [
    { key: 'no', label: '#', width: '6%' },
    { key: 'due', label: 'Due date', width: '16%' },
    { key: 'opening', label: 'Opening balance', align: 'right' as const },
    { key: 'principal', label: 'Principal', align: 'right' as const },
    { key: 'interest', label: 'Interest', align: 'right' as const },
    { key: 'total', label: 'Instalment', align: 'right' as const },
    { key: 'paid', label: 'Paid', align: 'right' as const, width: '12%' },
    { key: 'status', label: 'Status', width: '10%' },
  ];
  let rows: PrintRow[];
  let sub: string;
  if (d.posted) {
    const live = await all<LoanScheduleRow>('SELECT * FROM loan_schedule WHERE loan_id = ? ORDER BY installment_no', d.loan_id);
    rows = scheduleRows(live, money);
    sub = `Schedule in force since ${formatDate(d.posted_at)}`;
  } else {
    const { kept, planned } = await previewMoratoriumSchedule(no);
    rows = [...scheduleRows(kept, money, true), ...scheduleRows(planned, money)];
    sub = 'Proposed schedule — instalments already in force are shown greyed';
  }
  return {
    brand,
    title: isRestructure ? 'Loan Restructure' : 'Loan Moratorium',
    subtitle: `${moratoriumTypeLabel(d.type)} — ${d.loan_no} (${d.product_name})`,
    watermark: d.posted ? null : d.status.toUpperCase(),
    status: { label: d.posted ? 'Posted' : d.status, tone: d.posted ? 'ok' : d.status === 'Approved' ? 'ok' : 'warn' },
    parties: [{
      heading: 'Member',
      name: `${d.member_first_name} ${d.member_last_name}`,
      lines: [`Member No. ${d.member_no}`, `Loan ${d.loan_no}`, d.product_name],
    }],
    meta: [
      { label: 'Document No.', value: d.no },
      { label: 'Type', value: moratoriumTypeLabel(d.type) },
      { label: 'Principal outstanding', value: money(Number(d.current_principal_balance)) },
      { label: 'Instalment before', value: money(Number(d.monthly_installment)) },
      ...(isRestructure
        ? [
          { label: 'Restructure date', value: formatDate(d.restructure_date) },
          { label: 'New term', value: `${d.installments} months` },
          { label: 'First instalment', value: formatDate(d.repayment_start_date) },
        ]
        : [
          { label: 'Moratorium', value: `${formatDate(d.moratorium_start_date)} – ${formatDate(d.moratorium_end_date)} (${d.moratorium_period} months)` },
          { label: 'Instalments after', value: `${d.remaining_installments} months` },
        ]),
      { label: 'Last instalment', value: formatDate(d.repayment_end_date) },
      { label: 'New instalment', value: money(Number(d.new_monthly_installment)), strong: true },
    ],
    columns,
    rows,
    totals: [],
    notes: [{ heading: 'Schedule', body: sub }, ...(d.reason ? [{ heading: 'Reason', body: d.reason }] : [])],
    approvals: await documentSignatories('LOAN_MORATORIUM', d.no, d.created_by, { raisedAt: d.created_at, clearedBy: d.posted_by ?? d.created_by }),
    footnote: 'No money moves on a moratorium or restructure — only when the outstanding principal and its interest fall due.',
  };
}

export async function buildLoanRecoveryPrint(no: string): Promise<PrintDocument | null> {
  const r = await getLoanRecovery(no);
  if (!r) return null;
  const brand = await printBrand();
  if (!brand) return null;
  const money = documentMoney(brand, null);
  const [accounts, lines] = await Promise.all([listLoanRecoveryAccounts(no), listLoanRecoveryLines(no)]);
  const recovered = Number(r.self_recovery_amount) + Number(r.guarantor_deposit_recovery) + Number(r.guarantor_liability_recovery);
  const rows: PrintRow[] = [
    ...accounts.map((a) => ({ cells: { source: `${r.member_first_name} ${r.member_last_name} (${r.member_no})`, detail: `${a.account_no} — ${a.product_name}`, type: 'Own deposits', amount: money(Number(a.recovery_amount)) } })),
    ...lines.map((l) => ({ cells: {
      source: `${l.member_first_name} ${l.member_last_name} (${l.member_no})`,
      detail: l.recovery_type === 'DEPOSITS' ? (l.account_no ?? '') : `${l.product_name ?? ''}${l.created_loan_no ? ` — ${l.created_loan_no}` : ''}`,
      type: `Guarantor — ${recoveryTypeLabel(l.recovery_type)}`, amount: money(Number(l.recovery_amount)),
    } })),
  ];
  return {
    brand,
    title: 'Loan Recovery',
    subtitle: `${r.loan_no} — ${r.product_name}`,
    watermark: r.processed ? null : r.status.toUpperCase(),
    status: { label: r.processed ? 'Posted' : r.status, tone: r.processed ? 'ok' : r.status === 'Approved' ? 'ok' : 'warn' },
    parties: [{
      heading: 'Defaulting member',
      name: `${r.member_first_name} ${r.member_last_name}`,
      lines: [`Member No. ${r.member_no}`, `Loan ${r.loan_no}`, `Deposits ${money(Number(r.member_deposits))}`],
    }],
    meta: [
      { label: 'Document No.', value: r.no },
      { label: 'Posting Date', value: formatDate(r.posting_date) },
      { label: 'Loan balance due', value: money(Number(r.loan_balance)) },
      { label: 'Accrued interest', value: money(Number(r.accrued_interest)) },
      { label: 'Total recoverable', value: money(Number(r.total_recoverable)), strong: true },
      ...(r.journal_no ? [{ label: 'Journal', value: r.journal_no }] : []),
    ],
    columns: [
      { key: 'source', label: 'Recovered from', width: '30%' },
      { key: 'detail', label: 'Account / Product' },
      { key: 'type', label: 'How', width: '22%' },
      { key: 'amount', label: 'Amount', align: 'right', width: '16%' },
    ],
    rows,
    totals: [
      { label: 'From own deposits', value: money(Number(r.self_recovery_amount)) },
      { label: 'From guarantor deposits', value: money(Number(r.guarantor_deposit_recovery)) },
      { label: 'Guarantor liability loans', value: money(Number(r.guarantor_liability_recovery)) },
      { label: 'Total recovered', value: money(recovered), grand: true },
      ...(recovered < Number(r.total_recoverable) ? [{ label: 'Still outstanding', value: money(Number(r.total_recoverable) - recovered), negative: true }] : []),
    ],
    amount_words: amountInWords(recovered, currencyLabel(null)),
    notes: r.reason ? [{ heading: 'Reason', body: r.reason }] : [],
    approvals: await documentSignatories('LOAN_RECOVERY', r.no, r.created_by, { raisedAt: r.created_at, clearedBy: r.processed_by ?? r.created_by }),
    footnote: 'A guarantor liability loan is a loan in the guarantor’s own name for their share of the default; the defaulted loan is credited in full for it.',
  };
}

export async function buildLoanWriteOffPrint(no: string): Promise<PrintDocument | null> {
  const w = await getLoanWriteOff(no);
  if (!w) return null;
  const brand = await printBrand();
  if (!brand) return null;
  const money = documentMoney(brand, null);
  const total = Number(w.principal) + Number(w.interest) + Number(w.penalty);
  const rows: PrintRow[] = [
    { cells: { item: 'Principal outstanding', treatment: 'Charged to the loan-loss allowance / bad debts written off', amount: money(Number(w.principal)) } },
    { cells: { item: 'Interest outstanding', treatment: 'Cleared — recognised only when collected', amount: money(Number(w.interest)) } },
    { cells: { item: 'Penalties outstanding', treatment: 'Cleared — recognised only when collected', amount: money(Number(w.penalty)) } },
  ];
  return {
    brand,
    title: 'Loan Write-off',
    subtitle: `${w.loan_no} — ${w.product_name}`,
    watermark: w.posted ? null : w.status.toUpperCase(),
    status: { label: w.posted ? 'Posted' : w.status, tone: w.posted ? 'ok' : w.status === 'Approved' ? 'ok' : 'warn' },
    parties: [{
      heading: 'Member',
      name: `${w.member_first_name} ${w.member_last_name}`,
      lines: [`Member No. ${w.member_no}`, `Loan ${w.loan_no}`, `${w.classification} · ${w.days_in_arrears} days in arrears`],
    }],
    meta: [
      { label: 'Document No.', value: w.no },
      { label: 'Posting Date', value: formatDate(w.posting_date) },
      { label: 'Total written off', value: money(total), strong: true },
      ...(w.posted ? [{ label: 'Recovered since', value: money(Number(w.recovered_after_write_off)) }] : []),
      ...(w.journal_no ? [{ label: 'Journal', value: w.journal_no }] : []),
    ],
    columns: [
      { key: 'item', label: 'Balance', width: '28%' },
      { key: 'treatment', label: 'Treatment' },
      { key: 'amount', label: 'Amount', align: 'right', width: '18%' },
    ],
    rows,
    totals: [{ label: 'Total written off', value: money(total), grand: true }],
    amount_words: amountInWords(total, currencyLabel(null)),
    notes: w.reason ? [{ heading: 'Reason', body: w.reason }] : [],
    approvals: await documentSignatories('LOAN_WRITE_OFF', w.no, w.created_by, { raisedAt: w.created_at, clearedBy: w.posted_by ?? w.created_by }),
    footnote: 'A written-off loan stays on record; anything the member pays afterwards is booked as bad-debt recovery income.',
  };
}
