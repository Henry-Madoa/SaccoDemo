/* loan recovery (AL Tab52204057 / 105 / 086) — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, DocumentStatus, IsoDate, IsoDateTime } from '../types.ts';

/* ------------------------------------------------- loan recovery (AL Tab52204057 / 105 / 086) */

/** AL Tab52204086 "Recovery Type" — from the guarantor's deposits, or as a loan raised on them. */
export type GuarantorRecoveryType = 'DEPOSITS' | 'GUARANTOR_LIABILITY_LOAN';

export interface LoanRecovery {
  no: string;
  member_id: number;
  loan_id: number;
  posting_date: IsoDate;
  /** Principal + penalty + interest fallen due by the posting date. */
  loan_balance: Cents;
  /** Interest for the part-month since the last due date — AL's GetProratedInterest. */
  accrued_interest: Cents;
  total_recoverable: Cents;
  member_deposits: Cents;
  reason: string | null;
  status: string;
  decision_reason: string | null;
  processed: boolean;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
  journal_id: number | null;
  recovered_amount: Cents;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface LoanRecoveryView extends LoanRecovery {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  loan_no: string;
  product_code: string;
  product_name: string;
  loan_status: string;
  journal_no: string | null;
  /** Σ accounts.recovery_amount — AL "Self Recovery Amount". */
  self_recovery_amount: Cents;
  /** Σ lines DEPOSITS — AL "Guarantor Deposit Recovery". */
  guarantor_deposit_recovery: Cents;
  /** Σ lines GUARANTOR_LIABILITY_LOAN — AL "Guarantor Liability Recovery". */
  guarantor_liability_recovery: Cents;
}

export interface LoanRecoveryAccount {
  id: number;
  recovery_no: string;
  savings_account_id: number;
  current_balance: Cents;
  recovery_amount: Cents;
}

export interface LoanRecoveryAccountView extends LoanRecoveryAccount {
  account_no: string;
  product_name: string;
  live_balance: Cents;
}

export interface LoanRecoveryLine {
  id: number;
  recovery_no: string;
  member_id: number;
  member_deposits: Cents;
  outstanding_guarantee: Cents;
  recovery_type: GuarantorRecoveryType;
  recovery_amount: Cents;
  product_id: number | null;
  savings_account_id: number | null;
  created_loan_id: number | null;
}

export interface LoanRecoveryLineView extends LoanRecoveryLine {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  product_code: string | null;
  product_name: string | null;
  account_no: string | null;
  created_loan_no: string | null;
}

/** AL Tab52204093 "Amount Type" — PARTIAL keeps the source above its product minimum balance;
 *  FULL may drain the source to zero. */
export type InterAccountTransferAmountType = 'PARTIAL' | 'FULL';

/** AL "Inter Account Transfer" (Tab52204093) — a maker-checker cash move between two member
 *  deposit accounts. Only `savings_product.allow_transfer` products can be the source. */
export interface InterAccountTransfer {
  no: string;
  source_member_id: number;
  source_account_id: number;
  destination_member_id: number;
  destination_account_id: number;
  amount_type: InterAccountTransferAmountType;
  amount: Cents;
  transaction_charge_id: number | null;
  charge_amount: Cents;
  narration: string | null;
  posting_date: IsoDate;
  status: DocumentStatus;
  decision_reason: string | null;
  posted: boolean;
  journal_id: number | null;
  global_dimension_1_id: number | null;
  global_dimension_2_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  posted_at: IsoDateTime | null;
  posted_by: string | null;
}

export interface InterAccountTransferView extends InterAccountTransfer {
  source_member_no: string;
  source_first_name: string;
  source_last_name: string;
  destination_member_no: string;
  destination_first_name: string;
  destination_last_name: string;
  source_account_no: string;
  source_product_name: string;
  source_balance: Cents;
  source_hold_amount: Cents;
  source_min_balance: Cents;
  destination_account_no: string;
  destination_product_name: string;
  destination_balance: Cents;
  transaction_charge_code: string | null;
  journal_no: string | null;
  /** For PARTIAL: balance - hold - min_balance; for FULL: balance - hold. Clamped >= 0. */
  source_available: Cents;
}
