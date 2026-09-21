/*
 * The assistant's tools — everything it can look up, each tied to the permission the same
 * screen needs. Two gates, both server-side:
 *   1. toolsFor(user) hands the model only the tools the signed-in user may run, so a question
 *      outside their permissions has no tool that could answer it (a CRM officer's model never
 *      sees the trial balance tool at all);
 *   2. runTool() re-checks the permission before running, in case a tool name reaches it any
 *      other way.
 * Every tool is read-only and goes through the same lib/ services the pages use, so the assistant
 * can never see a figure the page would not show. Money is passed to the model already formatted
 * in major units; the model is told never to compute figures itself.
 */
import { z } from 'zod';
import type { Anthropic } from '@anthropic-ai/sdk';
import { canAction, canPage, type ActionKey } from '../permissions.ts';
import { listMembers, getMemberDetail } from '../members.ts';
import { listAccounts, statement } from '../savings.ts';
import { listLoans, getLoanDetail } from '../loanService.ts';
import { trialBalance, accountBalances } from '../accounting.ts';
import { getBalanceSheet, getIncomeStatement, getPortfolioAtRisk } from '../reports.ts';
import { listMyWorkflowTasks } from '../workflow.ts';
import { buildSearchIndex } from '../globalSearch.ts';
import { getOrg } from '../org.ts';
import { formatMoney, formatDate } from '../format.ts';
import { moratoriumTypeLabel } from '../loanMoratoriums.ts';
import { all } from '../db.ts';
import type { FilterCondition } from '../listFilters.ts';
import type { Cents, SessionUser } from '../types.ts';

const money = (c: Cents | null | undefined): string => formatMoney(Number(c ?? 0));
const name = (r: { first_name: string; last_name: string; member_no?: string }): string =>
  `${r.first_name} ${r.last_name}${r.member_no ? ` (${r.member_no})` : ''}`;

export interface AssistantTool<S extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  description: string;
  /** The permission a user needs for this tool to exist for them at all. */
  action: ActionKey;
  schema: S;
  run: (input: z.infer<S>, user: SessionUser) => Promise<unknown>;
}

const tool = <S extends z.ZodTypeAny>(t: AssistantTool<S>): AssistantTool<S> => t;

/* ------------------------------------------------------------------ members */

const findMembers = tool({
  name: 'find_members',
  description: 'Search members by name, member number, national ID or phone. Returns up to 10 matches with status and balances. Use this to resolve who the user means before looking anyone up.',
  action: 'MEMBERS_READ',
  schema: z.object({ query: z.string().min(1).describe('Name, member no., ID number or phone (partial is fine)') }),
  run: async ({ query }) => {
    const { rows } = await listMembers({ search: query, limit: 10 });
    return rows.map((m) => ({
      id: m.id, member_no: m.member_no, name: `${m.first_name} ${m.last_name}`, status: m.status, phone: m.phone,
      total_savings: money(m.total_savings), loan_balance: money(m.loan_balance),
    }));
  },
});

const memberProfile = tool({
  name: 'get_member',
  description: 'A member’s full picture: profile, every savings account with balance, every loan with balances and status, who they guarantee, and their last transactions.',
  action: 'MEMBERS_READ',
  schema: z.object({ member_id: z.number().int().describe('From find_members') }),
  run: async ({ member_id }, user) => {
    const d = await getMemberDetail(member_id);
    if (!d) return { error: 'Member not found' };
    const m = d.member;
    return {
      member: { id: m.id, member_no: m.member_no, name: `${m.first_name} ${m.last_name}`, status: m.status, phone: m.phone, email: m.email, joined: m.created_at?.slice(0, 10) ?? null },
      accounts: canAction(user, 'SAVINGS_READ')
        ? d.accounts.map((a) => ({ id: a.id, account_no: a.account_no, product: a.product_name, status: a.status, balance: money(a.balance), held: money(a.hold_amount) }))
        : 'not permitted',
      loans: canAction(user, 'LOAN_READ')
        ? d.loans.map((l) => ({ id: l.id, loan_no: l.loan_no, product: l.product_name, status: l.status, principal: money(l.principal), principal_balance: money(l.principal_balance), interest_balance: money(l.interest_balance), penalty_balance: money(l.penalty_balance), arrears: money(l.arrears_amount), days_in_arrears: l.days_in_arrears, classification: l.classification, installment: money(l.installment) }))
        : 'not permitted',
      guaranteeing: d.guaranteeing.map((g) => ({ loan_no: g.loan_no, borrower: name(g), loan_status: g.loan_status, amount: money(g.amount) })),
      deposits_for_appraisal: money(d.appraisal.deposits), exposure: money(d.appraisal.exposure),
      recent_transactions: d.transactions.slice(0, 15).map((t) => ({ date: t.value_date, type: t.txn_type, amount: money(t.amount), description: t.description })),
    };
  },
});

