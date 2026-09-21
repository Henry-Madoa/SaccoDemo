/* collateral module — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, DocumentStatus, Flag, IsoDate, IsoDateTime } from '../types.ts';

/* ------------------------------------------------------------ collateral module */

export type CollateralCategory = 'VEHICLE' | 'REAL_ESTATE';

/** Setup: the acceptable collateral types, each with its own loan-to-value multiplier
 *  (a percentage, e.g. 70 = 70%) applied to a pledged asset's market value. */
export interface CollateralType {
  id: number;
  code: string;
  description: string;
  category: CollateralCategory;
  value_multiplier: number;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface CollateralTypeWithUsage extends CollateralType {
  applications: number;
}

/** The maker-checker request to pledge one asset — same Open -> Pending Approval ->
 *  Approved -> Processed shape as AccountOpeningRequest. Processing writes the accepted
 *  asset into collateral_register under the same `no` (see lib/collateralApplications.ts). */
export interface CollateralApplication {
  no: string;
  member_id: number;
  category: CollateralCategory;
  collateral_type_id: number | null;
  collateral_description: string | null;
  multiplier: number;
  collateral_value: Cents;
  guarantee: Cents;
  serial_reg_no: string | null;
  multi_linking: Flag;
  county_id: number | null;
  last_valuation_date: IsoDate | null;
  joint_ownership: Flag;
  owner_name: string | null;
  owner_id_no: string | null;
  owner_phone_no: string | null;
  insurance_expiry_date: IsoDate | null;
  car_track_due_date: IsoDate | null;
  cheque_no: string | null;
  status: DocumentStatus;
  decision_reason: string | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface CollateralApplicationWithDetails extends CollateralApplication {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  collateral_type_code: string | null;
  county_name: string | null;
}

export interface CollateralApplicationAttachment {
  id: number;
  application_no: string;
  public_id: string;
  url: string;
  filename: string;
  resource_type: string;
  format: string | null;
  bytes: number;
  category: string | null;
  uploaded_at: IsoDateTime;
  uploaded_by: string;
}

export type CollateralStatus = 'AVAILABLE' | 'LINKED_TO_LOAN' | 'COLLECTED';

/** The register of accepted collateral — shares its primary key with CollateralApplication.
 *  `status`, `linked_loan_balance` and `collateral_balance` are computed at query time (see
 *  lib/collateralRegister.ts), never stored, so an invalid combination can't be persisted. */
export interface CollateralRegisterRow {
  no: string;
  member_id: number;
  category: CollateralCategory;
  collateral_type_id: number | null;
  collateral_description: string | null;
  collateral_value: Cents;
  guarantee: Cents;
  serial_reg_no: string | null;
  posting_date: IsoDate | null;
  county_id: number | null;
  owner_name: string | null;
  owner_id_no: string | null;
  owner_phone_no: string | null;
  insurance_expiry_date: IsoDate | null;
  car_track_due_date: IsoDate | null;
  collected_at: IsoDate | null;
  created_at: IsoDateTime | null;
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  collateral_type_code: string | null;
  county_name: string | null;
  /** Sum of MIN(security guarantee, loan balance) over every live loan this item secures. */
  linked_loan_balance: Cents;
  /** guarantee - linked_loan_balance — the unused cover still available to lend against. */
  collateral_balance: Cents;
  status: CollateralStatus;
}

/** A maker-checker request to hand a pledged asset back — same Open -> Pending Approval ->
 *  Approved -> Processed shape. Processing stamps collateral_register.collected_at (see
 *  lib/collateralReleases.ts's postCollateralRelease()). */
export interface CollateralRelease {
  no: string;
  collateral_no: string;
  member_id: number;
  collection_date: IsoDate | null;
  collected_by: string | null;
  collected_by_id_no: string | null;
  nationality: 'LOCAL' | 'DIASPORA';
  domicile_country: string | null;
  comments: string | null;
  remarks: string | null;
  status: DocumentStatus;
  decision_reason: string | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface CollateralReleaseWithDetails extends CollateralRelease {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  collateral_description: string | null;
  collateral_serial_reg_no: string | null;
  /** Live figure at read time — how much loan balance this item still secures, the same
   *  computation collateral_register's status derivation uses. Must be 0 before this release
   *  can post (BR-10), re-checked at both submit and post time, not merely displayed. */
  linked_loan_balance: Cents;
}

/** The join between a loan and the collateral register item(s) securing it — "Loan Securities"
 *  narrowed to Security Type = Collateral (loan_guarantor already covers guarantor security). */
export interface LoanCollateral {
  id: number;
  loan_id: number;
  collateral_no: string;
  guarantee: Cents;
  status: 'ACTIVE' | 'SUBSTITUTED';
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface LoanCollateralRow extends LoanCollateral {
  collateral_description: string | null;
  serial_reg_no: string | null;
  collateral_value: Cents;
}

/** One collateral register item a loan officer could still pledge against a loan — narrowed
 *  to the same member, not yet collected, with cover left over. */
export interface AvailableCollateralRow {
  no: string;
  collateral_description: string | null;
  serial_reg_no: string | null;
  guarantee: Cents;
  collateral_balance: Cents;
}

/** A maker-checker request to release and/or substitute one or more guarantors on an
 *  already-disbursed loan — the guarantor-only slice of the AL reference's "Loan Security Mgmt."
 *  card (Tab52204085), narrowed the same way collateral_release narrowed its own AL card to a
 *  single security type. See lib/loanGuarantorChanges.ts's processGuarantorChange(). */
export interface LoanGuarantorChange {
  no: string;
  loan_id: number;
  member_id: number;
  status: DocumentStatus;
  decision_reason: string | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface LoanGuarantorChangeWithDetails extends LoanGuarantorChange {
  loan_no: string;
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  /** Live outstanding balance on the loan itself — for context only, not re-validated against. */
  loan_outstanding_balance: Cents;
}

/** One currently-COMMITTED guarantor snapshotted onto the document when it was populated or
 *  last refreshed. */
export interface LoanGuarantorChangeLine {
  id: number;
  change_no: string;
  guarantor_member_id: number;
  initial_guaranteed: Cents;
  outstanding_guaranteed: Cents;
  release: boolean;
}

export interface LoanGuarantorChangeLineWithDetails extends LoanGuarantorChangeLine {
  guarantor_member_no: string;
  guarantor_first_name: string;
  guarantor_last_name: string;
  replacements: LoanGuarantorChangeReplacementWithDetails[];
}

export type ReplacementType = 'GUARANTOR' | 'COLLATERAL' | 'FIXED_DEPOSIT';

export interface LoanGuarantorChangeReplacement {
  id: number;
  line_id: number;
  replacement_type: ReplacementType;
  replacement_member_id: number | null;
  replacement_collateral_no: string | null;
  replacement_fd_no: string | null;
  amount: Cents;
}

export interface LoanGuarantorChangeReplacementWithDetails extends LoanGuarantorChangeReplacement {
  replacement_member_no: string | null;
  replacement_first_name: string | null;
  replacement_last_name: string | null;
  replacement_collateral_description: string | null;
  replacement_serial_reg_no: string | null;
  replacement_fd_type_description: string | null;
}

/** A loan eligible to open a new guarantor change document against — DISBURSED, still owing a
 *  balance, with at least one COMMITTED guarantor and no other live (non-Processed) change
 *  already open for it. The picker behind "New guarantor change". */
export interface ChangeableLoanRow {
  id: number;
  loan_no: string;
  member_id: number;
  member_no: string;
  first_name: string;
  last_name: string;
  outstanding_balance: Cents;
  guarantor_count: number;
}

/** A maker-checker request to terminate a membership — settle everything the member owns
 *  against everything they owe, pay out the difference, and close their accounts. The
 *  guarantor-only-scoped sibling of Guarantor Change Management is what clears the Guarantees
 *  gate below before this can be submitted. See lib/memberExits.ts's processMemberExit(). */
export interface MemberExit {
  no: string;
  member_id: number;
  exit_type: 'GENERAL' | 'RETIREE' | 'DECEASED';
  payout_method: 'FOSA' | 'BANK_TRANSFER';
  reason: string | null;
  transaction_charge_id: number | null;
  /** AL's "Instant" field — auto-populates transaction_charge_id from
   *  organisation.instant_withdrawal_charge_id and lets processing skip the maturity wait. */
  is_instant: boolean;
  exit_date: IsoDate | null;
  maturity_date: IsoDate | null;
  net_amount: Cents;
  /** The exit charge actually posted at processing time — 0 until processed. */
  charge_amount: Cents;
  status: DocumentStatus;
  decision_reason: string | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface MemberExitWithDetails extends MemberExit {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  transaction_charge_code: string | null;
  transaction_charge_description: string | null;
  /** Live-computed from the lines (excludes share capital) — mirrors AL's Total Assets flowfield. */
  total_assets: Cents;
  /** Live-computed from the lines (already negative). */
  liabilities: Cents;
  /** Live-computed from the lines (already negative) — must net to 0 before this can be
   *  submitted for approval; see assertReadyForApproval() in lib/memberExits.ts. */
  guarantees: Cents;
}

/** One asset/liability/guarantee line snapshotted when the exit was opened or last refreshed. */
export interface MemberExitLine {
  id: number;
  exit_no: string;
  entry_type: 'ASSET' | 'LIABILITY' | 'GUARANTEE';
  savings_account_id: number | null;
  loan_id: number | null;
  account_name: string | null;
  balance: Cents;
  amount: Cents;
  is_share_capital: boolean;
}

export interface MemberExitLineWithDetails extends MemberExitLine {
  /** The savings account's own number (ASSET lines) or the loan's own number (LIABILITY/
   *  GUARANTEE lines) — whichever of savings_account_id/loan_id is set. */
  account_no: string | null;
}

/** A member eligible to open a new exit against — ACTIVE, with no other exit document already
 *  open/in-progress. The picker behind "New member exit". */
export interface EligibleExitMemberRow {
  id: number;
  member_no: string;
  first_name: string;
  last_name: string;
}

/** Checkoff and Salary Processing's employer master — AL's "Employers" (Tab52204126) narrowed to
 *  what routes a batch: name/contact, whether a payroll number is mandatory, and status. See
 *  lib/employers.ts and lib/checkoffBatches.ts. */
export interface Employer {
  id: number;
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  payroll_no_mandatory: boolean;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface EmployerWithCounts extends Employer {
  member_count: number;
}

/** Aggregate financial/member-position stats for one employer's linked members — the Employer
 *  View card. See lib/employers.ts's getEmployerStats(). */
export interface EmployerStats {
  member_count: number;
  active_member_count: number;
  withdrawn_member_count: number;
  member_status_breakdown: { status: string; count: number }[];
  total_deposits: Cents;
  total_shares: Cents;
  total_fixed_deposits: Cents;
  disbursed_loan_count: number;
  outstanding_loan_balance: Cents;
  checkoff_batch_count: number;
  total_remitted: Cents;
}

/** A maker-checker batch document scoped to one employer/period. See
 *  lib/checkoffBatches.ts's processCheckoffBatch(). */
/** Which column of an uploaded CSV identifies each row's member, and how it's resolved — ported
 *  from the AL reference's "CheckOff Search Type" enum (Enum52204034), dropping its "Old FOSA
 *  Number" value. See lib/checkoffBatches.ts's applyCheckoffCsvUpload(). */
export type CheckoffSearchType = 'MEMBER_NO' | 'ID_NUMBER' | 'PAYROLL_NO' | 'FOSA_NUMBER';

export interface CheckoffBatch {
  no: string;
  batch_type: 'CHECKOFF' | 'SALARY';
  employer_id: number;
  period: IsoDate;
  posting_date: IsoDate | null;
  description: string | null;
  search_type: CheckoffSearchType;
  status: DocumentStatus;
  decision_reason: string | null;
  /** SALARY only — the 'End Month Salary' Transaction Charge Calculate applies. */
  transaction_charge_id: number | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface CheckoffBatchWithDetails extends CheckoffBatch {
  employer_code: string;
  employer_name: string;
  transaction_charge_code: string | null;
  /** Live-computed from the lines. */
  total_expected: Cents;
  total_remitted: Cents;
  total_variance: Cents;
  total_uploaded: Cents;
  unmatched_count: number;
  line_count: number;
  calculated: boolean;
}

/** One member's line within a checkoff/salary batch. */
export interface CheckoffBatchLine {
  id: number;
  batch_no: string;
  member_id: number;
  payroll_no: string | null;
  expected_amount: Cents;
  remitted_amount: Cents;
  variance: Cents;
  uploaded_amount: Cents;
  uploaded_name: string | null;
  matched: boolean;
}

export interface CheckoffBatchLineWithDetails extends CheckoffBatchLine {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
}

export type CheckoffCalculationEntryType =
  'CHARGE' | 'LOAN_RECOVERY' | 'STANDING_ORDER' | 'INTERNAL_DEPOSIT' | 'NET_AMOUNT';

/** One line of a Calculate run's breakdown for one checkoff_batch_line. See
 *  lib/checkoffBatches.ts's calculateCheckoffRecoveries()/processCheckoffBatch(). */
export interface CheckoffCalculation {
  id: number;
  batch_no: string;
  line_id: number;
  entry_type: CheckoffCalculationEntryType;
  description: string;
  loan_id: number | null;
  savings_account_id: number | null;
  gl_account_id: number | null;
  /** STANDING_ORDER only. */
  standing_order_no: string | null;
  amount: Cents;
}

/** Admin-managed master data for a term-deposit product — interest rate bounds, calc method, the
 *  savings_product new FD accounts open under, and the GL accounts accrual/withholding tax post
 *  to. See lib/fixedDepositTypes.ts. */
export interface MemberFixedDepositType {
  id: number;
  code: string;
  description: string;
  min_interest_rate: number;
  max_interest_rate: number;
  interest_calc_type: 'FLAT' | 'REDUCING';
  linked_product_id: number;
  interest_expense_gl_id: number;
  interest_payable_gl_id: number;
  withholding_tax_rate: number;
  withholding_tax_gl_id: number | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface MemberFixedDepositTypeWithUsage extends MemberFixedDepositType {
  linked_product_name: string;
  fixed_deposits: number;
}

/** The maker-checker document for a member's term deposit. `status` carries its own richer
 *  post-approval lifecycle (ACTIVE -> MATURED/TERMINATED) rather than the shared DocumentStatus —
 *  same reason Loan has its own status enum too. See lib/fixedDeposits.ts. */
export interface MemberFixedDeposit {
  no: string;
  member_id: number;
  fd_type_id: number;
  rate: number;
  maturity_instructions: 'ROLLOVER_PRINCIPAL' | 'ROLLOVER_NET' | 'LIQUIDATE';
  amount: Cents;
  source_account_id: number;
  fd_account_id: number | null;
  start_date: IsoDate;
  term_months: number;
  end_date: IsoDate;
  status: 'Open' | 'Pending Approval' | 'Approved' | 'Active' | 'Matured' | 'Terminated';
  decision_reason: string | null;
  rolled_from_no: string | null;
  rolled_to_no: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  activated_at: IsoDateTime | null;
  activated_by: string | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
}

export interface MemberFixedDepositWithDetails extends MemberFixedDeposit {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  fd_type_code: string;
  fd_type_description: string;
  source_account_no: string;
  fd_account_no: string | null;
  /** Live balance of the FD's own dedicated account — 0 until activated. */
  running_balance: Cents;
  /** Live-computed from the schedule. */
  total_interest_payable: Cents;
  total_interest_accrued: Cents;
  total_interest_balance: Cents;
  /** Live-computed from active loan_fd_lien rows against disbursed loans with a balance —
   *  must be 0 before Mature/Terminate, mirrors AL's OnBeforeLiquidate check. */
  linked_loan_balance: Cents;
}

/** One monthly interest accrual line. See lib/fixedDeposits.ts's accrueFixedDepositInterest(). */
export interface MemberFixedDepositSchedule {
  id: number;
  fd_no: string;
  posting_date: IsoDate;
  description: string | null;
  amount: Cents;
  transferred: boolean;
}

/** A Fixed Deposit pledged as security for a loan — the FD-as-collateral sibling of
 *  LoanCollateral. See lib/loanFdSecurity.ts. */
export interface LoanFdLien {
  id: number;
  loan_id: number;
  fd_no: string;
  guarantee: Cents;
  status: 'ACTIVE' | 'RELEASED';
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface LoanFdLienRow extends LoanFdLien {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  fd_amount: Cents;
}

/** One Fixed Deposit a loan officer could still pledge against a loan — narrowed to the same
 *  member, approved-or-active, with cover left over. */
export interface AvailableFdRow {
  no: string;
  fd_type_description: string;
  amount: Cents;
  available: Cents;
}

export interface AppraisalFactor {
  code: string;
  label: string;
  pass: boolean;
  detail: string;
}

export interface Appraisal {
  decision: 'ELIGIBLE' | 'REFERRED';
  score: number;
  factors: AppraisalFactor[];
  installment: Cents;
  deposits: Cents;
  exposure: Cents;
  maxByMultiplier: Cents;
  dsr: number;
  monthlyObligations: Cents;
}

/** One factor row of a persisted loan_appraisal — the DB-shaped twin of AppraisalFactor. */
export interface LoanAppraisalFactorRow {
  code: string;
  label: string;
  pass: boolean;
  detail: string | null;
}

/** A saved, dated appraisal run against a loan — Appraisal's persisted counterpart. Unlike the
 *  ephemeral Appraisal returned while a loan is still being drafted (no loan_id exists yet),
 *  this is written once the loan is on file and never edited — only ever superseded by a later
 *  run, so the loan's decision history stays intact (section 5's "dated immutable result"). */
export interface LoanAppraisalRow {
  id: number;
  loan_id: number;
  decision: 'ELIGIBLE' | 'REFERRED';
  score: number;
  installment: Cents;
  deposits: Cents;
  exposure: Cents;
  max_by_multiplier: Cents;
  dsr: number;
  monthly_obligations: Cents;
  appraised_by: string | null;
  appraised_at: IsoDateTime | null;
  factors: LoanAppraisalFactorRow[];
}
