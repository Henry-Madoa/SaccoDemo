/* reports — split out of lib/types.ts; import from '@/lib/types', never from here directly. */
import type { Cents, Classification, IsoDate, IsoDateTime, SavingsCategory, TxnWithMember } from '../types.ts';

/* ---------------------------------------------------------------- reports */

export interface DashboardData {
  members: { total: number; active: number; dormant: number };
  loans: {
    total: number; pending: number; approved: number; active: number;
    portfolio: Cents; arrears: Cents;
  };
  deposits: { category: SavingsCategory; name: string; total: Cents; accounts: number }[];
  totalDeposits: Cents;
  shareCapital: Cents;
  cash: Cents;
  loanPortfolio: Cents;
  income: Cents;
  expense: Cents;
  surplus: Cents;
  par: { classification: Classification; loans: number; balance: Cents }[];
  monthly: { month: string; deposits: Cents; withdrawals: Cents; disbursements: Cents }[];
  pendingApprovals: number;
  recentTxns: TxnWithMember[];
}

export interface ReportLine {
  code: string;
  name: string;
  amount: Cents;
}

export interface BalanceSheet {
  assets: ReportLine[];
  liabilities: ReportLine[];
  equity: ReportLine[];
  surplus: Cents;
  totals: { assets: Cents; liabilities: Cents; equity: Cents; equityAndLiabilities: Cents };
  balanced: boolean;
}

export interface IncomeStatement {
  income: ReportLine[];
  expense: ReportLine[];
  totalIncome: Cents;
  totalExpense: Cents;
  surplus: Cents;
  from?: string;
  to?: string;
}

/** One version of the regulator's rules, in force from `effective_from` (lib/regulatory.ts). */
export interface RegulatoryConfig {
  id: number;
  effective_from: IsoDate;
  description: string | null;
  performing_max_days: number;
  watch_max_days: number;
  substandard_max_days: number;
  doubtful_max_days: number;
  performing_rate: number;
  watch_rate: number;
  substandard_rate: number;
  doubtful_rate: number;
  loss_rate: number;
  core_capital_to_assets_min: number;
  institutional_capital_to_assets_min: number;
  core_capital_to_deposits_min: number;
  liquidity_min: number;
  external_borrowing_to_assets_max: number;
  single_borrower_to_core_capital_max: number;
  insider_lending_to_core_capital_max: number;
  created_at: IsoDateTime;
  created_by: string | null;
}

export interface ParRow {
  classification: Classification;
  loans: number;
  balance: Cents;
  arrears: Cents;
  provision_rate: number;
  provision: Cents;
}

export interface PortfolioAtRisk {
  rows: ParRow[];
  total: Cents;
  atRisk: Cents;
  parPct: number;
  totalProvision: Cents;
}
