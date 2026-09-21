/* members — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, Flag, IsoDate, IsoDateTime, MemberCategoryType } from '../types.ts';

/* ----------------------------------------------------------------- members */

export type MemberStatus = 'NOT PAID UP'|'ACTIVE'|'INACTIVE'|'DORMANT'|'WITHDRAWN'|'DECEASED' ;

export interface Member {
  id: number;
  member_no: string;
  member_type: 'INDIVIDUAL' | 'CORPORATE' | 'GROUP';
  member_category_id: number | null;
  title: string | null;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  identification_no: string | null;
  kra_pin: string | null;
  date_of_birth: IsoDate | null;
  gender: string | null;
  marital_status: string | null;
  phone: string | null;
  email: string | null;
  postal_address: string | null;
  physical_address: string | null;
  county_id: number | null;
  sub_county_id: number | null;
  employer: string | null;
  employment_status: string | null;
  staff_no: string | null;
  /** The formal Employer master record this member is linked to, for checkoff/salary batch
   *  routing — separate from the free-text `employer` column above. See lib/employers.ts. */
  employer_id: number | null;
  status: MemberStatus;
  kyc_verified: Flag;
  join_date: IsoDate | null;
  photo: string | null;
  front_id_image: string | null;
  back_id_image: string | null;
  signature_image: string | null;
  fingerprint1_image: string | null;
  fingerprint2_image: string | null;
  notes: string | null;
  /** Populated only for non-individual member categories (institution, group, joint account). */
  group_name: string | null;
  registration_no: string | null;
  registration_date: IsoDate | null;
  contact_person_name: string | null;
  contact_person_phone: string | null;
  contact_person_email: string | null;
  member_count: number | null;
  global_dimension_1_id: number | null;
  global_dimension_2_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface MemberWithDimensions extends Member {
  county_name: string | null;
  sub_county_name: string | null;
  member_category_name: string | null;
  member_category_type: MemberCategoryType | null;
  global_dimension_1_code: string | null;
  global_dimension_1_name: string | null;
  global_dimension_2_code: string | null;
  global_dimension_2_name: string | null;
  /** The linked Employer master record's name (employer_id), for checkoff/salary batch routing —
   *  separate from the free-text `employer` column. */
  employer_ref_name: string | null;
}

export interface MemberListRow extends MemberWithDimensions {
  total_savings: Cents;
  loan_balance: Cents;
  /** Window-function total — the same on every row of the page. */
  total_count: number;
}

export interface MemberNextOfKin {
  id: number;
  member_id: number;
  name: string;
  relationship: string | null;
  phone: string | null;
  identification_no: string | null;
}
