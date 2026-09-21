/*
 * G/L budgets — a named budget with an amount per account per month.
 *
 * Amounts are kept in the account's natural direction, the same sign the trial balance's `net`
 * carries (income budgets positive, expense budgets positive), so a budget cell and its actual
 * compare directly and a Financial Report column of Ledger Entry Type "Budget Entries" drops
 * straight into the same formulas as the actuals.
 *
 * The budget matrix (app/budgets) writes one entry per account per month; an amount typed over
 * a month replaces whatever entries that month had. Copy-from-actuals and copy-from-budget with
 * a factor cover the usual "last year plus 10%" starting point.
 */
import { one, all, run, tx, audit } from './db.ts';
import { AppError } from './errors.ts';
import { trialBalance } from './accounting.ts';
import type { Actor, Cents, GlAccountType, IsoDate } from './types.ts';

export interface GlBudgetName { name: string; description: string | null; blocked: boolean; created_at: string; created_by: string | null }
export interface GlBudgetNameView extends GlBudgetName { entries: number; total: Cents; first_date: IsoDate | null; last_date: IsoDate | null }

export const listBudgets = (): Promise<GlBudgetNameView[]> =>
  all<GlBudgetNameView>(
    `SELECT b.*, COUNT(e.id) AS entries, COALESCE(SUM(e.amount), 0) AS total, MIN(e.date) AS first_date, MAX(e.date) AS last_date
     FROM gl_budget_name b LEFT JOIN gl_budget_entry e ON e.budget_name = b.name GROUP BY b.name ORDER BY b.name`,
  );
export const getBudget = (name: string): Promise<GlBudgetNameView | undefined> =>
  one<GlBudgetNameView>(
    `SELECT b.*, COUNT(e.id) AS entries, COALESCE(SUM(e.amount), 0) AS total, MIN(e.date) AS first_date, MAX(e.date) AS last_date
     FROM gl_budget_name b LEFT JOIN gl_budget_entry e ON e.budget_name = b.name WHERE b.name = ? GROUP BY b.name`, name,
  );

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,29}$/;

export async function createBudget(input: { name: string; description?: string | null }, user: Actor): Promise<{ name: string }> {
  const name = input.name.trim().toUpperCase();
  if (!NAME_RE.test(name)) throw new AppError('A budget name is up to 30 letters, digits, spaces, dots, dashes or underscores', 'VALIDATION');
  if (await one('SELECT 1 FROM gl_budget_name WHERE name = ?', name)) throw new AppError('That budget already exists', 'DUPLICATE');
  await run('INSERT INTO gl_budget_name (name, description, created_at, created_by) VALUES (?,?,?,?)', name, input.description?.trim() || null, new Date().toISOString(), user.username);
  await audit(user, 'GL_BUDGET_CREATE', 'gl_budget_name', name, {});
  return { name };
}

export async function updateBudget(name: string, input: { description?: string | null; blocked?: boolean }, user: Actor): Promise<void> {
  const b = await one<GlBudgetName>('SELECT * FROM gl_budget_name WHERE name = ?', name);
  if (!b) throw new AppError('Budget not found', 'NOT_FOUND');
  await run('UPDATE gl_budget_name SET description = ?, blocked = ? WHERE name = ?', input.description?.trim() || null, input.blocked ?? b.blocked, name);
  await audit(user, 'GL_BUDGET_UPDATE', 'gl_budget_name', name, input);
}

export async function deleteBudget(name: string, user: Actor): Promise<void> {
  if (!(await one('SELECT 1 FROM gl_budget_name WHERE name = ?', name))) throw new AppError('Budget not found', 'NOT_FOUND');
  const used = await one('SELECT 1 FROM column_layout WHERE budget_name = ?', name);
  if (used) throw new AppError('A Financial Report column layout reads this budget — point it elsewhere first', 'IN_USE');
  await run('DELETE FROM gl_budget_name WHERE name = ?', name);
  await audit(user, 'GL_BUDGET_DELETE', 'gl_budget_name', name, {});
}

async function assertOpen(name: string): Promise<void> {
  const b = await one<GlBudgetName>('SELECT * FROM gl_budget_name WHERE name = ?', name);
  if (!b) throw new AppError('Budget not found', 'NOT_FOUND');
  if (b.blocked) throw new AppError('This budget is blocked — unblock it to change figures', 'VALIDATION');
}

/* ------------------------------------------------------------------ the matrix */

