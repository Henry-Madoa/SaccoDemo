/* member edits — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, ChargeTransactionType, DocumentStatus, Flag, IsoDate, IsoDateTime, MemberCategoryType, MemberStatus, SavingsAccountStatus, SavingsCategory } from '../types.ts';

/* ----------------------------------------------------------------- member edits */

/** A staged set of changes to an existing member, carrying a full snapshot of every
 *  editable field (not just the ones actually changed) plus its own approval workflow —
 *  mirrors MemberApplication, except member_id is always set from creation. */
export interface MemberEditRequest {
  no: string;
  member_id: number;
  member_type: 'INDIVIDUAL' | 'CORPORATE' | 'GROUP';
  member_category_id: number | null;
  title: string | null;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  identification_no: string | null;
  kra_pin: string | null;
  date_of_birth: IsoDate | null;
  gender: string | null;
  marital_status: string | null;
  phone: string | null;
  email: string | null;
  postal_address: string | null;
  physical_address: string | null;
  county_id: number | null;
  sub_county_id: number | null;
  employer: string | null;
  employment_status: string | null;
  staff_no: string | null;
  kyc_verified: Flag;
  join_date: IsoDate | null;
  photo: string | null;
  front_id_image: string | null;
  back_id_image: string | null;
  signature_image: string | null;
  fingerprint1_image: string | null;
  fingerprint2_image: string | null;
  notes: string | null;
  group_name: string | null;
  registration_no: string | null;
  registration_date: IsoDate | null;
  contact_person_name: string | null;
  contact_person_phone: string | null;
  contact_person_email: string | null;
  member_count: number | null;
  global_dimension_1_id: number | null;
  global_dimension_2_id: number | null;
  /** The approval workflow state. Captioned "Status" in the UI. */
  status: DocumentStatus;
  decision_reason: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
}

export interface MemberEditRequestWithDimensions extends MemberEditRequest {
  county_name: string | null;
  sub_county_name: string | null;
  member_category_name: string | null;
  /** Drives the Basic-information-vs-Group/Corporate-information tab choice on the card. */
  member_category_type: MemberCategoryType | null;
  /** The target member's own number/name — this always exists, unlike an application's. */
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  global_dimension_1_code: string | null;
  global_dimension_1_name: string | null;
  global_dimension_2_code: string | null;
  global_dimension_2_name: string | null;
}

/** One field that differs between an edit request's stored value and the member's
 *  live value — powers the "What's changing" summary on the request's view page. */
export interface MemberEditFieldDiff {
  field: string;
  label: string;
  from: string | number | null;
  to: string | number | null;
}

export interface AccountOpeningRequest {
  no: string;
  member_id: number;
  savings_product_id: number;
  notes: string | null;
  business_name: string | null;
  business_location: string | null;
  business_paybill_till_no: string | null;
  business_phone_no: string | null;
  junior_name: string | null;
  junior_birth_cert_no: string | null;
  junior_date_of_birth: IsoDate | null;
  junior_photo: string | null;
  status: DocumentStatus;
  decision_reason: string | null;
  account_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
}

export interface AccountOpeningRequestWithDimensions extends AccountOpeningRequest {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  savings_product_code: string;
  savings_product_name: string;
  savings_product_category: SavingsCategory;
  savings_product_is_business_account: Flag;
}

/** A maker-checker request to deactivate an existing non-default savings account — the same
 *  Open -> Pending Approval -> Approved -> Processed shape as AccountOpeningRequest. Processing
 *  sets the target account's status to INACTIVE (lib/savings.ts then refuses to post against it). */
export interface AccountDeactivationRequest {
  no: string;
  account_id: number;
  reason: string | null;
  status: DocumentStatus;
  decision_reason: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
}

export interface AccountDeactivationRequestWithDimensions extends AccountDeactivationRequest {
  account_no: string;
  account_status: SavingsAccountStatus;
  account_balance: Cents;
  member_id: number;
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  savings_product_code: string;
  savings_product_name: string;
}

/** A maker-checker request to reactivate an INACTIVE savings account — the mirror image of
 *  AccountDeactivationRequest. Processing sets the target account's status back to ACTIVE. */
