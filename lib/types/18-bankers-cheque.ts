/* bankers cheque — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, IsoDateTime } from '../types.ts';

/* ------------------------------------------------------- bankers cheque */

export type ChequeTypeKind = 'BANKERS' | 'EXTERNAL';

/** AL "Cheque Types" (Tab52204122). BANKERS backs lib/bankersCheques.ts; EXTERNAL backs
 *  lib/chequeDeposits.ts (clearing / bouncing / express charges + maturity period). */
export interface ChequeType {
  id: number;
  code: string;
  type: ChequeTypeKind;
  description: string;
  maximum_amount: Cents;
  clearing_gl_account_id: number;
  clearing_charge_id: number | null;
  bouncing_charge_id: number | null;
  express_charge_id: number | null;
  in_house: boolean;
  maturity_days: number;
  status: 'ACTIVE' | 'INACTIVE';
  created_at: IsoDateTime | null;
  created_by: string | null;
}

export interface ChequeTypeWithDetail extends ChequeType {
  clearing_gl_account_code: string;
  clearing_gl_account_name: string;
  clearing_charge_code: string | null;
  bouncing_charge_code: string | null;
  express_charge_code: string | null;
  cheques_issued: number;
}
