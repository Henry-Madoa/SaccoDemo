/* Receipt — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, IsoDate, IsoDateTime, ReceiptLineType, ReceiptStatus, SavingsCategory } from '../types.ts';

/* --------------------------------------------------------------------- Receipt */

export interface ReceiptHeader {
  id: number;
  no: string;
  receipt_type: ReceiptLineType;
  posting_date: IsoDate;
  bank_account_id: number;
  bank_account_name: string | null;
  pay_mode_code: string | null;
  external_document_no: string | null;
  manual_receipt_no: string | null;
  description: string | null;
  currency_code: string;
  currency_factor: number;
  global_dimension_1_id: number | null;
  global_dimension_2_id: number | null;
  amount: Cents;
  approval_limit: Cents;
  status: ReceiptStatus;
  posted: boolean;
  decision_reason: string | null;
  journal_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  posted_at: IsoDateTime | null;
  posted_by: string | null;
  /** Receipt Type = Member only. */
  member_id: number | null;
  member_no: string | null;
  member_name: string | null;
  employee_id: number | null;
  /** AL "Received Amount" — what the teller counted, checked against the sum of the lines. */
  received_amount: Cents;
}

export interface ReceiptHeaderView extends ReceiptHeader {
  employee_no: string | null;
  employee_name: string | null;
  bank_account_code: string;
  line_count: number;
  journal_no: string | null;
}

export interface ReceiptLine {
  id: number;
  receipt_header_id: number;
  line_no: number;
  line_type: ReceiptLineType;
  account_no: string | null;
  account_name: string | null;
  description: string | null;
  amount: Cents;
  applies_to_doc_no: string | null;
  global_dimension_1_id: number | null;
  global_dimension_2_id: number | null;
  /* Receipt Type = Member only — see lib/receipts.ts. */
  member_id: number | null;
  savings_account_id: number | null;
  loan_id: number | null;
  product_category: SavingsCategory | null;
  /** The loan balances as quoted when the line was captured — printed on the receipt. */
  penalty_balance: Cents;
  accrued_interest: Cents;
  interest_balance: Cents;
  principal_balance: Cents;
  loan_balance: Cents;
  charge_id: number | null;
  charge_amount: Cents;
}

/** One of a member's own accounts, as offered on a Member receipt line. */
export interface MemberReceiptAccount {
  id: number;
  account_no: string;
  product_name: string;
  category: SavingsCategory;
  balance: Cents;
  /** True when the account is on a LOAN ACCOUNT product, so the line needs a Loan No. */
  is_loan_account: boolean;
}

/** A loan the member can repay through a receipt, with the balances the teller quotes. */
export interface MemberReceiptLoan {
  id: number;
  loan_no: string;
  product_name: string;
  savings_account_id: number | null;
  penalty_balance: Cents;
  accrued_interest: Cents;
  interest_balance: Cents;
  principal_balance: Cents;
  loan_balance: Cents;
}

export interface ReceiptDetail extends ReceiptHeaderView {
  lines: ReceiptLine[];
}

export interface PostedReceipt {
  id: number;
  no: string;
  receipt_no: string;
  receipt_type: ReceiptLineType;
  bank_account_id: number;
  bank_account_name: string | null;
  pay_mode_code: string | null;
  external_document_no: string | null;
  manual_receipt_no: string | null;
  description: string | null;
  currency_code: string;
  currency_factor: number;
  posting_date: IsoDate;
  amount: Cents;
  journal_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  /* Receipt Type = Member only. */
  member_id: number | null;
  member_no: string | null;
  member_name: string | null;
  employee_id: number | null;
}

export interface PostedReceiptLine {
  id: number;
  posted_receipt_id: number;
  line_no: number;
  line_type: ReceiptLineType;
  account_no: string | null;
  account_name: string | null;
  description: string | null;
  amount: Cents;
  applies_to_doc_no: string | null;
  /* Receipt Type = Member only — the snapshot the printed receipt shows. */
  member_id: number | null;
  savings_account_id: number | null;
  loan_id: number | null;
  product_category: SavingsCategory | null;
  penalty_balance: Cents;
  accrued_interest: Cents;
  interest_balance: Cents;
  principal_balance: Cents;
  loan_balance: Cents;
  charge_amount: Cents;
}