export interface AccountActivationRequest {
  no: string;
  account_id: number;
  reason: string | null;
  status: DocumentStatus;
  decision_reason: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
  /** The Charge Code (a transaction_charge configured for ACCOUNT_ACTIVATION) applied to this
   *  request, and which of the member's accounts it's debited from — both null when
   *  activation is free (no charge selected). */
  transaction_charge_id: number | null;
  debit_account_id: number | null;
  /** Set when the optional reactivation fee posts — mirrors member_charging.journal_id, and
   *  is what lets Find Entries trace the fee back to this request. */
  journal_id: number | null;
}

export interface AccountActivationRequestWithDimensions extends AccountActivationRequest {
  account_no: string;
  account_status: SavingsAccountStatus;
  account_balance: Cents;
  member_id: number;
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  savings_product_code: string;
  savings_product_name: string;
  transaction_charge_code: string | null;
  transaction_charge_description: string | null;
  debit_account_no: string | null;
  debit_account_balance: Cents | null;
  debit_account_hold_amount: Cents | null;
  debit_account_min_balance: Cents | null;
  /** Computed live off the charge configuration (not stored) — see
   *  lib/accountActivation.ts's withChargeAmount(). Null when no charge is selected. */
  charge_amount: Cents | null;
}

/** The debit-account picklist row for a charged Account Activation request — every account a
 *  member holds, any status, with just what's needed to preview an available balance and post
 *  a charge against it. */
export interface SavingsAccountForDebit {
  id: number;
  account_no: string;
  status: SavingsAccountStatus;
  balance: Cents;
  hold_amount: Cents;
  product_name: string;
  min_balance: Cents;
  gl_control_id: number;
}

/** AL's "Pay From Account Type" (Tab52204084) — CASH is paid at the till (no savings account
 *  touched, payment_reference is the receipt/reference for it); MEMBER_ACCOUNT is deducted from
 *  one of the member's own accounts (debit_account_id). See lib/memberActivation.ts. */
export type PayFromAccountType = 'CASH' | 'MEMBER_ACCOUNT';

export interface MemberActivationRequest {
  no: string;
  member_id: number;
  reason: string | null;
  pay_from_account_type: PayFromAccountType;
  payment_reference: string | null;
  transaction_charge_id: number | null;
  debit_account_id: number | null;
  status: DocumentStatus;
  decision_reason: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
  journal_id: number | null;
}

export interface MemberActivationRequestWithDimensions extends MemberActivationRequest {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  member_status: MemberStatus;
  transaction_charge_code: string | null;
  transaction_charge_description: string | null;
  debit_account_no: string | null;
  debit_account_balance: Cents | null;
  debit_account_hold_amount: Cents | null;
  debit_account_min_balance: Cents | null;
  /** Computed live off the charge configuration (not stored) — see
   *  lib/memberActivation.ts's withChargeAmount(). Null when no charge is selected. */
  charge_amount: Cents | null;
}

export interface MemberReadmissionRequest {
  no: string;
  member_id: number;
  reason: string | null;
  pay_from_account_type: PayFromAccountType;
  payment_reference: string | null;
  transaction_charge_id: number | null;
  debit_account_id: number | null;
  status: DocumentStatus;
  decision_reason: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
  journal_id: number | null;
}

export interface MemberReadmissionRequestWithDimensions extends MemberReadmissionRequest {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  member_status: MemberStatus;
  transaction_charge_code: string | null;
  transaction_charge_description: string | null;
  debit_account_no: string | null;
  debit_account_balance: Cents | null;
  debit_account_hold_amount: Cents | null;
  debit_account_min_balance: Cents | null;
  /** Computed live off the charge configuration (not stored) — see
   *  lib/memberReadmission.ts's withChargeAmount(). Null when no charge is selected. */
  charge_amount: Cents | null;
}

