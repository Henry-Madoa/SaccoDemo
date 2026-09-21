/* No. Series — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, IsoDate, IsoDateTime, LoanAppraisalRow, LoanCollateralRow, LoanFull, LoanStatus, LoanWithProductName, TxnWithDocument } from '../types.ts';

/* --------------------------------------------------------------- No. Series */

export interface NoSeries {
  code: string;
  description: string;
  default_nos: number;
  manual_nos: number;
  date_order: number;
}

export interface NoSeriesLine {
  id: number;
  series_code: string;
  line_no: number;
  starting_date: string | null;
  starting_no: string;
  ending_no: string | null;
  last_no_used: string | null;
  last_date_used: string | null;
  warning_no: string | null;
  increment_by_no: number;
  open: number;
  allow_gaps: number;
}

export interface NoSeriesWithLines extends NoSeries {
  lines: NoSeriesLine[];
}

export interface NoSeriesListRow extends NoSeries {
  line_count: number;
  /** The current (latest) line's key figures, rolled up for the list. */
  starting_no: string | null;
  ending_no: string | null;
  last_no_used: string | null;
  last_date_used: string | null;
  increment_by_no: number | null;
  starting_date: string | null;
  /** How many documents point at this series. */
  used_by: number;
  /** What GetNextNo would hand out today (null if the series can't currently issue). */
  next_no: string | null;
}

export interface DocumentNoSeriesRow {
  document_code: string;
  label: string;
  category: string;
  sort: number;
  series_code: string | null;
  series_description: string | null;
  last_no_used: string | null;
  next_no: string | null;
  manual_nos: number;
}

export interface LoanListRow extends LoanWithProductName {
  product_code: string;
  member_no: string;
  first_name: string;
  last_name: string;
}

export interface LoanScheduleRow {
  id: number;
  loan_id: number;
  installment_no: number;
  due_date: IsoDate;
  opening_balance: Cents;
  principal_due: Cents;
  interest_due: Cents;
  principal_paid: Cents;
  interest_paid: Cents;
  status: 'DUE' | 'PARTIAL' | 'PAID';
}

/** A schedule row as built by buildSchedule(), before it is persisted. */
export type ScheduleDraftRow = Pick<
  LoanScheduleRow, 'installment_no' | 'due_date' | 'opening_balance' | 'principal_due' | 'interest_due'
>;

export interface Schedule {
  rows: ScheduleDraftRow[];
  totalPrincipal: Cents;
  totalInterest: Cents;
  installment: Cents;
}

/** Table 52204036's "Rate Type" — distinct from a disbursed loan's InterestMethod (REDUCING/FLAT
 *  above): a what-if Loan Calculator run lets an officer compare all three amortisation styles
 *  against the same principal, independent of whichever method the loan product itself uses.
 *  STRAIGHT_LINE and AMORTISED share buildSchedule()'s FLAT/REDUCING math; REDUCING_BALANCE
 *  (constant principal, interest on the declining balance) has no level installment and is
 *  computed separately — see lib/loanCalculator.ts. */
export type LoanCalculatorRateType = 'STRAIGHT_LINE' | 'REDUCING_BALANCE' | 'AMORTISED';

/** A calculation stays Open until converted to a real loan application — a one-way move (see
 *  lib/loanCalculator.ts's convertLoanCalculatorToLoan()), after which it becomes read-only. */
export type LoanCalculatorStatus = 'Open' | 'Converted';

export interface LoanCalculator {
  id: number;
  calc_no: string;
  member_id: number;
  product_id: number;
  principal: Cents;
  interest_rate: number;
  rate_type: LoanCalculatorRateType;
  term_months: number;
  repayment_start_date: IsoDate;
  current_deposits: Cents;
  deposit_multiplier_amount: Cents;
  outstanding_loans: Cents;
  deposit_appraisal: Cents;
  installment: Cents;
  total_interest: Cents;
  status: LoanCalculatorStatus;
  converted_loan_id: number | null;
  converted_at: IsoDateTime | null;
  converted_by: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface LoanCalculatorListRow extends LoanCalculator {
  member_no: string;
  first_name: string;
  last_name: string;
  product_name: string;
  product_code: string;
  converted_loan_no: string | null;
}

export interface LoanCalculatorLine {
  id: number;
  calculator_id: number;
  installment_no: number;
  due_date: IsoDate;
  opening_balance: Cents;
  principal_due: Cents;
  interest_due: Cents;
  installment_amount: Cents;
  closing_balance: Cents;
}

export interface LoanCalculatorDetail {
  calculator: LoanCalculatorListRow;
  lines: LoanCalculatorLine[];
}

export interface RepaymentAllocation {
  allocations: { installment_no: number; interest: Cents; principal: Cents }[];
  interest: Cents;
  principal: Cents;
  /** Anything left once every scheduled instalment is settled. */
  unallocated: Cents;
}

export interface LoanGuarantor {
  id: number;
  loan_id: number;
  member_id: number;
  amount: Cents;
  status: string;
}

export interface GuarantorRow extends LoanGuarantor {
  member_no: string;
  first_name: string;
  last_name: string;
}

/** One candidate in the "Add guarantor" picker — an active member plus how much of OTHER
 *  members' loans they currently qualify to guarantee (lib/guarantors.ts's guarantorCapacity). */
export interface GuarantorCandidate {
  id: number;
  member_no: string;
  first_name: string;
  last_name: string;
  availableGuarantee: Cents;
}

export interface GuarantorshipRow extends LoanGuarantor {
  loan_no: string;
  loan_status: LoanStatus;
  principal_balance: Cents;
  member_no: string;
  first_name: string;
  last_name: string;
}

export interface LoanDetail {
  loan: LoanFull;
  schedule: LoanScheduleRow[];
  guarantors: GuarantorRow[];
  collateral: LoanCollateralRow[];
  transactions: TxnWithDocument[];
  appraisals: LoanAppraisalRow[];
}
