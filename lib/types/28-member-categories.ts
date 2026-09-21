/* member categories — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents } from '../types.ts';

/* ---------------------------------------------------------- member categories */

export type MemberCategoryType =
  | 'INDIVIDUAL' | 'GROUP' |'INSTITUTION' | 'MICRO_FINANCE' | 'GROUP_MEMBER' | 'JOINT_ACCOUNT';

export interface MemberCategory {
  id: number;
  code: string;
  description: string;
  category_type: MemberCategoryType;
  registration_fee: Cents;
  registration_fee_account_id: number | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface MemberCategoryWithUsage extends MemberCategory {
  registration_fee_account_code: string | null;
  registration_fee_account_name: string | null;
  default_accounts: number;
  members: number;
}

export interface MemberCategoryDefaultAccount {
  id: number;
  member_category_id: number;
  savings_product_id: number;
  description: string;
}

export interface MemberCategoryDefaultAccountRow extends MemberCategoryDefaultAccount {
  savings_product_code: string;
  savings_product_name: string;
}
