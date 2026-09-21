/* loan product charges — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, ChargeRateType, LoanProduct } from '../types.ts';

/* ------------------------------------------------------ loan product charges */

/** The generic shape calculateChargeFromScheme() (lib/loans.ts) matches a base amount against —
 *  structurally satisfied by both TransactionCalcScheme and LoanProductChargeScheme below, so
 *  the one banded-rate engine serves Transaction Charges and Loan Product Charges alike. */
export interface ChargeSchemeBand {
  lower_limit: Cents;
  upper_limit: Cents | null;
  rate_type: ChargeRateType;
  flat_amount: Cents;
  percentage_rate: number;
  upper_charge_limit: Cents;
  lower_charge_limit: Cents;
}

/** A Loan Product Charge line's Calculation Method: a flat Percentage of the loan principal, or
 *  Calculate from Scheme — an amount-banded tariff table (loan_product_charge_scheme). Distinct
 *  from ChargeCalculationType (SCHEME | PERCENT_OF_CHARGE): a loan product charge's base is
 *  always the principal, so there is no Percentage-of-Charge chaining to express here. */
export type LoanChargeCalculationType = 'PERCENTAGE' | 'SCHEME';

/** One charge a loan product levies — the raw loan_product_charge row. */
export interface LoanProductCharge {
  id: number;
  product_id: number;
  charge_id: number;
  gl_account_id: number;
  calculation_type: LoanChargeCalculationType;
  percentage_rate: number;
  /** Scales the resolved amount by termMonths/12 — for a charge priced as an annual rate but
   *  billed once at disbursement rather than levied in full regardless of term. */
  prorate: boolean;
  priority: number;
  status: 'ACTIVE' | 'INACTIVE';
}

/** One amount-band rate rule for a Loan Product Charge line — the loan_product_charge_scheme twin
 *  of TransactionCalcScheme, banded against the loan principal. */
export interface LoanProductChargeScheme extends ChargeSchemeBand {
  id: number;
  loan_product_charge_id: number;
}

/** A Loan Product Charge line joined with its charge code/name, revenue account and scheme
 *  bands — for admin display/editing, and (being a structural superset) the input the
 *  calculation engine reads directly. */
export interface LoanProductChargeDetail extends LoanProductCharge {
  charge_code: string;
  charge_description: string;
  gl_account_code: string;
  gl_account_name: string;
  scheme: LoanProductChargeScheme[];
}

/** One resolved Loan Product Charge amount, ready to post at disbursement or to show as a
 *  fee preview on the application form. */
export interface CalculatedLoanCharge {
  chargeId: number;
  chargeCode: string;
  chargeDescription: string;
  glAccountId: number;
  glAccountCode: string;
  amount: Cents;
  prorated: boolean;
}

/** A loan product with its own Loan Product Charges lines attached — what the New Application
 *  form needs to preview charges client-side (lib/loans.ts's calculateLoanProductCharges) without a
 *  server round trip for every keystroke. */
export interface LoanProductWithCharges extends LoanProduct {
  charges: LoanProductChargeDetail[];
}
