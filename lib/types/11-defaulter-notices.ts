/* defaulter notices (AL Tab52204032 / 033) — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, IsoDate, IsoDateTime } from '../types.ts';

/* ------------------------------------------------- defaulter notices (AL Tab52204032 / 033) */

export type DefaulterNoticeType = '1ST' | '2ND' | '3RD';

export interface DefaulterNotice {
  no: string;
  notice_date: IsoDate;
  processed: boolean;
  first_notice_sent_at: IsoDateTime | null;
  second_notice_sent_at: IsoDateTime | null;
  third_notice_sent_at: IsoDateTime | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface DefaulterNoticeView extends DefaulterNotice {
  line_count: number;
  first_count: number;
  second_count: number;
  third_count: number;
  notified_count: number;
  total_arrears: Cents;
}

export interface DefaulterNoticeLine {
  id: number;
  notice_no: string;
  loan_id: number;
  member_id: number;
  total_arrears: Cents;
  loan_balance: Cents;
  defaulted_days: number;
  defaulted_installments: number;
  notice_type: DefaulterNoticeType;
  email: string | null;
  self_guarantee: boolean;
  skip: boolean;
  skip_reason: string | null;
  notified: boolean;
  notified_at: IsoDateTime | null;
  notified_to: string | null;
}

export interface DefaulterNoticeLineView extends DefaulterNoticeLine {
  loan_no: string;
  product_code: string;
  product_name: string;
  member_no: string;
  member_first_name: string;
  member_last_name: string;
  member_phone: string | null;
}
