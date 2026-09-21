/* economic sectors — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, IsoDateTime } from '../types.ts';

/* -------------------------------------------------------- economic sectors */

/** AL Tab52204077 "Economic Sectors". */
export interface EconomicSector {
  code: string;
  name: string;
  created_at: IsoDateTime | null;
  created_by: string | null;
}
export interface EconomicSubsector {
  id: number;
  sector_code: string;
  code: string;
  name: string;
}
export interface EconomicSubsubsector {
  id: number;
  sector_code: string;
  subsector_code: string;
  code: string;
  description: string;
}

export interface EconomicSectorTree extends EconomicSector {
  subsectors: (EconomicSubsector & { subsubsectors: EconomicSubsubsector[] })[];
  loans: number;
}

/** One line of the SASRA Sectorial Lending Return (AL Rep52204034). */
export interface SectorialLendingRow {
  sector_code: string | null;
  sector_name: string;
  sub_sector_code: string | null;
  sub_sector_name: string;
  sub_subsector_code: string | null;
  sub_subsector_name: string;
  /** Loans currently DISBURSED classified here. */
  loans: number;
  /** Principal advanced in the period (new lending). */
  disbursed: Cents;
  /** Principal recovered in the period. */
  repaid: Cents;
  /** disbursed − repaid — AL's "Net Change-Principal". */
  net_change: Cents;
  /** Current outstanding principal balance. */
  outstanding: Cents;
}
