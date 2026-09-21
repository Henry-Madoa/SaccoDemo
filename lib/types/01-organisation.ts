/* organisation — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, IsoDate, IsoDateTime } from '../types.ts';

/* ------------------------------------------------------------ organisation */

export interface Organisation {
  id: 1;
  name: string;
  short_name: string | null;
  motto: string | null;
  registration_no: string | null;
  sasra_licence_no: string | null;
  kra_pin: string | null;
  society_type: string | null;
  physical_address: string | null;
  postal_address: string | null;
  city: string | null;
  county: string | null;
  country: string | null;
  phone_primary: string | null;
  phone_secondary: string | null;
  email: string | null;
  website: string | null;
  paybill_no: string | null;
  bank_name: string | null;
  bank_branch: string | null;
  /** The name the account is held in — printed above the number on an invoice. */
  bank_account_name: string | null;
  bank_account_no: string | null;
  /** General Ledger Setup: receipts at or above this need approval; below it the creator may
   *  post their own. See lib/receipts.ts postReceipt(). */
  receipt_approval_limit: Cents;
  /** AL General Ledger Setup "Petty Cash Limit" — above it, raise an imprest instead. */
  petty_cash_limit: Cents;
  /** AL "Max No Outstanding Imprests" an employee may hold unsurrendered. */
  max_outstanding_imprests: number;
  /** The employee subledger control account every imprest, refund and claim posts through. */
  imprest_control_account_id: number | null;
  /** Date formula from issue to the surrender due date. */
  imprest_surrender_period: string;
  /** AL General Ledger Setup "Loan Repayment Charge" — the Transaction Charge on every Loan Repayment line. */
  loan_repayment_charge_id: number | null;
  /** AL General Ledger Setup "Defaulter Loan Product" — what a Guarantor Liability Loan is raised on. */
  defaulter_loan_product_id: number | null;
  /** AL General Ledger Setup "Credit Department Email" — copied on every defaulter notice sent. */
  credit_department_email: string | null;
  /** Company Information "Signature" — the CEO's signature image, printed on every demand notice. */
  ceo_signature: string | null;
  ceo_name: string | null;
  /** Provisioning (DR expense / CR allowance) and write-off accounts — lib/loanProvisioning.ts, lib/loanWriteOffs.ts. */
  loan_impairment_expense_account_id: number | null;
  loan_loss_allowance_account_id: number | null;
  loan_write_off_account_id: number | null;
  bad_debt_recovery_account_id: number | null;
  /** Teller end-of-day: a till shortage is debited here, an overage credited here — lib/tillClosings.ts. */
  till_shortage_account_id: number | null;
  till_overage_account_id: number | null;
  /** The bank account holding the M-Pesa paybill float — lib/mpesa debits its G/L on every receipt. */
  mpesa_bank_account_id: number | null;
  logo: string | null;
  currency_code: string;
  currency_symbol: string;
  locale: string;
  timezone: string;
  date_format: string;
  fy_start_month: number;
  fy_start_day: number;
  statement_footer: string | null;
  global_dimension_1_caption: string;
  global_dimension_2_caption: string;
  /** Multiplies a member's own deposits to determine how much of OTHER members' loans they
   *  qualify to guarantee — see lib/guarantors.ts's guarantorCapacity(). Defaults to 1. */
  guarantor_multiplier: number;
  /** Separate multiplier for how much of a member's OWN loan their own deposits can secure —
   *  see lib/guarantors.ts's selfGuaranteeCapacity(). Defaults to 1. */
  self_guarantor_multiplier: number;
  /** AL's "Withdrawal Period" — days after a Member Exit is opened before its maturity date,
   *  see lib/memberExits.ts's createMemberExit(). Defaults to 30. */
  member_exit_notice_days: number;
  /** AL's "Update Member Status" report (Rep 52204078) "Dormancy Period", narrowed here to the
   *  member's own Non-Withdrawable Deposit account: no money in it for this many days flips
   *  Active -> Dormant. See lib/memberStatusUpdate.ts. Defaults to 90. */
  dormancy_days: number;
  /** The Transaction Charge auto-applied when a Member Exit is marked Instant Withdrawal. */
  instant_withdrawal_charge_id: number | null;
  /** AL General Ledger Setup "Inter Acc Transfer Charges" — the Transaction Charge auto-applied to
   *  every inter-account transfer, deducted from the source account. See lib/interAccountTransfer.ts. */
  inter_account_transfer_charge_id: number | null;
  /** BC's General Ledger Setup "Allow Posting From"/"Allow Posting To" — see
   *  lib/postingDates.ts. Null = unrestricted. */
  allow_posting_from: IsoDate | null;
  allow_posting_to: IsoDate | null;
  /** AL General Ledger Setup "Validate Cash Denomination" — when true a cash document's
   *  denomination breakdown must total exactly its amount. See lib/denominations.ts. */
  validate_cash_denomination: boolean;
  updated_at: IsoDateTime | null;
  updated_by: string | null;
}

/** The branding and money-formatting subset every page needs. */
export type OrgBrand = Pick<
  Organisation,
  'name' | 'short_name' | 'motto' | 'logo' | 'currency_code' | 'currency_symbol'
  | 'locale' | 'timezone' | 'website' | 'phone_primary' | 'email' | 'sasra_licence_no'
>;

export type ThemeTokens = Record<string, string>;

export interface Theme {
  preset: string;
  tokens: ThemeTokens;
  updated_at?: IsoDateTime | null;
  updated_by?: string | null;
}

export interface ThemePreset {
  key: string;
  label: string;
  tokens: ThemeTokens;
}

export type TokenType = 'color' | 'text' | 'select';

export interface TokenDefinition {
  key: string;
  label: string;
  type: TokenType;
  help?: string;
  options?: string[];
}

export interface TokenGroup {
  group: string;
  items: TokenDefinition[];
}
