/* entrance fee recovery — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents } from '../types.ts';

/* ---------------------------------------------------------- entrance fee recovery */

/** One Not Paid Up member's registration-fee recovery position — lib/entranceFeeRecovery.ts's
 *  listEntranceFeeRecoveryCandidates(), also the shape a run's per-member outcome is reported
 *  in. `posting_amount` is what a run would (or did) sweep this time: the lesser of what's
 *  still outstanding and what the deposit account can actually spare right now. */
export interface EntranceFeeRecoveryCandidate {
  member_id: number;
  member_no: string;
  first_name: string;
  last_name: string;
  category_code: string;
  registration_fee: Cents;
  paid_registration: Cents;
  outstanding: Cents;
  deposit_account_id: number | null;
  deposit_account_no: string | null;
  available_balance: Cents;
  posting_amount: Cents;
}

export interface EntranceFeeRecoveryResult {
  member_id: number;
  member_no: string;
  posted: Cents;
  activated: boolean;
  skipped_reason: string | null;
}

export interface EntranceFeeRecoveryRunSummary {
  results: EntranceFeeRecoveryResult[];
  totalPosted: Cents;
  membersRecovered: number;
  membersActivated: number;
}
