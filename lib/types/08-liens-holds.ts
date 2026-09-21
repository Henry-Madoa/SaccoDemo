/* Liens / holds — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, DocumentStatus, IsoDate, IsoDateTime } from '../types.ts';

/* ------------------------------------------------------- Liens / holds */

/** AL "Lien" transaction type — HOLD places a hold on part of a deposit balance, RELEASE lifts
 *  a previous hold. */
export type LienTransactionType = 'HOLD' | 'RELEASE';

export interface MemberLien {
  no: string;
  member_id: number;
  savings_account_id: number;
  transaction_type: LienTransactionType;
  amount: Cents;
  narration: string | null;
  posting_date: IsoDate;
  status: DocumentStatus;
  decision_reason: string | null;
  processed: boolean;
  global_dimension_1_id: number | null;
  global_dimension_2_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
}

export interface MemberLienView extends MemberLien {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  account_no: string;
  account_product_name: string;
  account_balance: Cents;
  account_hold_amount: Cents;
  account_min_balance: Cents;
  /** balance - hold_amount - min_balance, clamped to >= 0 (AL's "ActualBalance" — the most that
   *  can still be held). */
  account_available: Cents;
}
