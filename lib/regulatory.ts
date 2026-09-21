/*
 * Regulatory settings — versioned, effective from a date.
 *
 * The regulator's rules for a deposit-taking SACCO (classification bands, provision rates, the
 * prudential ratios and lending limits) change by circular, and a return for last March must be
 * reproducible under last March's rules. So the rules are rows in `regulatory_config`, one per
 * effective date, and every consumer asks `regulatoryConfigAt(date)` for the version in force:
 *   - lib/loanService.ts runArrearsAging   — which class a loan's days in arrears put it in
 *   - lib/reports.ts getPortfolioAtRisk    — provision per class (and so lib/loanProvisioning.ts)
 *   - lib/creditReports.ts                 — the returns and their limits
 * Version 1 is seeded with the values the code carried as constants before, so migrating changes
 * nothing; a new version is added from Admin Centre → Setup Pool → Credit → Regulatory Settings.
 */
import { one, all, run, audit } from './db.ts';
import { AppError } from './errors.ts';
import { today } from './format.ts';
import type { Actor, Classification, IsoDate, RegulatoryConfig } from './types.ts';

/** The rules as they were hard-coded before versioning — the fallback when the table is empty. */
export const DEFAULT_REGULATORY: Omit<RegulatoryConfig, 'id' | 'effective_from' | 'description' | 'created_at' | 'created_by'> = {
  performing_max_days: 30, watch_max_days: 180, substandard_max_days: 360, doubtful_max_days: 540,
  performing_rate: 0, watch_rate: 5, substandard_rate: 25, doubtful_rate: 50, loss_rate: 100,
  core_capital_to_assets_min: 10, institutional_capital_to_assets_min: 8, core_capital_to_deposits_min: 8,
  liquidity_min: 15, external_borrowing_to_assets_max: 25, single_borrower_to_core_capital_max: 10, insider_lending_to_core_capital_max: 10,
};

const fallback = (): RegulatoryConfig => ({ id: 0, effective_from: '2000-01-01', description: 'Built-in defaults (no version on file)', created_at: '', created_by: null, ...DEFAULT_REGULATORY });

/** The version in force on `date` (today by default): the latest whose effective_from is not after it. */
export async function regulatoryConfigAt(date: IsoDate = today()): Promise<RegulatoryConfig> {
  const row = await one<RegulatoryConfig>('SELECT * FROM regulatory_config WHERE effective_from <= ? ORDER BY effective_from DESC LIMIT 1', date);
  return row ?? (await one<RegulatoryConfig>('SELECT * FROM regulatory_config ORDER BY effective_from ASC LIMIT 1')) ?? fallback();
}

export const listRegulatoryConfigs = (): Promise<RegulatoryConfig[]> => all<RegulatoryConfig>('SELECT * FROM regulatory_config ORDER BY effective_from DESC');

/** Days in arrears → class, under a given version. */
export function classifyUnder(days: number, cfg: RegulatoryConfig): Classification {
  if (days <= cfg.performing_max_days) return 'PERFORMING';
  if (days <= cfg.watch_max_days) return 'WATCH';
  if (days <= cfg.substandard_max_days) return 'SUBSTANDARD';
  if (days <= cfg.doubtful_max_days) return 'DOUBTFUL';
  return 'LOSS';
}

/** Provision rate for a class as a fraction (0.25 for 25%). */
export function provisionRateUnder(cls: Classification, cfg: RegulatoryConfig): number {
  const pct = { PERFORMING: cfg.performing_rate, WATCH: cfg.watch_rate, SUBSTANDARD: cfg.substandard_rate, DOUBTFUL: cfg.doubtful_rate, LOSS: cfg.loss_rate }[cls];
  return Math.max(0, Number(pct) || 0) / 100;
}

