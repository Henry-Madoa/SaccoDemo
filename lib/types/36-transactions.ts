/* transactions — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, Channel, IsoDate, IsoDateTime, PayMode } from '../types.ts';

/* ------------------------------------------------------------ transactions */

export type TxnType =
  | 'DEPOSIT' | 'WITHDRAWAL' | 'DISBURSEMENT' | 'REPAYMENT' | 'FEE' | 'INTEREST' | 'REVERSAL' | 'PENALTY' | 'WRITE_OFF' | 'RECOVERY';

export interface Txn {
  id: number;
  txn_ref: string;
  value_date: IsoDate;
  created_at: IsoDateTime;
  module: 'SAVINGS' | 'LOAN' | 'CASH';
  txn_type: TxnType;
  member_id: number | null;
  savings_account_id: number | null;
  loan_id: number | null;
  amount: Cents;
  running_balance: Cents | null;
  channel: Channel;
  description: string | null;
  journal_id: number | null;
  created_by: string | null;
  status: 'POSTED' | 'REVERSED';
  reversal_of: number | null;
  /** The specific Bank/Cashbook account a loan disbursement/repayment moved through — only set
   *  for a manual external payout/receipt; null when funded from/to a member's own savings
   *  account (no bank account touched). */
  bank_account_id: number | null;
  pay_mode: PayMode | null;
  /** Pay Mode = CHEQUE only. */
  cheque_no: string | null;
  /** Pay Mode = CHEQUE only. */
  cheque_date: IsoDate | null;
  /** Pay Mode = MPESA | BANK | EFT only. */
  reference_no: string | null;
}

export interface TxnWithMember extends Txn {
  member_no: string | null;
  first_name: string | null;
  last_name: string | null;
}

/** A txn carrying its posted journal's Document No. (`journal.reference` — the source
 *  document's own number: Member Charging's/Account Activation's `no`, a loan's `loan_no`, ...)
 *  — what a Statement of Account / Loan account activity list shows and searches by, distinct
 *  from `txn_ref`, which is this txn's own internally-generated reference. */
export interface TxnWithDocument extends Txn {
  document_no: string | null;
  global_dimension_1_code: string | null;
  global_dimension_2_code: string | null;
  bank_account_code: string | null;
  bank_account_name: string | null;
}

/** A txn row shown as a Vendor (savings) or Customer (loan) Ledger Entry — Business Central
 *  terminology for what this app already tracks as `txn`: a savings account is the "vendor"
 *  side (a liability the SACCO owes the member), a loan is the "customer" side (a receivable
 *  owed to the SACCO). Same underlying data, reused for both list screens. */
export interface SubledgerEntryRow extends TxnWithMember {
  document_no: string;
  document_href: string;
  journal_no: string | null;
}
