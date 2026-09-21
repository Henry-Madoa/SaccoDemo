/* share trading — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, DocumentStatus, IsoDate, IsoDateTime } from '../types.ts';

/* --------------------------------------------------------- share trading */

export type ShareWindowStatus = 'New' | 'Published' | 'Retired';
export type ShareOnNoBid = 'Extend' | 'Reverse';
export type ShareFloatType = 'Partial' | 'Full';
export type ShareProceedsType = 'FOSA Account' | 'NWD Account';
export type ShareTradeSource = 'Walking' | 'App' | 'USSD' | 'Portal';
export type ShareFloatingOutcome = 'Transferred' | 'Taken Down' | 'Reversed';

/** AL Tab52204133 "Share Trading Setup" — the trading window a floating is sold in. */
export interface ShareTradingWindow {
  no: string;
  description: string;
  start_date: IsoDate;
  end_date: IsoDate;
  /** Par value per share — the ceiling on any bid. */
  base_price: Cents;
  /** The floor on a seller's minimum acceptable price. */
  reserve_price: Cents;
  transaction_charge_id: number | null;
  clearing_account_id: number;
  holding_account_id: number;
  share_life: string | null;
  tolerance_period: string | null;
  on_no_bid: ShareOnNoBid;
  minimum_shares_to_float: number;
  published: boolean;
  status: ShareWindowStatus;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface ShareTradingWindowView extends ShareTradingWindow {
  transaction_charge_code: string | null;
  clearing_account_code: string;
  clearing_account_name: string;
  holding_account_code: string;
  holding_account_name: string;
  /** FlowFields "Shares On Market" / "Total Value On Market": published, not yet archived. */
  shares_on_market: number;
  value_on_market: Cents;
  floatings: number;
}

/** AL Tab52204134 "Share Floating" — a member's offer to sell share capital. */
export interface ShareFloating {
  no: string;
  window_no: string;
  member_id: number;
  share_account_id: number;
  float_type: ShareFloatType;
  par_value: Cents;
  reserve_price: Cents;
  share_life: string | null;
  tolerance_period: string | null;
  on_no_bid: ShareOnNoBid;
  total_shares: number;
  shares_to_float: number;
  minimum_acceptable_price: Cents;
  floated_value: Cents;
  charge_amount: Cents;
  proceeds_type: ShareProceedsType;
  proceeds_account_id: number | null;
  payment_method_code: string | null;
  external_reference_no: string | null;
  payment_date: IsoDate | null;
  source: ShareTradeSource;
  narration: string | null;
  status: DocumentStatus;
  decision_reason: string | null;
  published: boolean;
  published_on: IsoDate | null;
  expiry_date: IsoDate | null;
  awarded: boolean;
  purchase_date: IsoDate | null;
  payment_due_date: IsoDate | null;
  archived: boolean;
  outcome: ShareFloatingOutcome | null;
  publish_journal_id: number | null;
  purchase_journal_id: number | null;
  transfer_journal_id: number | null;
  takedown_journal_id: number | null;
  global_dimension_1_id: number | null;
  global_dimension_2_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  transferred_at: IsoDateTime | null;
  transferred_by: string | null;
}

/**
 * Where a floating stands on the market — AL keeps this as three flags beside the document
 * status; one word is easier to filter and print.
 *   Draft      Open / Pending / Approved, not yet published
 *   On Market  published, taking bids
 *   Awarded    a bid has been posted as the purchase; waiting for payment and transfer
 *   Closed     archived — Transferred, Taken Down or Reversed
 */
export type ShareFloatingStage = 'Draft' | 'On Market' | 'Awarded' | 'Closed';

export interface ShareFloatingView extends ShareFloating {
  member_no: string;
  first_name: string;
  last_name: string;
  member_phone: string | null;
  member_email: string | null;
  share_account_no: string;
  share_product_name: string;
  share_balance: Cents;
  proceeds_account_no: string | null;
  proceeds_product_name: string | null;
  window_description: string;
  window_status: ShareWindowStatus;
  transaction_charge_code: string | null;
  stage: ShareFloatingStage;
  bids: number;
  /** FlowField "Maximum Bid Price". */
  maximum_bid_price: Cents;
  /** FlowField "Payment Amount": the awarded bid's total. */
  payment_amount: Cents;
  /** FlowField "Allocated Amount": what the buyer has allocated towards it so far. */
  allocated_amount: Cents;
  publish_journal_no: string | null;
  purchase_journal_no: string | null;
  transfer_journal_no: string | null;
  takedown_journal_no: string | null;
}

/** AL Tab52204135 "Share Trading Lines" — one member's bid. */
export interface ShareBid {
  id: number;
  floating_no: string;
  member_id: number;
  share_account_id: number;
  bid_price: Cents;
  bid_date: IsoDateTime;
  shares: number;
  charges: Cents;
  total_amount: Cents;
  awarded: boolean;
  bought: boolean;
  source: ShareTradeSource;
  created_by: string | null;
}

export interface ShareBidView extends ShareBid {
  member_no: string;
  first_name: string;
  last_name: string;
  member_phone: string | null;
  member_email: string | null;
  share_account_no: string;
  share_balance: Cents;
}

/** AL Tab52204136 "Share Transfer Receipt" — the buyer's payment allocations. */
export interface ShareTransferReceipt {
  id: number;
  floating_no: string;
  savings_account_id: number;
  allocated_amount: Cents;
  description: string | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface ShareTransferReceiptView extends ShareTransferReceipt {
  account_no: string;
  product_name: string;
  balance: Cents;
  available: Cents;
}

export interface ShareFloatingDetail extends ShareFloatingView {
  bids: number;
  bid_lines: ShareBidView[];
  receipts: ShareTransferReceiptView[];
}
