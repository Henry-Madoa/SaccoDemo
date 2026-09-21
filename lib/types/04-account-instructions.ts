/* account instructions — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, Flag, GuarantorshipRow, IsoDate, LoanWithProductName, MemberNextOfKin, MemberWithDimensions, SavingsAccountWithProduct, Txn } from '../types.ts';

/* ------------------------------------------------------- account instructions */

/** AL "Account Instruction Type" (Enum52204019). */
export type AccountInstructionType = 'PREDEFINED' | 'USER_DEFINED';

/** AL "Account Instructions" (Tab52204129) — the admin-defined list of standard operating
 *  instructions a member can pick from at registration. */
export interface AccountInstruction {
  id: number;
  code: string;
  description: string;
  active: Flag;
  sort: number;
}

/** AL "Member Account Instructions" (Tab52204009) — one instruction line against a member,
 *  a member application, or a member edit request (`owner_no` is whichever key applies). */
export interface AccountInstructionLine {
  id: number;
  line_no: number;
  instruction_type: AccountInstructionType;
  instruction: string;
}
export interface MemberAccountInstruction extends AccountInstructionLine { member_id: number }
export interface MemberApplicationAccountInstruction extends AccountInstructionLine { application_no: string }
export interface MemberEditAccountInstruction extends AccountInstructionLine { edit_no: string }

export interface MemberNominee {
  id: number;
  member_id: number;
  name: string;
  relationship: string | null;
  phone: string | null;
  identification_no: string | null;
  percentage: number;
  is_next_of_kin: Flag;
}

/** An office bearer authorised to act on a non-individual (group/corporate) member's account. */
export interface MemberSignatory {
  id: number;
  member_id: number;
  identification_no: string | null;
  name: string;
  designation: string | null;
  date_of_birth: IsoDate | null;
  email: string | null;
  phone: string | null;
}

export interface MemberDetail {
  member: MemberWithDimensions;
  accounts: SavingsAccountWithProduct[];
  loans: LoanWithProductName[];
  guaranteeing: GuarantorshipRow[];
  transactions: Txn[];
  appraisal: { deposits: Cents; exposure: Cents };
  nextOfKin: MemberNextOfKin[];
  nominees: MemberNominee[];
  signatories: MemberSignatory[];
}
