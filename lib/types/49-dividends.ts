/* Dividends — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, Flag, IsoDate, IsoDateTime } from '../types.ts';

/* ------------------------------------------------------------------------ Dividends */

export type DividendBook = 'BOSA' | 'FOSA';
export type DividendPostingType = 'Provisioning' | 'Payout';
export type DividendComputationType = 'Automatic' | 'Manual Upload';
/**
 * How a savings product earns its dividend. The AL calls this the Proration Type, and it belongs
 * to the product, not the document — one declaration can carry both models at once.
 *
 *   'Pro Rated'        AL's BOSA model, for Non-Withdrawable Deposits and Share Capital: the
 *                      opening stake earns the full year, each later month earns on its own
 *                      increase weighted by the months remaining.
 *   'Minimum Balance'  AL's FOSA model, the bank passbook rule, for withdrawable accounts:
 *                      each month earns on the lowest balance the account held that month.
 *   'Straight Line'    A flat rate on the closing balance, with no monthly working.
 */
export type DividendRateType = 'Pro Rated' | 'Minimum Balance' | 'Straight Line';
export type DividendPostTo = 'Savings' | 'Same Account' | 'Accrue';
export type DividendStatus = 'Open' | 'Pending Approval' | 'Approved';
/** AL enum 52204027 "Dividend Recovery Types". */
export type DividendRecoveryEntryType =
  | 'CHARGES' | 'INTEREST_PAID' | 'PRINCIPAL_PAID' | 'INTEREST_ARREARS' | 'PRINCIPAL_ARREARS'
  | 'BOOST' | 'PREFERENTIAL_BOOST'
  /* Not in the AL enum: this system's loans carry a penalty balance of their own, and a
     recovery has to say which part of the debt it cleared. */
  | 'PENALTY';

/** AL Table 52204068 "Dividend Header". */
export interface Dividend {
  id: number;
  no: string;
  document_type: DividendBook;
  description: string;
  posting_description: string | null;
  dividend_year: number;
  start_date: IsoDate;
  end_date: IsoDate;
  posting_date: IsoDate;
  posting_type: DividendPostingType;
  computation_type: DividendComputationType;
  transaction_charge_id: number | null;
  expense_account_id: number | null;
  payable_account_id: number | null;
  recover_loans: Flag;
  boost_to_minimum: Flag;
  maximum_boost_amount: Cents;
  preferential_boost: Flag;
  global_dimension_1_id: number | null;
  global_dimension_2_id: number | null;
  status: DividendStatus;
  decision_reason: string | null;
  calculated_at: IsoDateTime | null;
  posted: Flag;
  posted_at: IsoDateTime | null;
  posted_by: string | null;
  journal_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface DividendListRow extends Dividend {
  line_count: number;
  total_earned: Cents;
  total_recoveries: Cents;
  total_net: Cents;
  journal_no: string | null;
}

/** AL Table 52204070 "Dividend Calculation Params". */
export interface DividendParam {
  id: number;
  dividend_id: number;
  product_id: number;
  posting_description: string;
  rate: number;
  rate_type: DividendRateType;
  post_to: DividendPostTo;
  is_share_capital: Flag;
  minimum_balance: Cents;
  qualified_minimum_balance: Cents;
  maximum_boost_amount: Cents;
}

export interface DividendParamView extends DividendParam {
  product_code: string;
  product_name: string;
  calculated_amount: Cents;
  account_balances: Cents;
}

/** AL Table 52204069 "Dividend Lines". */
export interface DividendLine {
  id: number;
  dividend_id: number;
  member_id: number;
  member_no: string;
  member_name: string;
  product_id: number;
  savings_account_id: number;
  account_no: string;
  destination_account_id: number | null;
  posting_description: string | null;
  account_balance: Cents;
  amount_earned: Cents;
  total_recoveries: Cents;
  net_amount: Cents;
  preferential_boost: Flag;
  preferential_boost_pct: number;
  deceased: Flag;
  blocked_account: Flag;
  phone_no: string | null;
  posted: Flag;
}

export interface DividendLineView extends DividendLine {
  product_code: string;
  product_name: string;
  destination_account_no: string | null;
}

/** AL Table 52204073 "Dividend Det. Entries" — the monthly working behind a line. */
export interface DividendDetEntry {
  id: number;
  dividend_id: number;
  dividend_line_id: number;
  member_id: number;
  savings_account_id: number;
  month_no: number;
  year: number;
  month_code: string;
  description: string | null;
  posting_type: DividendRateType;
  rate: number;
  ratio: number;
  min_balance: Cents;
  previous_month_balance: Cents;
  current_month_balance: Cents;
  net_change: Cents;
  minimum_running_balance: Cents;
  amount: Cents;
}

/** AL Table 52204067 "Dividend Recoveries". */
export interface DividendRecovery {
  id: number;
  dividend_id: number;
  dividend_line_id: number;
  member_id: number;
  entry_type: DividendRecoveryEntryType;
  recovery_code: string | null;
  description: string;
  loan_id: number | null;
  target_account_id: number | null;
  charge_id: number | null;
  amount: Cents;
  priority: number;
  posted: Flag;
}

export interface DividendRecoveryView extends DividendRecovery {
  loan_no: string | null;
  target_account_no: string | null;
}

/** AL Table 52204072 "Dividend Withdrawn Members". */
export interface DividendWithdrawnMember {
  id: number;
  dividend_id: number;
  member_id: number;
  member_no: string;
  member_name: string;
  exit_no: string | null;
  maturity_date: IsoDate | null;
}

export interface DividendDetail extends DividendListRow {
  params: DividendParamView[];
  withdrawn: DividendWithdrawnMember[];
}