/** The twelve months of the fiscal year that contains `date`, as YYYY-MM. */
export async function fiscalMonths(date: IsoDate): Promise<{ start: IsoDate; end: IsoDate; months: string[] }> {
  const org = await one<{ fy_start_month: number | null }>('SELECT fy_start_month FROM organisation WHERE id = 1');
  const fyMonth = org?.fy_start_month ?? 1;
  const [y, m] = date.split('-').map(Number);
  const startYear = m >= fyMonth ? y : y - 1;
  const months: string[] = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(Date.UTC(startYear, fyMonth - 1 + i, 1));
    months.push(d.toISOString().slice(0, 7));
  }
  const endD = new Date(Date.UTC(startYear, fyMonth - 1 + 12, 0));
  return { start: `${months[0]}-01`, end: endD.toISOString().slice(0, 10), months };
}

export interface BudgetMatrixRow { account_id: number; code: string; name: string; type: GlAccountType; cells: Record<string, Cents>; total: Cents }
export interface BudgetMatrix { name: string; start: IsoDate; end: IsoDate; months: string[]; rows: BudgetMatrixRow[]; totals: Record<string, Cents>; grand: Cents }

/** Every posting account × the fiscal year's months. `types` narrows the rows (income/expense by default). */
export async function budgetMatrix(name: string, date: IsoDate, types: GlAccountType[] = ['INCOME', 'EXPENSE']): Promise<BudgetMatrix> {
  const fy = await fiscalMonths(date);
  const [accounts, entries] = await Promise.all([
    all<{ id: number; code: string; name: string; type: GlAccountType }>(
      "SELECT id, code, name, type FROM gl_account WHERE is_postable = 1 AND status = 'ACTIVE' AND type = ANY(@types) ORDER BY code", { types },
    ),
    all<{ gl_account_id: number; ym: string; amount: Cents }>(
      `SELECT gl_account_id, substr(date, 1, 7) AS ym, SUM(amount) AS amount FROM gl_budget_entry
       WHERE budget_name = ? AND date >= ? AND date <= ? GROUP BY gl_account_id, substr(date, 1, 7)`, name, fy.start, fy.end,
    ),
  ]);
  const byAccount = new Map<number, Record<string, Cents>>();
  for (const e of entries) {
    const cells = byAccount.get(e.gl_account_id) ?? {};
    cells[e.ym] = (cells[e.ym] ?? 0) + Number(e.amount);
    byAccount.set(e.gl_account_id, cells);
  }
  const totals: Record<string, Cents> = Object.fromEntries(fy.months.map((m) => [m, 0]));
  const rows: BudgetMatrixRow[] = accounts.map((a) => {
    const cells = byAccount.get(a.id) ?? {};
    let total = 0;
    for (const m of fy.months) { const v = cells[m] ?? 0; total += v; totals[m] += v; }
    return { account_id: a.id, code: a.code, name: a.name, type: a.type, cells, total };
  });
  return { name, ...fy, rows, totals, grand: Object.values(totals).reduce((s, v) => s + v, 0) };
}

/** Type an amount over a month: the month's entries for that account are replaced by one. */
export async function setBudgetCell(name: string, accountId: number, month: string, amount: Cents, user: Actor): Promise<void> {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new AppError('Bad month', 'VALIDATION');
  await assertOpen(name);
  const acct = await one<{ id: number }>("SELECT id FROM gl_account WHERE id = ? AND is_postable = 1", accountId);
  if (!acct) throw new AppError('Account not found or not a posting account', 'NOT_FOUND');
  await tx(async () => {
    await run("DELETE FROM gl_budget_entry WHERE budget_name = ? AND gl_account_id = ? AND substr(date, 1, 7) = ?", name, accountId, month);
    if (Math.round(amount) !== 0) {
      await run('INSERT INTO gl_budget_entry (budget_name, gl_account_id, date, amount, created_at, created_by) VALUES (?,?,?,?,?,?)',
        name, accountId, `${month}-01`, Math.round(amount), new Date().toISOString(), user.username);
    }
  });
}

/** Fill a fiscal year from another budget (× factor), replacing what the target had for those months. */
export async function copyBudget(target: string, source: string, date: IsoDate, factor: number, user: Actor): Promise<{ entries: number }> {
  await assertOpen(target);
  if (!(await one('SELECT 1 FROM gl_budget_name WHERE name = ?', source))) throw new AppError('Source budget not found', 'NOT_FOUND');
  if (!(factor > 0)) throw new AppError('The factor must be positive (1 = as is, 1.1 = plus 10%)', 'VALIDATION');
  const fy = await fiscalMonths(date);
  return tx(async () => {
    await run('DELETE FROM gl_budget_entry WHERE budget_name = ? AND date >= ? AND date <= ?', target, fy.start, fy.end);
    const r = await run(
      `INSERT INTO gl_budget_entry (budget_name, gl_account_id, date, amount, description, created_at, created_by)
       SELECT ?, gl_account_id, date, ROUND(amount * ?), description, ?, ? FROM gl_budget_entry WHERE budget_name = ? AND date >= ? AND date <= ? AND ROUND(amount * ?) <> 0`,
      target, factor, new Date().toISOString(), user.username, source, fy.start, fy.end, factor,
    );
    await audit(user, 'GL_BUDGET_COPY', 'gl_budget_name', target, { source, factor, year: fy.start });
    return { entries: Number(r.changes) };
  });
}

