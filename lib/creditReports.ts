/*
 * Credit and regulatory reports — the returns a deposit-taking SACCO files and the internal
 * views behind them, all read under the regulatory settings in force on the report date
 * (lib/regulatory.ts):
 *
 *   Delinquency     every disbursed loan in arrears, banded by the classification days, with the
 *                   provision each carries — the arrears ageing behind the risk classification
 *   Portfolio       the loan book by product: count, disbursed, outstanding, at risk, provision
 *   Exposure        the largest borrowers (all their loans together) against the single-borrower
 *                   limit, and insider (staff) lending against its limit
 *   Prudential      capital, liquidity and borrowing ratios from the trial balance against the
 *                   minimums/maximums — each G/L account counts by its prudential_class, or by
 *                   what it is when untagged (equity = core capital, bank/cash = liquid,
 *                   member deposit control = deposits)
 */
import { all } from './db.ts';
import { getTrialBalance } from './gl.ts';
import { CLASSIFICATION_ORDER } from './loans.ts';
import { regulatoryConfigAt, provisionRateUnder, bandLabelUnder } from './regulatory.ts';
import { today } from './format.ts';
import type { Cents, Classification, IsoDate, PrudentialClass, RegulatoryConfig } from './types.ts';

/* ------------------------------------------------------------------ delinquency */

export interface DelinquentLoan {
  id: number; loan_no: string; member_id: number; member_no: string; member_name: string; product_name: string; disbursed_date: IsoDate | null;
  principal: Cents; principal_balance: Cents; interest_balance: Cents; penalty_balance: Cents; arrears_amount: Cents; days_in_arrears: number;
  classification: Classification; provision: Cents; phone: string | null;
}
export interface DelinquencyBand { classification: Classification; label: string; rate: number; loans: number; outstanding: Cents; arrears: Cents; provision: Cents }
export interface DelinquencyReport { asOf: IsoDate; config: RegulatoryConfig; bands: DelinquencyBand[]; loans: DelinquentLoan[]; totals: { loans: number; outstanding: Cents; arrears: Cents; provision: Cents } }

export async function delinquencyReport({ productId = null, minClass = 'WATCH' }: { productId?: number | null; minClass?: Classification } = {}): Promise<DelinquencyReport> {
  const asOf = today();
  const config = await regulatoryConfigAt(asOf);
  const from = CLASSIFICATION_ORDER.indexOf(minClass);
  const classes = CLASSIFICATION_ORDER.slice(Math.max(from, 0));
  const rows = await all<Omit<DelinquentLoan, 'provision'>>(
    `SELECT l.id, l.loan_no, l.member_id, m.member_no, m.first_name || ' ' || m.last_name AS member_name, m.phone, p.name AS product_name, l.disbursed_date,
            l.principal, l.principal_balance, l.interest_balance, l.penalty_balance, l.arrears_amount, l.days_in_arrears, l.classification
     FROM loan l JOIN member m ON m.id = l.member_id JOIN loan_product p ON p.id = l.product_id
     WHERE l.status = 'DISBURSED' AND l.classification = ANY(@classes) ${productId ? 'AND l.product_id = @product' : ''}
     ORDER BY l.days_in_arrears DESC, l.arrears_amount DESC`,
    { classes, product: productId },
  );
  const loans: DelinquentLoan[] = rows.map((r) => ({ ...r, provision: Math.round(Number(r.principal_balance) * provisionRateUnder(r.classification, config)) }));
  const bands: DelinquencyBand[] = classes.map((classification) => {
    const inBand = loans.filter((l) => l.classification === classification);
    return {
      classification, label: bandLabelUnder(classification, config), rate: provisionRateUnder(classification, config) * 100,
      loans: inBand.length,
      outstanding: inBand.reduce((s, l) => s + Number(l.principal_balance), 0),
      arrears: inBand.reduce((s, l) => s + Number(l.arrears_amount), 0),
      provision: inBand.reduce((s, l) => s + l.provision, 0),
    };
  });
  return {
    asOf, config, bands, loans,
    totals: { loans: loans.length, outstanding: bands.reduce((s, b) => s + b.outstanding, 0), arrears: bands.reduce((s, b) => s + b.arrears, 0), provision: bands.reduce((s, b) => s + b.provision, 0) },
  };
}

/* ------------------------------------------------------------------ portfolio */

export interface PortfolioProductRow {
  product_id: number; product_code: string; product_name: string; loans: number; borrowers: number; disbursed: Cents; outstanding: Cents; interest_balance: Cents;
  at_risk: Cents; par_pct: number; provision: Cents; avg_rate: number;
}
export interface PortfolioReport { asOf: IsoDate; rows: PortfolioProductRow[]; totals: Omit<PortfolioProductRow, 'product_id' | 'product_code' | 'product_name' | 'avg_rate'> }

