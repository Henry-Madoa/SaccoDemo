/* FOSA tellering — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, DocumentStatus, IsoDateTime } from '../types.ts';

/* ------------------------------------------------------- FOSA tellering */

/** bank_account.account_type — see lib/cashManagement.ts. */
export type BankAccountType = 'MAIN' | 'TREASURY' | 'TILL' | 'PETTY_CASH' | 'OTHER';

/** AL "FOSA Transaction Types" (the five treasury/till cash movements). */
export type FosaDocumentType =
  | 'RECEIVE_FROM_BANK' | 'TREASURY_REQUEST' | 'INTER_TILL' | 'TREASURY_RETURN' | 'SEND_TO_BANK';

export type TellerTransactionType = 'CASH_DEPOSIT' | 'CASH_WITHDRAWAL';

export type DenominationDocumentKind = 'FOSA' | 'TELLER' | 'TILL_CLOSING';

export interface Denomination {
  id: number;
  code: string;
  description: string;
  value: Cents;
  active: boolean;
  sort_order: number;
}

/** One denomination row for a specific document, joined to its master for description/value. */
export interface DenominationLine {
  denomination_id: number;
  code: string;
  description: string;
  value: Cents;
  quantity: number;
  total: Cents;
}

export interface TellerSetup {
  id: number;
  user_username: string;
  setup_type: 'TELLER' | 'TREASURY';
  bank_account_id: number;
  max_capacity: Cents;
  min_capacity: Cents;
  approval_limit: Cents;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface TellerSetupWithAccount extends TellerSetup {
  bank_account_code: string;
  bank_account_name: string;
  bank_account_type: BankAccountType;
}

export interface FosaTransaction {
  no: string;
  document_type: FosaDocumentType;
  source_bank_account_id: number;
  destination_bank_account_id: number;
  amount: Cents;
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

export interface FosaTransactionView extends FosaTransaction {
  source_code: string;
  source_name: string;
  source_account_type: BankAccountType;
  source_balance: Cents;
  destination_code: string;
  destination_name: string;
  destination_account_type: BankAccountType;
  destination_balance: Cents;
  journal_no: string | null;
  /** Sum of this document's denomination breakdown — see lib/denominations.ts. */
  denomination_total: Cents;
}

export interface TellerTransaction {
  no: string;
  transaction_type: TellerTransactionType;
  member_id: number;
  savings_account_id: number;
  till_bank_account_id: number;
  teller_username: string;
  amount: Cents;
  source_of_funds: string | null;
  transacted_by_name: string | null;
  transacted_by_id_no: string | null;
  transaction_charge_id: number | null;
  charge_amount: Cents;
  available_balance: Cents;
  book_balance: Cents;
  approval_required: boolean;
  status: DocumentStatus;
  decision_reason: string | null;
  posted: boolean;
  journal_id: number | null;
  slip_emailed_at: IsoDateTime | null;
  global_dimension_1_id: number | null;
  global_dimension_2_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  posted_at: IsoDateTime | null;
  posted_by: string | null;
}

export interface TellerTransactionView extends TellerTransaction {
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  member_email: string | null;
  member_identification_no: string | null;
  /** Cloudinary public ids for the teller to authenticate the person at the counter. */
  member_photo: string | null;
  member_signature_image: string | null;
  account_no: string;
  account_product_name: string;
  account_balance: Cents;
  account_hold_amount: Cents;
  account_min_balance: Cents;
  account_gl_control_id: number;
  till_code: string;
  till_name: string;
  transaction_charge_code: string | null;
  transaction_charge_description: string | null;
  journal_no: string | null;
  denomination_total: Cents;
}
