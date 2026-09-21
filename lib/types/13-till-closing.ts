/* till closing (teller end-of-day) — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, IsoDate, IsoDateTime, LoanWriteOff } from '../types.ts';

/* ------------------------------------------------- till closing (teller end-of-day) */

export interface TillClosing {
  no: string;
  closing_date: IsoDate;
  till_bank_account_id: number;
  teller_username: string;
  treasury_bank_account_id: number | null;
  /** Till balance at the start of the day (system), the day's movements and the resulting system balance. */
  opening_balance: Cents;
  cash_in: Cents;
  cash_out: Cents;
  system_balance: Cents;
  /** The physical count (sum of the denomination lines). */
  counted_amount: Cents;
  /** counted − system: negative = shortage, positive = overage. */
  variance: Cents;
  variance_reason: string | null;
  return_to_treasury: boolean;
  returned_amount: Cents;
  status: string;
  decision_reason: string | null;
  posted: boolean;
  posted_at: IsoDateTime | null;
  posted_by: string | null;
  variance_journal_id: number | null;
  handover_journal_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface TillClosingView extends TillClosing {
  till_code: string;
  till_name: string;
  till_balance_now: Cents;
  treasury_code: string | null;
  treasury_name: string | null;
  variance_journal_no: string | null;
  handover_journal_no: string | null;
}

export interface LoanWriteOffView extends LoanWriteOff {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  loan_no: string;
  product_code: string;
  product_name: string;
  loan_status: string;
  classification: string;
  days_in_arrears: number;
  journal_no: string | null;
  recovered_after_write_off: Cents;
}

/** One month's allowance movement (lib/loanProvisioning.ts). */
export interface LoanProvisionRun {
  id: number;
  period: string;
  as_of: IsoDate;
  required: Cents;
  previous: Cents;
  movement: Cents;
  breakdown: string | null;
  journal_id: number | null;
  run_at: IsoDateTime;
  run_by: string | null;
}