/** The day range a class covers, for the band tables ("31–180 days"). */
export function bandLabelUnder(cls: Classification, cfg: RegulatoryConfig): string {
  switch (cls) {
    case 'PERFORMING': return `0–${cfg.performing_max_days} days`;
    case 'WATCH': return `${cfg.performing_max_days + 1}–${cfg.watch_max_days} days`;
    case 'SUBSTANDARD': return `${cfg.watch_max_days + 1}–${cfg.substandard_max_days} days`;
    case 'DOUBTFUL': return `${cfg.substandard_max_days + 1}–${cfg.doubtful_max_days} days`;
    default: return `over ${cfg.doubtful_max_days} days`;
  }
}

export type RegulatoryConfigInput = Partial<Omit<RegulatoryConfig, 'id' | 'created_at' | 'created_by'>> & { effective_from: IsoDate };

function validate(input: RegulatoryConfigInput): void {
  if (!input.effective_from) throw new AppError('An effective date is required', 'VALIDATION');
  const days = [input.performing_max_days, input.watch_max_days, input.substandard_max_days, input.doubtful_max_days].map((d) => Number(d));
  if (days.some((d) => !Number.isInteger(d) || d < 0)) throw new AppError('Band limits must be whole numbers of days', 'VALIDATION');
  if (!(days[0] < days[1] && days[1] < days[2] && days[2] < days[3])) throw new AppError('Bands must rise: performing < watch < substandard < doubtful', 'VALIDATION');
  for (const k of ['performing_rate', 'watch_rate', 'substandard_rate', 'doubtful_rate', 'loss_rate', 'core_capital_to_assets_min', 'institutional_capital_to_assets_min',
    'core_capital_to_deposits_min', 'liquidity_min', 'external_borrowing_to_assets_max', 'single_borrower_to_core_capital_max', 'insider_lending_to_core_capital_max'] as const) {
    const v = Number(input[k]);
    if (!Number.isFinite(v) || v < 0 || v > 100) throw new AppError(`${k.replace(/_/g, ' ')} must be between 0 and 100`, 'VALIDATION');
  }
}

/** A new version. An existing version on the same date is replaced only while it is still in the future. */
export async function createRegulatoryConfig(input: RegulatoryConfigInput, user: Actor): Promise<{ id: number }> {
  const merged = { ...DEFAULT_REGULATORY, ...input };
  validate(merged);
  const existing = await one<{ id: number }>('SELECT id FROM regulatory_config WHERE effective_from = ?', merged.effective_from);
  if (existing) {
    if (merged.effective_from <= today()) throw new AppError('A version already applies from that date — pick a later effective date for the change', 'DUPLICATE');
    await run('DELETE FROM regulatory_config WHERE id = ?', existing.id);
  }
  const cols = Object.keys(DEFAULT_REGULATORY) as (keyof typeof DEFAULT_REGULATORY)[];
  const ins = await run(
    `INSERT INTO regulatory_config (effective_from, description, ${cols.join(', ')}, created_at, created_by) VALUES (?,?,${cols.map(() => '?').join(',')},?,?)`,
    merged.effective_from, merged.description?.trim() || null, ...cols.map((c) => Number(merged[c])), new Date().toISOString(), user.username,
  );
  const id = Number(ins.lastInsertRowid);
  await audit(user, 'REGULATORY_CONFIG_CREATE', 'regulatory_config', id, { effective_from: merged.effective_from });
  return { id };
}

/** Only a version that has not yet taken effect can be withdrawn. */
export async function deleteRegulatoryConfig(id: number, user: Actor): Promise<void> {
  const row = await one<RegulatoryConfig>('SELECT * FROM regulatory_config WHERE id = ?', id);
  if (!row) throw new AppError('Version not found', 'NOT_FOUND');
  if (row.effective_from <= today()) throw new AppError('A version already in force cannot be removed — add a later version instead', 'VALIDATION');
  await run('DELETE FROM regulatory_config WHERE id = ?', id);
  await audit(user, 'REGULATORY_CONFIG_DELETE', 'regulatory_config', id, { effective_from: row.effective_from });
}

