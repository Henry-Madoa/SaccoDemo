/* loan write-off — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, IsoDate, IsoDateTime } from '../types.ts';

/* ------------------------------------------------- loan write-off */

export interface LoanWriteOff {
  no: string;
  member_id: number;
  loan_id: number;
  posting_date: IsoDate;
  principal: Cents;
  interest: Cents;
  penalty: Cents;
  reason: string | null;
  status: string;
  decision_reason: string | null;
  posted: boolean;
  posted_at: IsoDateTime | null;
  posted_by: string | null;
  journal_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}
