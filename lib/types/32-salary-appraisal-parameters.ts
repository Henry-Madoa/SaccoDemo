/* salary appraisal parameters — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, Classification, Flag, InterestMethod, IsoDate, LoanStatus } from '../types.ts';

/* ------------------------------------------------- salary appraisal parameters */

export type SalaryAppraisalLineType = 'EARNING' | 'DEDUCTION';
export type SalaryAppraisalSpecialType = 'NONE' | 'BASIC_SALARY';

/** One predefined payslip line item (Admin Centre → Sacco Products → Salary Appraisal
 *  Parameters) a "salary based" loan product's Salary Appraisal section is seeded from. */
export interface SalaryAppraisalParameter {
  id: number;
  code: string;
  name: string;
  type: SalaryAppraisalLineType;
  special_type: SalaryAppraisalSpecialType;
  sort_order: number;
  status: 'ACTIVE' | 'INACTIVE';
}

/** One salary-appraisal line on a loan — a snapshot of a SalaryAppraisalParameter's code/name/
 *  type at seed time, plus the amount typed in to mimic the member's payslip. `editable` is
 *  false for the auto-derived rows representing the member's other disbursed loans. */
export interface LoanSalaryAppraisalLine {
  id: number;
  loan_id: number;
  parameter_id: number | null;
  code: string;
  name: string;
  type: SalaryAppraisalLineType;
  special_type: SalaryAppraisalSpecialType | 'LOAN_DEDUCTION';
  amount: Cents;
  editable: boolean;
}

/** computeSalaryTotals()'s result — the live summary strip on the loan card's Salary Appraisal
 *  section, and the itemised inputs appraise() swaps in for a salary-based product. */
export interface SalaryAppraisalTotals {
  gross: Cents;
  totalDeductions: Cents;
  basicSalary: Cents;
  oneThirdCap: Cents;
  headroom: Cents;
}

/** AL's Recovery Mode, narrowed to the three channels this port actually implements — see
 *  Loan.recovery_mode's own doc comment for what each one wires up to. */
export type LoanRecoveryMode = 'DIRECT' | 'CHECKOFF' | 'STANDING_ORDER';

export interface Loan {
  id: number;
  loan_no: string;
  member_id: number;
  product_id: number;
  principal: Cents;
  interest_rate: number;
  interest_method: InterestMethod;
  term_months: number;
  purpose: string | null;
  /** SASRA Sectorial Lending classification (see lib/economicSectors.ts). */
  sector_code: string | null;
  sub_sector_code: string | null;
  sub_subsector_code: string | null;
  status: LoanStatus;
  applied_date: IsoDate | null;
  approved_date: IsoDate | null;
  approved_by: string | null;
  rejected_reason: string | null;
  disbursed_date: IsoDate | null;
  first_due_date: IsoDate | null;
  installment: Cents;
  total_interest: Cents;
  fees_charged: Cents;
  principal_balance: Cents;
  interest_balance: Cents;
  penalty_balance: Cents;
  principal_paid: Cents;
  interest_paid: Cents;
  arrears_amount: Cents;
  days_in_arrears: number;
  classification: Classification;
  disburse_to_account_id: number | null;
  /** AL's Recovery Mode. A CHECKOFF loan is picked up by lib/checkoffBatches.ts's batch lines;
   *  a STANDING_ORDER loan gets its own recurring standing_order row (destination_loan_id) the
   *  moment it's disbursed — see lib/loanService.ts's disburse() and
   *  lib/standingOrders.ts's createRecoveryStandingOrderForLoan() — instead of relying on
   *  counter/own-initiative repayment either way. */
  recovery_mode: LoanRecoveryMode;
  created_by: string | null;
  version: number;
  /** Set by a posted Loan Moratorium (lib/loanMoratoriums.ts). */
  moratorium_start_date: IsoDate | null;
  moratorium_end_date: IsoDate | null;
  /** The instalment after the latest posted moratorium/restructure. */
  new_installment: Cents | null;
  restructured: boolean;
  /** A Guarantor Liability Loan: the defaulted loan it was raised to recover. */
  recovered_from_loan_id: number | null;
  /** Set by a posted Loan Write-off; recoveries afterwards accumulate in recovered_after_write_off. */
  written_off_date: IsoDate | null;
  written_off_amount: Cents;
  recovered_after_write_off: Cents;
}

export interface LoanWithProductName extends Loan {
  product_name: string;
}

/** The joined shape getLoan() returns — product GL mappings and member details. */
export interface LoanFull extends LoanWithProductName {
  product_code: string;
  gl_receivable_id: number;
  gl_interest_income_id: number;
  gl_penalty_income_id: number;
  salary_based: Flag;
  min_salary_count: number;
  salary_appraisal_type: 'AVERAGE_NET' | 'LOWEST_NET';
  member_no: string;
  first_name: string;
  last_name: string;
  sector_name: string | null;
  sub_sector_name: string | null;
  sub_subsector_name: string | null;
}
