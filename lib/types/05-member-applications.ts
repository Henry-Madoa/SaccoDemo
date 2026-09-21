/* member applications — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Flag, IsoDate, IsoDateTime, MemberCategoryType } from '../types.ts';

/* ----------------------------------------------------------- member applications */

/**
 * The workflow state of a staging document — shared vocabulary across whatever
 * document types eventually reuse it, so not every value applies to every one.
 * A member application only ever drives itself through a subset of these.
 */
export type DocumentStatus =
  | 'Open' | 'Pending Approval' | 'Approved' | 'Processed';

/** A staged membership, captured with every field member.createMember() will need once approved. */
export interface MemberApplication {
  no: string;
  member_type: 'INDIVIDUAL' | 'CORPORATE' | 'GROUP';
  member_category_id: number | null;
  title: string | null;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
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
  /** The approval workflow state. Captioned "Status" in the UI. */
  status: DocumentStatus;
  decision_reason: string | null;
  member_id: number | null;
  created_at: IsoDateTime | null;
  created_by: string | null;
  processed_at: IsoDateTime | null;
  processed_by: string | null;
}

export interface MemberApplicationWithDimensions extends MemberApplication {
  county_name: string | null;
  sub_county_name: string | null;
  member_category_name: string | null;
  /** Drives the Basic-information-vs-Group/Corporate-information tab choice on the application card. */
  member_category_type: MemberCategoryType | null;
  /** Set once processed — the member number the application became. */
  member_no: string | null;
  global_dimension_1_code: string | null;
  global_dimension_1_name: string | null;
  global_dimension_2_code: string | null;
  global_dimension_2_name: string | null;
}