export async function portfolioReport(): Promise<PortfolioReport> {
  const asOf = today();
  const config = await regulatoryConfigAt(asOf);
  const raw = await all<{ product_id: number; product_code: string; product_name: string; classification: Classification; loans: number; borrowers: number; disbursed: Cents; outstanding: Cents; interest_balance: Cents; rate_sum: number }>(
    `SELECT p.id AS product_id, p.code AS product_code, p.name AS product_name, l.classification,
            COUNT(*) AS loans, COUNT(DISTINCT l.member_id) AS borrowers, COALESCE(SUM(l.principal), 0) AS disbursed,
            COALESCE(SUM(l.principal_balance), 0) AS outstanding, COALESCE(SUM(l.interest_balance), 0) AS interest_balance, COALESCE(SUM(l.interest_rate), 0) AS rate_sum
     FROM loan l JOIN loan_product p ON p.id = l.product_id
     WHERE l.status = 'DISBURSED' GROUP BY p.id, p.code, p.name, l.classification ORDER BY p.code`,
  );
  const byProduct = new Map<number, PortfolioProductRow & { rate_sum: number; borrower_ids: number }>();
  for (const r of raw) {
    const row = byProduct.get(r.product_id) ?? { product_id: r.product_id, product_code: r.product_code, product_name: r.product_name, loans: 0, borrowers: 0, disbursed: 0, outstanding: 0, interest_balance: 0, at_risk: 0, par_pct: 0, provision: 0, avg_rate: 0, rate_sum: 0, borrower_ids: 0 };
    row.loans += Number(r.loans); row.borrowers += Number(r.borrowers); row.disbursed += Number(r.disbursed); row.outstanding += Number(r.outstanding); row.interest_balance += Number(r.interest_balance);
    row.rate_sum += Number(r.rate_sum);
    if (r.classification !== 'PERFORMING') row.at_risk += Number(r.outstanding);
    row.provision += Math.round(Number(r.outstanding) * provisionRateUnder(r.classification, config));
    byProduct.set(r.product_id, row);
  }
  const rows = [...byProduct.values()].map((r) => ({ ...r, par_pct: r.outstanding ? (r.at_risk / r.outstanding) * 100 : 0, avg_rate: r.loans ? r.rate_sum / r.loans : 0 }));
  const totals = rows.reduce((t, r) => ({ loans: t.loans + r.loans, borrowers: t.borrowers + r.borrowers, disbursed: t.disbursed + r.disbursed, outstanding: t.outstanding + r.outstanding, interest_balance: t.interest_balance + r.interest_balance, at_risk: t.at_risk + r.at_risk, provision: t.provision + r.provision, par_pct: 0 }),
    { loans: 0, borrowers: 0, disbursed: 0, outstanding: 0, interest_balance: 0, at_risk: 0, provision: 0, par_pct: 0 });
  totals.par_pct = totals.outstanding ? (totals.at_risk / totals.outstanding) * 100 : 0;
  return { asOf, rows, totals };
}

/* ------------------------------------------------------------------ prudential base figures */

export interface PrudentialBase {
  totalAssets: Cents; coreCapital: Cents; institutionalCapital: Cents; liquidAssets: Cents; memberDeposits: Cents; externalBorrowing: Cents;
  /** Accounts counted under each head, for the working shown on the return. */
  lines: { cls: PrudentialClass; code: string; name: string; amount: Cents }[];
  untaggedBorrowing: boolean;
}

/** What each account counts as: its tag, or what its type and links say. */
export async function prudentialBase(asOf: IsoDate = today()): Promise<PrudentialBase> {
  const [{ rows }, tags, bankLinked, depositControls] = await Promise.all([
    getTrialBalance({ asOf }),
    all<{ id: number; prudential_class: PrudentialClass | null }>('SELECT id, prudential_class FROM gl_account'),
    all<{ gl_account_id: number }>('SELECT gl_account_id FROM bank_account'),
    all<{ gl_control_id: number }>('SELECT DISTINCT gl_control_id FROM savings_product WHERE gl_control_id IS NOT NULL'),
  ]);
  const tagOf = new Map(tags.map((t) => [t.id, t.prudential_class]));
  const bank = new Set(bankLinked.map((b) => b.gl_account_id));
  const deposit = new Set(depositControls.map((d) => d.gl_control_id));
  const base: PrudentialBase = { totalAssets: 0, coreCapital: 0, institutionalCapital: 0, liquidAssets: 0, memberDeposits: 0, externalBorrowing: 0, lines: [], untaggedBorrowing: true };
  for (const r of rows) {
    const net = Number(r.net);
    if (r.type === 'ASSET') base.totalAssets += net;
    let cls: PrudentialClass | null = tagOf.get(r.id) ?? null;
    if (cls === 'EXCLUDED') continue;
    if (!cls) {
      if (r.type === 'EQUITY') cls = 'CORE_CAPITAL';
      else if (r.type === 'ASSET' && bank.has(r.id)) cls = 'LIQUID_ASSET';
      else if (r.type === 'LIABILITY' && deposit.has(r.id)) cls = 'MEMBER_DEPOSIT';
    }
    if (!cls || net === 0) continue;
    base.lines.push({ cls, code: r.code, name: r.name, amount: net });
    switch (cls) {
      case 'CORE_CAPITAL': base.coreCapital += net; break;
      case 'INSTITUTIONAL_CAPITAL': base.coreCapital += net; base.institutionalCapital += net; break;
      case 'LIQUID_ASSET': base.liquidAssets += net; break;
      case 'MEMBER_DEPOSIT': base.memberDeposits += net; break;
      case 'EXTERNAL_BORROWING': base.externalBorrowing += net; base.untaggedBorrowing = false; break;
    }
  }
  return base;
}

