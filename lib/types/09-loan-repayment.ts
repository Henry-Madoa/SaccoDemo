/* loan repayment (AL Tab52204116/117) — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, IsoDate, IsoDateTime } from '../types.ts';

/* ------------------------------------------------------ loan repayment (AL Tab52204116/117) */

/** One member paying one or more of their loans from one deposit account. Open until posted. */
export interface LoanRepayment {
  no: string;
  member_id: number;
  savings_account_id: number;
  posting_date: IsoDate;
  /** The source account's available balance when the document was captured / last refreshed. */
  available_balance: Cents;
  description: string | null;
  posted: boolean;
  posted_at: IsoDateTime | null;
  posted_by: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface LoanRepaymentLine {
  id: number;
  repayment_no: string;
  loan_id: number;
  penalty_balance: Cents;
  interest_balance: Cents;
  principal_balance: Cents;
  loan_balance: Cents;
  payment_amount: Cents;
  charge_id: number | null;
  charge_amount: Cents;
  journal_id: number | null;
  charge_journal_id: number | null;
}

export interface LoanRepaymentLineView extends LoanRepaymentLine {
  loan_no: string;
  product_name: string;
  loan_status: string;
  journal_no: string | null;
  charge_journal_no: string | null;
  charge_code: string | null;
}

export interface LoanRepaymentView extends LoanRepayment {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  member_email: string | null;
  account_no: string;
  account_product_name: string;
  account_balance: Cents;
  account_hold_amount: Cents;
  account_min_balance: Cents;
  /** Live: balance - hold_amount - min_balance, clamped >= 0. */
  account_available: Cents;
  /** Σ lines.payment_amount */
  payment_amount: Cents;
  /** Σ lines.charge_amount */
  charge_amount: Cents;
  line_count: number;
}
