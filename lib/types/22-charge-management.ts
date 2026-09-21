/* charge management — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, StandingOrderClass } from '../types.ts';

/* ------------------------------------------------------- charge management */

/** Which SACCO transaction category a Transaction Charge attaches to — Table 52204021's
 *  "Posting Transaction Type" (Sacco Transaction Type enum), values kept verbatim from the
 *  source documentation including its own 'Divinded Processing' spelling. Account Activation's
 *  reactivation fee (the one type actually wired to a posting routine so far, via
 *  lib/charges.ts's postTransactionCharges() from lib/accountActivation.ts) reuses 'General'
 *  rather than getting a dedicated value of its own. */
export type ChargeTransactionType =
  | 'General' | 'Cash Deposit' | 'Cash Withdrawal' | 'ATM' | 'Loan Disbursal' | 'Interest Due'
  | 'Interest Paid' | 'Principal Paid' | 'Acc. Transfer' | 'Cheque Deposit' | 'Bankers Cheque'
  | 'Fixed Deposit' | 'End Month Salary' | 'Checkoff Pay' | 'Teller-Treasury' | 'Disb. Rec'
  | 'Penalty Due' | 'Penalty Paid' | 'Divinded Processing' | 'Charge' | 'Registration Fee'
  | 'Standing Order' | 'Benevolent Fund' | 'Statement Charge' | 'Member Reactivation';

export type ChargeCalculationType = 'SCHEME' | 'PERCENT_OF_CHARGE';
export type ChargeRateType = 'FLAT' | 'PERCENTAGE';

/** Reusable charge code — Business Central's "Charges" master. */
export interface Charge {
  id: number;
  code: string;
  description: string;
  status: 'ACTIVE' | 'INACTIVE';
}

/** One amount-band rate rule for a component — Business Central's "Transaction Calc. Scheme".
 *  upper_limit null means unbounded; the *_charge_limit fields are 0 when not capped. */
export interface TransactionCalcScheme {
  id: number;
  transaction_charge_setup_id: number;
  lower_limit: Cents;
  upper_limit: Cents | null;
  rate_type: ChargeRateType;
  flat_amount: Cents;
  percentage_rate: number;
  upper_charge_limit: Cents;
  lower_charge_limit: Cents;
}

/** One component of a Transaction Charge — Business Central's "Transaction Charges Setup"
 *  line: which charge, where it posts, how it's calculated and in what priority order. */
export interface TransactionChargeSetup {
  id: number;
  transaction_charge_id: number;
  charge_id: number;
  gl_account_id: number;
  calculation_type: ChargeCalculationType;
  source_setup_id: number | null;
  priority: number;
  status: 'ACTIVE' | 'INACTIVE';
}

/** A component row joined with its charge code/name, posting account and (first) scheme
 *  band, for display and for the calculation engine. */
export interface TransactionChargeSetupDetail extends TransactionChargeSetup {
  charge_code: string;
  charge_description: string;
  gl_account_code: string;
  gl_account_name: string;
  scheme: TransactionCalcScheme[];
}

/** The parent charge event for one transaction type — Business Central's "Transaction
 *  Charge". */
export interface TransactionCharge {
  id: number;
  code: string;
  description: string;
  transaction_type: ChargeTransactionType;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface TransactionChargeWithDetail extends TransactionCharge {
  components: TransactionChargeSetupDetail[];
  recoveries: TransactionRecovery[];
}

export type TransactionRecoveryType = 'LOAN' | 'STANDING_ORDER' | 'INTERNAL_DEPOSIT';
/** LOAN: recover from the member's own recovery_mode='CHECKOFF' disbursed loans.
 *  INTERNAL_DEPOSIT: recover into one of the member's own savings accounts. Unused (null) for
 *  STANDING_ORDER — a standing order's own Amount Type (Fixed/Sweep) already decides how much
 *  it recovers. */
export type TransactionRecoveryDeductionType = 'INSTALLMENT' | 'ARREARS' | 'BALANCE' | 'FULL_REMAINING' | 'BOOST_TO_MINIMUM';

/** One priority-ordered recovery rule attached to an 'End Month Salary' Transaction Charge —
 *  Business Central's "Transaction Recoveries". See lib/checkoffBatches.ts's
 *  calculateCheckoffRecoveries(). */
export interface TransactionRecovery {
  id: number;
  transaction_charge_id: number;
  recovery_type: TransactionRecoveryType;
  deduction_type: TransactionRecoveryDeductionType | null;
  savings_product_id: number | null;
  /** STANDING_ORDER only — matches a member's own salary_based, running standing order(s)
   *  directly by class; null matches any class. Several rows, each pinned to a different class,
   *  is how "priority per class" is achieved. */
  standing_order_class: StandingOrderClass | null;
  priority: number;
  description: string | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface TransactionRecoveryWithDetail extends TransactionRecovery {
  savings_product_code: string | null;
  savings_product_name: string | null;
}

/** One resolved charge component amount, ready to post or to show as a fee preview. */
export interface CalculatedCharge {
  setupId: number;
  chargeCode: string;
  chargeDescription: string;
  glAccountId: number;
  glAccountCode: string;
  amount: Cents;
}