/** See lib/standingOrders.ts's file header for what AL's fuller STO Types enum collapses into. */
export type StandingOrderClass = 'INTERNAL' | 'EXTERNAL' | 'LOAN';
export type StandingOrderAmountType = 'FIXED' | 'SWEEP' | 'AMOUNT_BASED';
/** Meaningful only for amount_type = FIXED — see the standing_order model's own doc comment. */
export type StandingOrderRunType = 'SPECIFIC_DAY' | 'END_MONTH' | 'DAILY';

export interface StandingOrder {
  no: string;
  member_id: number;
  account_id: number;
  standing_order_class: StandingOrderClass;
  amount_type: StandingOrderAmountType;
  amount: Cents;
  amount_limit: Cents;
  destination_member_id: number | null;
  destination_account_id: number | null;
  /** EXTERNAL only — the SACCO's own Bank/Cashbook account the payout is made through. */
  destination_bank_account_id: number | null;
  destination_loan_id: number | null;
  posting_description: string | null;
  run_type: StandingOrderRunType;
  run_from_day: number | null;
  start_date: IsoDate;
  till_further_notice: boolean;
  period_months: number | null;
  end_date: IsoDate | null;
  transaction_charge_id: number | null;
  /** Excludes this order from runStandingOrders()'s own daily sweep — it only ever recovers
   *  through Checkoff & Salary Processing's Calculate step, matched by standing_order_class. */
  salary_based: boolean;
  status: DocumentStatus;
  decision_reason: string | null;
  running: boolean;
  terminated: boolean;
  freezed: boolean;
  freeze_end_date: IsoDate | null;
  last_run_date: IsoDate | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface StandingOrderWithDimensions extends StandingOrder {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  account_no: string;
  account_balance: Cents;
  account_hold_amount: Cents;
  account_min_balance: Cents;
  destination_member_no: string | null;
  destination_first_name: string | null;
  destination_last_name: string | null;
  destination_account_no: string | null;
  destination_bank_account_code: string | null;
  destination_bank_account_name: string | null;
  destination_loan_no: string | null;
  transaction_charge_code: string | null;
  transaction_charge_description: string | null;
}

/** One standing_order's outcome from a single lib/standingOrders.ts run — 'NONE' covers every
 *  reason nothing happened (not due yet, frozen, no available balance, below the Amount Based
 *  threshold, the member is Dormant, ...), carried in `note` rather than its own action code, the
 *  same shallow shape lib/entranceFeeRecovery.ts's own result type uses. */
export type StandingOrderRunAction = 'NONE' | 'POSTED' | 'TERMINATED';

export interface StandingOrderRunResult {
  no: string;
  action: StandingOrderRunAction;
  posted: Cents;
  charged: Cents;
  note: string | null;
}

export interface StandingOrderRunSummary {
  results: StandingOrderRunResult[];
  posted: number;
  terminated: number;
  totalPosted: Cents;
}

/** An ad-hoc charge posted straight against a member's own withdrawable deposit account —
 *  see lib/memberCharging.ts. No approval workflow: whoever creates it also posts it, so
 *  `status` only ever moves Open -> Posted. `amount_charged` is recalculated from
 *  transaction_charge_id/no_of_pages right up to the moment of posting, never trusted as a
 *  stale snapshot when it matters financially. */
export interface MemberCharging {
  no: string;
  description: string;
  member_id: number;
  source_account_id: number;
  transaction_charge_id: number;
  no_of_pages: number | null;
  amount_charged: Cents;
  status: 'Open' | 'Posted';
  journal_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  posted_at: IsoDateTime | null;
  posted_by: string | null;
}

export interface MemberChargingWithDimensions extends MemberCharging {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  source_account_no: string;
  source_account_balance: Cents;
  source_account_hold_amount: Cents;
  source_account_min_balance: Cents;
  source_account_gl_control_id: number;
  transaction_charge_code: string;
  transaction_charge_description: string;
  /** Derived from the selected Charge Code, not stored — see Table 52204206's "Posting
   *  Transaction Type". */
  posting_transaction_type: ChargeTransactionType;
  journal_no: string | null;
  /** Computed live off the source account's current balance — see
   *  lib/memberCharging.ts's withSourceBalance(). */
  source_balance: Cents;
}