/* ------------------------------------------------------------------ savings */

const accountStatement = tool({
  name: 'account_statement',
  description: 'A savings/deposit account’s statement between two dates: opening balance and every entry with its running balance.',
  action: 'SAVINGS_READ',
  schema: z.object({
    account_id: z.number().int().describe('From get_member or find_accounts'),
    from: z.string().optional().describe('YYYY-MM-DD'),
    to: z.string().optional().describe('YYYY-MM-DD'),
  }),
  run: async ({ account_id, from, to }) => {
    const s = await statement(account_id, from, to);
    return {
      account: { account_no: s.account.account_no, product: s.account.product_name, status: s.account.status, balance: money(s.account.balance), held: money(s.account.hold_amount) },
      opening: money(s.opening),
      lines: s.lines.slice(-60).map((t) => ({ date: t.value_date, type: t.txn_type, amount: money(t.amount), balance: money(t.running_balance), description: t.description, document: t.document_no })),
      truncated: s.lines.length > 60 ? `${s.lines.length - 60} earlier lines omitted` : undefined,
    };
  },
});

const findAccounts = tool({
  name: 'find_accounts',
  description: 'Search savings/deposit accounts by account number or member. Returns up to 20 with product, status and balance.',
  action: 'SAVINGS_READ',
  schema: z.object({ query: z.string().min(1) }),
  run: async ({ query }) => (await listAccounts({ search: query })).slice(0, 20).map((a) => ({
    id: a.id, account_no: a.account_no, member: `${a.first_name} ${a.last_name} (${a.member_no})`, product: a.product_name, status: a.status, balance: money(a.balance),
  })),
});

/* ------------------------------------------------------------------ loans */

const findLoans = tool({
  name: 'find_loans',
  description: 'Search loans by loan number, member name or number. Optionally restrict to a status (OPEN, PENDING APPROVAL, APPROVED, DISBURSED, CLOSED, WRITTEN OFF) or classification (PERFORMING, WATCH, SUBSTANDARD, DOUBTFUL, LOSS). Returns up to 20.',
  action: 'LOAN_READ',
  schema: z.object({
    query: z.string().optional(),
    status: z.string().optional(),
    classification: z.string().optional(),
  }),
  run: async ({ query = '', status, classification }) => {
    const filters: FilterCondition[] = [
      ...(status ? [{ field: 'status', operator: '=' as const, value: status }] : []),
      ...(classification ? [{ field: 'classification', operator: '=' as const, value: classification }] : []),
    ];
    const rows = await listLoans({ search: query, filters });
    return rows.slice(0, 20).map((l) => ({
      id: l.id, loan_no: l.loan_no, member: `${l.first_name} ${l.last_name} (${l.member_no})`, product: l.product_name, status: l.status,
      principal: money(l.principal), principal_balance: money(l.principal_balance), arrears: money(l.arrears_amount), days_in_arrears: l.days_in_arrears, classification: l.classification,
    }));
  },
});

const loanDetail = tool({
  name: 'get_loan',
  description: 'One loan in full: terms, balances, arrears and classification, guarantors, the repayment schedule (which instalments are paid, partial or due), reschedules, and recent activity.',
  action: 'LOAN_READ',
  schema: z.object({ loan_id: z.number().int() }),
  run: async ({ loan_id }) => {
    const d = await getLoanDetail(loan_id);
    if (!d) return { error: 'Loan not found' };
    const l = d.loan;
    const reschedules = await all<{ no: string; type: string; posted_at: string | null; new_monthly_installment: Cents }>(
      'SELECT no, type, posted_at, new_monthly_installment FROM loan_moratorium WHERE loan_id = ? AND posted = true ORDER BY posted_at DESC', loan_id,
    );
    return {
      loan: {
        loan_no: l.loan_no, member: `${l.first_name} ${l.last_name} (${l.member_no})`, product: l.product_name, status: l.status,
        principal: money(l.principal), rate_pct_pa: l.interest_rate, method: l.interest_method, term_months: l.term_months, installment: money(l.installment),
        disbursed: l.disbursed_date, first_due: l.first_due_date,
        principal_balance: money(l.principal_balance), interest_balance: money(l.interest_balance), penalty_balance: money(l.penalty_balance),
        arrears: money(l.arrears_amount), days_in_arrears: l.days_in_arrears, classification: l.classification,
        moratorium: l.moratorium_start_date ? `${l.moratorium_start_date} to ${l.moratorium_end_date}` : null, restructured: l.restructured,
      },
      guarantors: d.guarantors.map((g) => ({ member: name(g), amount: money(g.amount), status: g.status })),
      schedule: d.schedule.map((s) => ({ no: s.installment_no, due: s.due_date, principal: money(s.principal_due), interest: money(s.interest_due), paid: money(Number(s.principal_paid) + Number(s.interest_paid)), status: s.status })),
      reschedules: reschedules.map((r) => ({ no: r.no, type: moratoriumTypeLabel(r.type), posted: r.posted_at, new_installment: money(r.new_monthly_installment) })),
      recent_activity: d.transactions.slice(0, 15).map((t) => ({ date: t.value_date, type: t.txn_type, amount: money(t.amount), description: t.description })),
    };
  },
});

