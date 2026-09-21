/* loan moratorium (AL Tab52204142 / Enum52204031) — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, InterestMethod, IsoDate, IsoDateTime } from '../types.ts';

/* ------------------------------------------------- loan moratorium (AL Tab52204142 / Enum52204031) */

/** AL Enum52204031 "Moratorium Types". */
export type MoratoriumType = 'RESTRUCTURE' | 'PRINCIPAL' | 'INTEREST' | 'FULL';

export interface LoanMoratorium {
  no: string;
  member_id: number;
  loan_id: number;
  type: MoratoriumType;
  /** The principal outstanding when the document was captured — what the new schedule amortises. */
  current_principal_balance: Cents;
  /** The loan's instalment before this document. */
  monthly_installment: Cents;
  /** The product's maximum term — a restructure cannot exceed it. */
  repayment_period: number;
  /** The loan's last scheduled due date before this document. */
  loan_repayment_end_date: IsoDate | null;
  moratorium_date: IsoDate | null;
  moratorium_period: number;
  moratorium_start_date: IsoDate | null;
  moratorium_end_date: IsoDate | null;
  remaining_installments: number;
  restructure_date: IsoDate | null;
  repayment_start_date: IsoDate | null;
  installments: number;
  repayment_end_date: IsoDate | null;
  new_monthly_installment: Cents;
  reason: string | null;
  status: string;
  decision_reason: string | null;
  posted: boolean;
  posted_at: IsoDateTime | null;
  posted_by: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface LoanMoratoriumView extends LoanMoratorium {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  loan_no: string;
  product_code: string;
  product_name: string;
  loan_status: string;
  interest_rate: number;
  interest_method: InterestMethod;
  loan_principal_balance: Cents;
  loan_installment: Cents;
}

/** A schedule superseded by a posted moratorium/restructure — AL's "<Loan No>_V<n>" rows. */
export interface LoanScheduleArchiveRow {
  id: number;
  loan_id: number;
  moratorium_no: string;
  version: number;
  installment_no: number;
  due_date: IsoDate;
  opening_balance: Cents;
  principal_due: Cents;
  interest_due: Cents;
  principal_paid: Cents;
  interest_paid: Cents;
  status: string;
  archived_at: IsoDateTime;
}