/* ------------------------------------------------------------------ exposure */

export interface ExposureRow { member_id: number; member_no: string; member_name: string; is_staff: boolean; loans: number; outstanding: Cents; pct_of_core_capital: number; over_limit: boolean }
export interface ExposureReport {
  asOf: IsoDate; config: RegulatoryConfig; coreCapital: Cents; singleLimit: Cents; insiderLimit: Cents;
  largest: ExposureRow[]; insiders: ExposureRow[]; insiderTotal: Cents; insiderPct: number; insiderOverLimit: boolean;
}

export async function exposureReport(top = 25): Promise<ExposureReport> {
  const asOf = today();
  const [config, base] = await Promise.all([regulatoryConfigAt(asOf), prudentialBase(asOf)]);
  const coreCapital = base.coreCapital;
  const singleLimit = Math.round(coreCapital * config.single_borrower_to_core_capital_max / 100);
  const insiderLimit = Math.round(coreCapital * config.insider_lending_to_core_capital_max / 100);
  const rows = await all<{ member_id: number; member_no: string; member_name: string; is_staff: boolean; loans: number; outstanding: Cents }>(
    `SELECT m.id AS member_id, m.member_no, m.first_name || ' ' || m.last_name AS member_name,
            EXISTS (SELECT 1 FROM employee e WHERE e.member_id = m.id) AS is_staff,
            COUNT(*) AS loans, COALESCE(SUM(l.principal_balance + l.interest_balance + l.penalty_balance), 0) AS outstanding
     FROM loan l JOIN member m ON m.id = l.member_id
     WHERE l.status = 'DISBURSED' GROUP BY m.id, m.member_no, m.first_name, m.last_name
     ORDER BY outstanding DESC`,
  );
  const shape = (r: typeof rows[number]): ExposureRow => ({
    ...r, loans: Number(r.loans), outstanding: Number(r.outstanding), is_staff: !!r.is_staff,
    pct_of_core_capital: coreCapital ? (Number(r.outstanding) / coreCapital) * 100 : 0,
    over_limit: coreCapital > 0 && Number(r.outstanding) > singleLimit,
  });
  const all_ = rows.map(shape);
  const insiders = all_.filter((r) => r.is_staff);
  const insiderTotal = insiders.reduce((s, r) => s + r.outstanding, 0);
  return {
    asOf, config, coreCapital, singleLimit, insiderLimit,
    largest: all_.slice(0, top), insiders, insiderTotal,
    insiderPct: coreCapital ? (insiderTotal / coreCapital) * 100 : 0, insiderOverLimit: coreCapital > 0 && insiderTotal > insiderLimit,
  };
}

/* ------------------------------------------------------------------ prudential ratios */

export interface PrudentialRatio { key: string; label: string; numerator: Cents; denominator: Cents; value: number | null; limit: number; kind: 'min' | 'max'; ok: boolean | null; note?: string }
export interface PrudentialReport { asOf: IsoDate; config: RegulatoryConfig; base: PrudentialBase; ratios: PrudentialRatio[] }

export async function prudentialReport(asOf: IsoDate = today()): Promise<PrudentialReport> {
  const [config, base] = await Promise.all([regulatoryConfigAt(asOf), prudentialBase(asOf)]);
  const ratio = (key: string, label: string, num: Cents, den: Cents, limit: number, kind: 'min' | 'max', note?: string): PrudentialRatio => {
    const value = den > 0 ? (num / den) * 100 : null;
    return { key, label, numerator: num, denominator: den, value, limit, kind, ok: value == null ? null : kind === 'min' ? value >= limit : value <= limit, note };
  };
  const ratios: PrudentialRatio[] = [
    ratio('core_assets', 'Core capital to total assets', base.coreCapital, base.totalAssets, config.core_capital_to_assets_min, 'min'),
    ratio('inst_assets', 'Institutional capital to total assets', base.institutionalCapital, base.totalAssets, config.institutional_capital_to_assets_min, 'min',
      base.institutionalCapital ? undefined : 'Tag the reserve accounts as Institutional capital on the chart of accounts'),
    ratio('core_deposits', 'Core capital to member deposits', base.coreCapital, base.memberDeposits, config.core_capital_to_deposits_min, 'min'),
    ratio('liquidity', 'Liquid assets to deposits and short-term liabilities', base.liquidAssets, base.memberDeposits, config.liquidity_min, 'min'),
    ratio('borrowing', 'External borrowing to total assets', base.externalBorrowing, base.totalAssets, config.external_borrowing_to_assets_max, 'max',
      base.untaggedBorrowing ? 'No account is tagged as External borrowing — shown as nil' : undefined),
  ];
  return { asOf, config, base, ratios };
}
