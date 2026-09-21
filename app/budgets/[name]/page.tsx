import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAction, currentCanAction } from '@/lib/session';
import { getBudget, listBudgets, budgetMatrix, budgetVsActual, fiscalMonths } from '@/lib/glBudgets';
import { formatDate, today } from '@/lib/format';
import { Page } from '@/components/layout/page';
import { DefinitionList, EmptyState, Pill, TableWrap, Tabs, Toolbar, Spacer, type TabDefinition } from '@/components/ui/primitives';
import { CollapsibleCard } from '@/components/ui/collapsible-card';
import { EditableCard } from '@/components/ui/editable-card';
import { Money } from '@/components/ui/money';
import { DocumentActionsMenu } from '@/components/ui/document-actions';
import { QuerySelect } from '@/app/finance/financial-reports/forms';
import { EditBudgetForm, DeleteBudgetButton, CopyIntoBudgetButton, BudgetGrid } from '../budget-actions';

const TABS: TabDefinition[] = [{ key: 'matrix', label: 'Budget by month' }, { key: 'actual', label: 'Budget vs actual' }];

export default async function BudgetCardPage({ params, searchParams }: {
  params: Promise<{ name: string }>;
  searchParams: Promise<{ year?: string; tab?: string; scope?: string }>;
}) {
  const user = await requireAction('GL_BUDGETS_READ');
  const { name: raw } = await params;
  const name = decodeURIComponent(raw);
  const { year, tab: tabRaw, scope } = await searchParams;
  const budget = await getBudget(name);
  if (!budget) notFound();
  const tab = tabRaw === 'actual' ? 'actual' : 'matrix';
  const anchor = /^\d{4}$/.test(year ?? '') ? `${year}-12-31` : today();
  const fy = await fiscalMonths(anchor);
  // The year picker lists the fiscal years around now; a fiscal year is named by the calendar year it starts in.
  const thisStart = Number((await fiscalMonths(today())).start.slice(0, 4));
  const years = [thisStart + 1, thisStart, thisStart - 1, thisStart - 2].map((y) => ({ value: String(y), label: `Fiscal year from ${y}${fy.start.slice(4, 7)}` }));
  const [canManage, budgets] = await Promise.all([currentCanAction('GL_BUDGETS_MANAGE'), listBudgets()]);
  const editable = canManage && !budget.blocked;
  const types = scope === 'all' ? (['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const) : (['INCOME', 'EXPENSE'] as const);
  const [matrix, bva] = await Promise.all([
    tab === 'matrix' ? budgetMatrix(name, fy.start, [...types]) : null,
    tab === 'actual' ? budgetVsActual(name, fy.start, fy.end < today() ? fy.end : today()) : null,
  ]);

  return (
    <Page title={`${budget.name} — Budget`} crumb={budget.description ?? 'G/L budget'} user={user}>
      <Toolbar>
        <Link href="/budgets" className="btn ghost sm">← All budgets</Link>
        <QuerySelect param="year" value={String(fy.start.slice(0, 4))} ariaLabel="Fiscal year" options={years} />
        {tab === 'matrix' ? <QuerySelect param="scope" value={scope === 'all' ? 'all' : 'pl'} ariaLabel="Accounts" options={[{ value: 'pl', label: 'Income & expense accounts' }, { value: 'all', label: 'Every posting account' }]} /> : null}
        <Spacer />
        {editable ? <CopyIntoBudgetButton name={budget.name} budgets={budgets.map((b) => b.name)} year={fy.start} className="btn ghost" /> : null}
        {canManage ? <DeleteBudgetButton name={budget.name} className="btn ghost" /> : null}
        <DocumentActionsMenu />
      </Toolbar>

      <EditableCard collapsible title="Budget" sub="Name, description and whether figures may still change" canEdit={canManage} form={<EditBudgetForm budget={budget} />}
        badge={budget.blocked ? <Pill tone="warn">Blocked</Pill> : <Pill tone="ok">Open</Pill>}>
        <DefinitionList items={[
          ['Name', <span className="mono" key="n">{budget.name}</span>],
          ['Description', budget.description ?? '—'],
          ['Covers', budget.first_date ? `${formatDate(budget.first_date)} – ${formatDate(budget.last_date!)}` : 'nothing yet'],
          ['Figures on file', String(budget.entries)],
          ['Used by Financial Reports', 'Add a column with Ledger Entry Type “Budget entries” naming this budget'],
        ]} />
      </EditableCard>

      <Tabs tabs={TABS} active={tab} hrefFor={(k) => `/budgets/${encodeURIComponent(name)}?tab=${k}&year=${fy.start.slice(0, 4)}${scope ? `&scope=${scope}` : ''}`} />

      {matrix ? (
        <CollapsibleCard title={`Fiscal year ${formatDate(matrix.start)} – ${formatDate(matrix.end)}`} sub={editable ? 'Type a figure and leave the cell to save it. Income and expenses are entered as positive amounts.' : 'Read only'}>
          {matrix.rows.length ? <BudgetGrid key={`${matrix.name}-${matrix.start}-${scope ?? ''}`} matrix={matrix} editable={editable} /> : <EmptyState icon="📄" title="No posting accounts of this kind" />}
        </CollapsibleCard>
      ) : null}

      {bva ? (
        <CollapsibleCard title={`Budget vs actual — ${formatDate(bva.from)} to ${formatDate(bva.to)}`} sub="Variance is favourable when positive: income above budget, expenses below it">
          <div className="grid g3 stack-2">
            <DefinitionList items={[['Income — budget', <Money cents={bva.totals.income.budget} key="ib" />], ['Income — actual', <Money cents={bva.totals.income.actual} key="ia" />]]} />
            <DefinitionList items={[['Expenses — budget', <Money cents={bva.totals.expense.budget} key="eb" />], ['Expenses — actual', <Money cents={bva.totals.expense.actual} key="ea" />]]} />
            <DefinitionList items={[['Surplus — budget', <Money cents={bva.totals.surplus.budget} key="sb" />], ['Surplus — actual', <b key="sa" className={bva.totals.surplus.actual < bva.totals.surplus.budget ? 'neg' : undefined}><Money cents={bva.totals.surplus.actual} /></b>]]} />
          </div>
          {bva.rows.length ? (
            <TableWrap>
              <thead><tr><th>Account</th><th>Type</th><th className="num">Budget</th><th className="num">Actual</th><th className="num">Variance</th><th className="num">%</th></tr></thead>
              <tbody>
                {bva.rows.map((r) => (
                  <tr key={r.code}>
                    <td><span className="mono">{r.code}</span> {r.name}</td><td>{r.type === 'INCOME' ? 'Income' : 'Expense'}</td>
                    <td className="num"><Money cents={r.budget} /></td><td className="num"><Money cents={r.actual} /></td>
                    <td className={`num ${r.variance < 0 ? 'neg' : ''}`}><Money cents={r.variance} /></td>
                    <td className="num">{r.variance_pct == null ? '—' : `${r.variance_pct.toFixed(1)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : <EmptyState icon="📄" title="Nothing budgeted or posted in this period" />}
        </CollapsibleCard>
      ) : null}
    </Page>
  );
}
