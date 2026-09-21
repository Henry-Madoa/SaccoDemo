/* savings — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, Flag } from '../types.ts';

/* ----------------------------------------------------------------- savings */

export type SavingsCategory = 'WITHDRAWABLE DEPOSIT' | 'NON WITHDRAWABLE DEPOSIT' | 'JUNIOR ACCOUNT' | 'SHARE CAPITAL ACCOUNT' | 'FIXED DEPOSIT ACCOUNT' | 'LOAN ACCOUNT' | 'INVESTMENTS ACCOUNT' | 'HOLDING ACCOUNT' | 'HOLIDAY ACCOUNT' | 'SHARE TRADING ACCOUNT' | 'BENEVOLENT ACCOUNT' | 'SCHOOL FEE ACCOUNT';
export type SavingsAccountStatus = 'ACTIVE' | 'DORMANT' | 'FROZEN' | 'CLOSED' | 'INACTIVE';
export type Channel = 'TELLER' | 'MPESA' | 'BANK' | 'CHECKOFF' | 'SYSTEM';

/** How a manual external loan disbursement/repayment was actually paid — alongside, not
 *  instead of, which bank_account (Payment Channel) received or paid it out. See
 *  lib/loanService.ts's disburse()/repay(). */
export type PayMode = 'CASH' | 'MPESA' | 'BANK' | 'EFT' | 'CHEQUE';

export interface SavingsProduct {
  id: number;
  code: string;
  name: string;
  category: SavingsCategory;
  min_balance: Cents;
  min_opening: Cents;
  interest_rate: number;
  allow_withdrawal: Flag;
  /** AL "Cash Transfer Allowed" — whether an account on this product may be the source of an
   *  inter-account transfer. See lib/interAccountTransfer.ts. */
  allow_transfer: Flag;
  withdrawal_fee: Cents;
  is_loanable_base: Flag;
  /** Collects business details (name, location, paybill/till, phone) at Account Opening time. */
  is_business_account: Flag;
  withdrawal_notice_days: number;
  gl_control_id: number | null;
  gl_interest_exp_id: number | null;
  gl_fee_income_id: number | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface SavingsProductWithUsage extends SavingsProduct {
  gl_control_code: string | null;
  gl_control_name: string | null;
  accounts: number;
  portfolio: Cents;
}