const portfolio = tool({
  name: 'loan_portfolio',
  description: 'The loan book at a glance: outstanding principal, count and arrears by risk classification (PERFORMING, WATCH, SUBSTANDARD, DOUBTFUL, LOSS), portfolio-at-risk % and the provision the classification calls for.',
  action: 'LOAN_READ',
  schema: z.object({}),
  run: async () => {
    const p = await getPortfolioAtRisk();
    return {
      by_classification: p.rows.map((r) => ({ classification: r.classification, loans: r.loans, principal: money(r.balance), arrears: money(r.arrears), provision_rate_pct: r.provision_rate * 100, provision: money(r.provision) })),
      total_principal: money(p.total), at_risk: money(p.atRisk), par_pct: p.parPct, total_provision: money(p.totalProvision),
    };
  },
});

/* ------------------------------------------------------------------ finance */

const glBalances = tool({
  name: 'gl_account_balances',
  description: 'Balances of general-ledger accounts by code (e.g. 1010 cash, 2020 FOSA deposits). Pass the codes you need; unknown codes read 0.',
  action: 'GL_READ',
  schema: z.object({ codes: z.array(z.string()).min(1).max(30) }),
  run: async ({ codes }) => {
    const bal = await accountBalances(codes);
    const names = await all<{ code: string; name: string; type: string }>(`SELECT code, name, type FROM gl_account WHERE code IN (${codes.map(() => '?').join(',')})`, ...codes);
    return codes.map((c) => ({ code: c, name: names.find((n) => n.code === c)?.name ?? 'unknown', type: names.find((n) => n.code === c)?.type, balance: money(bal[c]) }));
  },
});

const trialBalanceTool = tool({
  name: 'trial_balance',
  description: 'The trial balance (every postable account with a debit or credit balance), optionally as at a date or for a period. Large — prefer gl_account_balances for a few accounts.',
  action: 'GL_READ',
  schema: z.object({ as_of: z.string().optional().describe('YYYY-MM-DD'), from: z.string().optional().describe('YYYY-MM-DD, for a net-change trial balance') }),
  run: async ({ as_of, from }) => {
    const rows = await trialBalance({ asOf: as_of ?? null, from: from ?? null });
    const active = rows.filter((r) => r.debit_balance || r.credit_balance);
    return {
      rows: active.map((r) => ({ code: r.code, name: r.name, type: r.type, debit: money(r.debit_balance), credit: money(r.credit_balance) })),
      totals: { debit: money(active.reduce((s, r) => s + r.debit_balance, 0)), credit: money(active.reduce((s, r) => s + r.credit_balance, 0)) },
    };
  },
});

const financialStatements = tool({
  name: 'financial_statements',
  description: 'The statement of financial position (balance sheet) as at a date and the statement of comprehensive income (income statement) for a period.',
  action: 'REPORTS_VIEW',
  schema: z.object({ as_of: z.string().optional().describe('Balance sheet date, YYYY-MM-DD; default today'), from: z.string().optional().describe('Income statement start'), to: z.string().optional().describe('Income statement end') }),
  run: async ({ as_of, from, to }) => {
    const [bs, is] = await Promise.all([getBalanceSheet({ asOf: as_of ?? null }), getIncomeStatement({ from, to })]);
    const lines = (ls: { code: string; name: string; amount: Cents }[]) => ls.filter((l) => l.amount).map((l) => ({ code: l.code, name: l.name, amount: money(l.amount) }));
    return {
      financial_position: { as_of: as_of ?? 'today', assets: lines(bs.assets), liabilities: lines(bs.liabilities), equity: lines(bs.equity), surplus: money(bs.surplus), totals: { assets: money(bs.totals.assets), liabilities_and_equity: money(bs.totals.equityAndLiabilities) }, balanced: bs.balanced },
      comprehensive_income: { from: from ?? 'start', to: to ?? 'today', income: lines(is.income), expense: lines(is.expense), total_income: money(is.totalIncome), total_expense: money(is.totalExpense), surplus: money(is.surplus) },
    };
  },
});

/* ------------------------------------------------------------------ the user's own work */