/** Fill a fiscal year from the actuals of another year (× factor) — "last year plus 10%". */
export async function copyActualsToBudget(target: string, actualsYearDate: IsoDate, targetYearDate: IsoDate, factor: number, user: Actor): Promise<{ entries: number }> {
  await assertOpen(target);
  if (!(factor > 0)) throw new AppError('The factor must be positive (1 = as is, 1.1 = plus 10%)', 'VALIDATION');
  const from = await fiscalMonths(actualsYearDate);
  const to = await fiscalMonths(targetYearDate);
  return tx(async () => {
    await run('DELETE FROM gl_budget_entry WHERE budget_name = ? AND date >= ? AND date <= ?', target, to.start, to.end);
    let entries = 0;
    const now = new Date().toISOString();
    for (let i = 0; i < 12; i++) {
      const monthStart = `${from.months[i]}-01`;
      const monthEnd = new Date(Date.UTC(Number(from.months[i].slice(0, 4)), Number(from.months[i].slice(5, 7)), 0)).toISOString().slice(0, 10);
      const rows = await trialBalance({ from: monthStart, asOf: monthEnd });
      for (const r of rows) {
        if (r.type !== 'INCOME' && r.type !== 'EXPENSE') continue;
        const amount = Math.round(r.net * factor);
        if (!amount) continue;
        await run('INSERT INTO gl_budget_entry (budget_name, gl_account_id, date, amount, description, created_at, created_by) VALUES (?,?,?,?,?,?,?)',
          target, r.id, `${to.months[i]}-01`, amount, `Actuals ${from.months[i]} × ${factor}`, now, user.username);
        entries++;
      }
    }
    await audit(user, 'GL_BUDGET_COPY_ACTUALS', 'gl_budget_name', target, { factor, from: from.start, to: to.start, entries });
    return { entries };
  });
}

/* ------------------------------------------------------------------ reading */

/** Budget net per account code for a window — the Financial Reports engine's Budget Entries source. */
export async function budgetBalances(name: string, from: IsoDate | null, to: IsoDate | null): Promise<Map<string, Cents>> {
  const rows = await all<{ code: string; amount: Cents }>(
    `SELECT a.code, SUM(e.amount) AS amount FROM gl_budget_entry e JOIN gl_account a ON a.id = e.gl_account_id
     WHERE e.budget_name = @name AND (@from::text IS NULL OR e.date >= @from::text) AND (@to::text IS NULL OR e.date <= @to::text) GROUP BY a.code`,
    { name, from, to },
  );
  return new Map(rows.map((r) => [r.code, Number(r.amount)]));
}

export interface BudgetVsActualRow { account_id: number; code: string; name: string; type: GlAccountType; budget: Cents; actual: Cents; variance: Cents; variance_pct: number | null }
export interface BudgetVsActual { name: string; from: IsoDate; to: IsoDate; rows: BudgetVsActualRow[]; totals: { income: { budget: Cents; actual: Cents }; expense: { budget: Cents; actual: Cents }; surplus: { budget: Cents; actual: Cents } } }

export async function budgetVsActual(name: string, from: IsoDate, to: IsoDate): Promise<BudgetVsActual> {
  const [budget, actuals] = await Promise.all([budgetBalances(name, from, to), trialBalance({ from, asOf: to })]);
  const rows: BudgetVsActualRow[] = actuals
    .filter((r) => r.type === 'INCOME' || r.type === 'EXPENSE')
    .map((r) => {
      const b = budget.get(r.code) ?? 0;
      // Variance reads "good is positive": income over budget, expense under budget.
      const variance = r.type === 'INCOME' ? r.net - b : b - r.net;
      return { account_id: r.id, code: r.code, name: r.name, type: r.type, budget: b, actual: r.net, variance, variance_pct: b ? (variance / Math.abs(b)) * 100 : null };
    })
    .filter((r) => r.budget || r.actual);
  const sum = (t: GlAccountType, k: 'budget' | 'actual') => rows.filter((r) => r.type === t).reduce((s, r) => s + r[k], 0);
  const income = { budget: sum('INCOME', 'budget'), actual: sum('INCOME', 'actual') };
  const expense = { budget: sum('EXPENSE', 'budget'), actual: sum('EXPENSE', 'actual') };
  return { name, from, to, rows, totals: { income, expense, surplus: { budget: income.budget - expense.budget, actual: income.actual - expense.actual } } };
}
