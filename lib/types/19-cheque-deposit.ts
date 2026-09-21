/* cheque deposit — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, DocumentStatus, Flag, IsoDate, IsoDateTime, Organisation, TellerTransactionView } from '../types.ts';

/* -------------------------------------------------------- cheque deposit */

export type ChequeDepositStatus = DocumentStatus | 'Cleared' | 'Bounced';

/** AL "Cheque Deposits" (Tab52204124), Deposit document type. */
export interface ChequeDeposit {
  no: string;
  cheque_type_id: number;
  description: string | null;
  member_id: number;
  savings_account_id: number;
  cheque_no: string | null;
  cheque_date: IsoDate | null;
  deposit_date: IsoDate;
  maturity_date: IsoDate;
  in_house: boolean;
  amount: Cents;
  express_cheque: boolean;
  drawer_account_name: string | null;
  drawer_bank: string | null;
  drawer_branch: string | null;
  drawer_account_no: string | null;
  clearing_gl_account_id: number;
  clearing_charge_id: number | null;
  bouncing_charge_id: number | null;
  express_charge_id: number | null;
  charge_amount: Cents;
  express_hold_amount: Cents;
  status: ChequeDepositStatus;
  decision_reason: string | null;
  cleared_by: string | null;
  clearance_date: IsoDate | null;
  journal_id: number | null;
  global_dimension_1_id: number | null;
  global_dimension_2_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface ChequeDepositView extends ChequeDeposit {
  cheque_type_code: string;
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  account_no: string;
  account_product_name: string;
  account_balance: Cents;
  clearing_gl_account_code: string;
  clearing_charge_code: string | null;
  journal_no: string | null;
  /** True once the deposit is Approved and on/after its maturity date (ready for normal clearing). */
  matured: boolean;
  /** Sum of this deposit's cheque instructions. */
  instructions_total: Cents;
}

export type ChequeInstructionTarget = 'ACCOUNT' | 'LOAN';

/** AL "Cheque Instructions" (Tab52204087) — one distribution line on a cheque deposit. */
export interface ChequeInstruction {
  id: number;
  cheque_deposit_no: string;
  line_no: number;
  target_type: ChequeInstructionTarget;
  savings_account_id: number | null;
  loan_id: number | null;
  amount: Cents;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface ChequeInstructionView extends ChequeInstruction {
  /** Display name of the target — the account (no. + product) or the loan (no. + product). */
  target_label: string;
  /** Live balance of the target — the account balance, or the loan's outstanding balance. */
  target_balance: Cents;
}

/** AL "Bankers Cheque" (Tab52204123) — a maker-checker sale of a banker's cheque against a
 *  member's deposit account. */
export interface BankersCheque {
  no: string;
  cheque_type_id: number;
  description: string | null;
  max_amount: Cents;
  member_id: number;
  savings_account_id: number;
  payee_details: string | null;
  cheque_no: string | null;
  book_balance: Cents;
  amount: Cents;
  transaction_charge_id: number | null;
  charge_amount: Cents;
  net_amount: Cents;
  posting_date: IsoDate;
  status: DocumentStatus;
  decision_reason: string | null;
  posted: boolean;
  journal_id: number | null;
  global_dimension_1_id: number | null;
  global_dimension_2_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  posted_at: IsoDateTime | null;
  posted_by: string | null;
}

export interface BankersChequeView extends BankersCheque {
  cheque_type_code: string;
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  account_no: string;
  account_product_name: string;
  account_balance: Cents;
  account_hold_amount: Cents;
  account_min_balance: Cents;
  /** balance - hold_amount - min_balance, clamped >= 0 (AL's available-balance check). */
  account_available: Cents;
  clearing_gl_account_code: string;
  transaction_charge_code: string | null;
  journal_no: string | null;
}

/** One line of the AL Rep52204097 "Bankers Cheque Schedule" — posted cheques only. */
export interface BankersChequeScheduleRow {
  no: string;
  posting_date: IsoDate;
  cheque_no: string | null;
  account_name: string;
  account_no: string;
  payee_details: string | null;
  amount: Cents;
  charge_amount: Cents;
  net_amount: Cents;
}

/** The rendered slip view-model — AL Rep52204068 / Rep52204069 dataset. */
export interface TellerSlip {
  doc: TellerTransactionView;
  org: Organisation;
  amountWords: string;
  bookBalanceBefore: Cents;
  bookBalanceAfter: Cents;
  availableAfter: Cents;
}

export interface MemberApplicationNextOfKin {
  id: number;
  application_no: string;
  name: string;
  relationship: string | null;
  phone: string | null;
  identification_no: string | null;
}

export interface MemberApplicationNominee {
  id: number;
  application_no: string;
  name: string;
  relationship: string | null;
  phone: string | null;
  identification_no: string | null;
  percentage: number;
  is_next_of_kin: Flag;
}

/** An office bearer authorised to act on the eventual non-individual (group/corporate) member's account. */
export interface MemberApplicationSignatory {
  id: number;
  application_no: string;
  identification_no: string | null;
  name: string;
  designation: string | null;
  date_of_birth: IsoDate | null;
  email: string | null;
  phone: string | null;
}

export interface MemberApplicationAttachment {
  id: number;
  application_no: string;
  public_id: string;
  url: string;
  filename: string;
  resource_type: string;
  format: string | null;
  bytes: number;
  category: string | null;
  uploaded_at: IsoDateTime;
  uploaded_by: string;
}

export interface MemberEditNextOfKin {
  id: number;
  edit_no: string;
  name: string;
  relationship: string | null;
  phone: string | null;
  identification_no: string | null;
}

export interface MemberEditNominee {
  id: number;
  edit_no: string;
  name: string;
  relationship: string | null;
  phone: string | null;
  identification_no: string | null;
  percentage: number;
  is_next_of_kin: Flag;
}

/** An office bearer authorised to act on the eventual non-individual (group/corporate) member's account. */
export interface MemberEditSignatory {
  id: number;
  edit_no: string;
  identification_no: string | null;
  name: string;
  designation: string | null;
  date_of_birth: IsoDate | null;
  email: string | null;
  phone: string | null;
}

export interface MemberEditAttachment {
  id: number;
  edit_no: string;
  public_id: string;
  url: string;
  filename: string;
  resource_type: string;
  format: string | null;
  bytes: number;
  category: string | null;
  uploaded_at: IsoDateTime;
  uploaded_by: string;
}