const myApprovals = tool({
  name: 'my_pending_approvals',
  description: 'Documents waiting for the signed-in user’s approval decision.',
  action: 'APPROVALS_VIEW',
  schema: z.object({}),
  run: async (_input, user) => (await listMyWorkflowTasks(user.id, user.username)).filter((t) => t.status === 'PENDING').slice(0, 30).map((t) => ({
    document_type: t.document_type, document: t.entity_id, requested_by: t.requested_by, requested_at: t.requested_at, amount: t.amount != null ? money(t.amount) : null,
  })),
});

const whereIs = tool({
  name: 'find_screen',
  description: 'Where a screen or function lives in this system, for the signed-in user’s own navigation — returns the page name, path and menu trail. Use it for "where do I …" / "how do I open …" questions.',
  action: 'DASHBOARD_VIEW',
  schema: z.object({ query: z.string().min(1) }),
  run: async ({ query }, user) => {
    const q = query.toLowerCase();
    return buildSearchIndex(user)
      .filter((e) => `${e.label} ${e.trail} ${e.keywords ?? ''}`.toLowerCase().includes(q))
      .slice(0, 8).map((e) => ({ screen: e.label, path: e.path, menu: e.trail }));
  },
});

const societyInfo = tool({
  name: 'society_info',
  description: 'The society’s own details: name, registration, contacts, currency, financial year start.',
  action: 'DASHBOARD_VIEW',
  schema: z.object({}),
  run: async () => {
    const o = await getOrg();
    if (!o) return {};
    return { name: o.name, short_name: o.short_name, registration_no: o.registration_no, sasra_licence_no: o.sasra_licence_no, phone: o.phone_primary, email: o.email, website: o.website, currency: o.currency_code, financial_year_starts: `${o.fy_start_day}/${o.fy_start_month}`, today: formatDate(new Date().toISOString().slice(0, 10)) };
  },
});

export const ALL_TOOLS: AssistantTool[] = [
  findMembers, memberProfile, findAccounts, accountStatement, findLoans, loanDetail, portfolio,
  glBalances, trialBalanceTool, financialStatements, myApprovals, whereIs, societyInfo,
];

/** The tools this user may run — the only ones the model is ever told about. */
export const toolsFor = (user: SessionUser): AssistantTool[] =>
  ALL_TOOLS.filter((t) => canAction(user, t.action) || (t.action === 'DASHBOARD_VIEW' && canPage(user, 'DASHBOARD')));

/** What the user can and cannot ask about, in words, for the system prompt. */
export function scopeFor(user: SessionUser): { can: string[]; cannot: string[] } {
  const areas: { label: string; action: ActionKey }[] = [
    { label: 'members and their profiles', action: 'MEMBERS_READ' },
    { label: 'savings and deposit accounts and statements', action: 'SAVINGS_READ' },
    { label: 'loans, arrears, schedules and the loan portfolio', action: 'LOAN_READ' },
    { label: 'the general ledger and account balances', action: 'GL_READ' },
    { label: 'financial statements', action: 'REPORTS_VIEW' },
    { label: 'their own pending approvals', action: 'APPROVALS_VIEW' },
  ];
  return {
    can: areas.filter((a) => canAction(user, a.action)).map((a) => a.label),
    cannot: areas.filter((a) => !canAction(user, a.action)).map((a) => a.label),
  };
}

/** The tool definitions in the API's shape, from the zod schemas. Not `strict`: several tools
 *  have optional inputs, which strict mode's all-properties-required rule cannot express — the
 *  zod parse in runTool() is the validation that counts. */
export function toolDefinitions(tools: AssistantTool[]): Anthropic.Tool[] {
  return tools.map((t) => {
    const { $schema: _schema, ...schema } = z.toJSONSchema(t.schema) as Record<string, unknown>;
    return { name: t.name, description: t.description, input_schema: schema as Anthropic.Tool['input_schema'] };
  });
}

/** Run one tool for this user, permission re-checked, input validated. Never throws — a failure is a result the model can read. */
export async function runTool(tools: AssistantTool[], name: string, input: unknown, user: SessionUser): Promise<{ ok: boolean; content: string }> {
  const t = tools.find((x) => x.name === name);
  if (!t) return { ok: false, content: 'That tool is not available to you.' };
  if (!(canAction(user, t.action) || (t.action === 'DASHBOARD_VIEW' && canPage(user, 'DASHBOARD')))) {
    return { ok: false, content: 'Your role does not carry the permission this needs.' };
  }
  const parsed = t.schema.safeParse(input);
  if (!parsed.success) return { ok: false, content: `Invalid input: ${parsed.error.issues.map((i) => i.message).join('; ')}` };
  try {
    return { ok: true, content: JSON.stringify(await t.run(parsed.data, user)) };
  } catch (e) {
    return { ok: false, content: `Lookup failed: ${(e as Error).message}` };
  }
}
