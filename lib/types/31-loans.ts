/* loans — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, Flag } from '../types.ts';

/* ------------------------------------------------------------------- loans */

export type LoanStatus = 'OPEN'|'PENDING APPROVAL' | 'APPROVED' | 'DISBURSED' | 'CLOSED' |'ARCHIVED' | 'WRITTEN OFF';
export type InterestMethod = 'REDUCING' | 'FLAT';
export type Classification = 'PERFORMING' | 'WATCH' | 'SUBSTANDARD' | 'DOUBTFUL' | 'LOSS';

export interface LoanProduct {
  id: number;
  code: string;
  name: string;
  interest_rate: number;
  interest_method: InterestMethod;
  max_term_months: number;
  min_amount: Cents;
  max_amount: Cents;
  deposit_multiplier: number;
  min_membership_months: number;
  penalty_rate: number;
  guarantors_required: number;
  max_dsr_pct: number;
  /** When set, appraise()'s AFFORDABILITY factor is checked against actually-processed payroll
   *  (Checkoff & Salary Processing's SALARY-type batches) instead of the manual Earnings and
   *  Deductions card — the member's real net pay history, not a typed-in mimic of their payslip.
   *  A loan card only ever shows one or the other: the Earnings and Deductions section for a
   *  product that is NOT salary_based, or a read-only Processed Salary summary for one that is. */
  salary_based: Flag;
  /** Months of processed SALARY-type checkoff batches required before a salary_based product's
   *  AFFORDABILITY can be assessed at all — AL's "Min. Salary Count". Ignored when salary_based
   *  is off. */
  min_salary_count: number;
  /** How a salary_based product reduces a member's processed salary history to the single base
   *  figure max_dsr_pct is checked against — AL's "Salary Appraisal Type". Ignored when
   *  salary_based is off. */
  salary_appraisal_type: 'AVERAGE_NET' | 'LOWEST_NET';
  /** Day-of-month a disbursement/application must fall before to get the first instalment due
   *  at the end of that same calendar month — on or after it, the first instalment is pushed a
   *  further month out (see lib/loans.ts's repaymentStartDate). 0 means no cutoff — always the
   *  same-month end. */
  repayment_cutoff_date: number;
  gl_receivable_id: number | null;
  gl_interest_income_id: number | null;
  gl_penalty_income_id: number | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface LoanProductWithUsage extends LoanProduct {
  active_loans: number;
  portfolio: Cents;
}
