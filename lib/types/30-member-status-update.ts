/* member status update — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, Flag, IsoDate, MemberStatus, SavingsAccountStatus, SavingsCategory, TxnWithDocument } from '../types.ts';

/* ------------------------------------------------------------ member status update */

/** What a Member Status Update run would do (or did) to one Active/Dormant member — driven by
 *  their own Non-Withdrawable Deposit account, see lib/memberStatusUpdate.ts. */
export type MemberStatusUpdateAction =
  | 'NONE' | 'MARK_DORMANT' | 'REACTIVATE' | 'REACTIVATION_BLOCKED';

export interface MemberStatusUpdateCandidate {
  member_id: number;
  member_no: string;
  first_name: string;
  last_name: string;
  status: MemberStatus;
  deposit_account_id: number | null;
  deposit_account_no: string | null;
  balance: Cents;
  /** Days since the deposit account last moved — null when it has never had any activity at
   *  all (opened but never funded), which is treated as immediately dormancy-eligible. */
  days_since_activity: number | null;
  /** The Member Reactivation charge's current amount, previewed live — null when the member
   *  isn't Dormant (nothing to reactivate) or no such charge is configured (reactivation is
   *  free). */
  reactivation_charge: Cents | null;
  action: MemberStatusUpdateAction;
}

export interface MemberStatusUpdateResult {
  member_id: number;
  member_no: string;
  action: MemberStatusUpdateAction;
  charged: Cents;
  note: string | null;
}

export interface MemberStatusUpdateRunSummary {
  results: MemberStatusUpdateResult[];
  markedDormant: number;
  reactivated: number;
  totalCharged: Cents;
}

/** One (member, default product) pair a category's default-account backfill still needs to
 *  open — computed by pool.getDefaultAccountsBacklog(), then opened one at a time by the
 *  client-driven progress UI (Admin Centre -> Setup Pool -> Member Categories -> Create
 *  Default Accounts), so the browser can show real per-item progress. */
export interface DefaultAccountBacklogItem {
  memberId: number;
  memberNo: string;
  memberName: string;
  productId: number;
  productCode: string;
  productName: string;
}

export interface SavingsAccount {
  id: number;
  account_no: string;
  member_id: number;
  product_id: number;
  balance: Cents;
  hold_amount: Cents;
  status: SavingsAccountStatus;
  opened_date: IsoDate | null;
  last_activity: IsoDate | null;
  version: number;
  business_name: string | null;
  business_location: string | null;
  business_paybill_till_no: string | null;
  business_phone_no: string | null;
  junior_name: string | null;
  junior_birth_cert_no: string | null;
  junior_date_of_birth: IsoDate | null;
  junior_photo: string | null;
}

export interface SavingsAccountWithProduct extends SavingsAccount {
  product_name: string;
  product_code: string;
  category: SavingsCategory;
  min_balance: Cents;
  allow_withdrawal: Flag;
}

/** The joined shape getAccount() returns — product GL mappings and member name. */
export interface SavingsAccountFull extends SavingsAccountWithProduct {
  withdrawal_fee: Cents;
  gl_control_id: number;
  gl_fee_income_id: number;
  is_loanable_base: Flag;
  is_business_account: Flag;
  member_no: string;
  first_name: string;
  last_name: string;
}

export interface SavingsAccountListRow extends SavingsAccountWithProduct {
  member_no: string;
  first_name: string;
  last_name: string;
}

export interface Statement {
  account: SavingsAccountFull;
  opening: Cents;
  lines: TxnWithDocument[];
}
