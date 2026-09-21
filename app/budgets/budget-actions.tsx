'use client';

import { Fragment, useState } from 'react';
import { FormModal } from '@/components/ui/form-modal';
import { useEditableCard } from '@/components/ui/editable-card';
import { Field } from '@/components/ui/field';
import { useRunAction } from '@/components/ui/run-action';
import { useToast } from '@/components/ui/toast';
import { useFormat } from '@/components/ui/format-provider';
import { createBudgetRequest, updateBudgetRequest, deleteBudgetRequest, setBudgetCellRequest, copyBudgetRequest } from '@/app/actions/budgets';
import type { BudgetMatrix, GlBudgetNameView } from '@/lib/glBudgets';

export function NewBudgetButton({ className = 'btn' }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>New budget</button>
      {open ? (
        <FormModal title="New budget" onClose={() => setOpen(false)} onSubmit={createBudgetRequest} submitLabel="Create" successTitle="Budget created"
          redirectTo={(d) => `/budgets/${encodeURIComponent(d.name)}`}>
          <Field name="name" label="Name" required uppercase placeholder="e.g. FY2027" hint="Up to 30 characters; it is how Financial Report columns refer to the budget" />
          <Field name="description" label="Description" placeholder="e.g. Board-approved budget for the 2027 financial year" />
        </FormModal>
      ) : null}
    </>
  );
}

export function EditBudgetForm({ budget }: { budget: GlBudgetNameView }) {
  const { close } = useEditableCard();
  return (
    <FormModal inline title={`Edit ${budget.name}`} onClose={close} onSubmit={(v) => updateBudgetRequest(budget.name, v)} submitLabel="Save changes" successTitle="Budget updated">
      <Field name="description" label="Description" defaultValue={budget.description ?? ''} />
      <Field name="blocked" label="Blocked — figures cannot be changed" type="checkbox" defaultValue={budget.blocked ? 1 : 0} />
    </FormModal>
  );
}

export function DeleteBudgetButton({ name, className = 'btn sm ghost' }: { name: string; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => deleteBudgetRequest(name), { confirm: { title: `Delete budget ${name}?`, message: 'Every figure in it is removed.', confirmLabel: 'Delete', danger: true }, successTitle: 'Budget deleted', redirectTo: '/budgets' })}>
      {busy ? 'Working…' : 'Delete'}
    </button>
  );
}

/** `year` is the fiscal year's first day (YYYY-MM-DD), as the matrix reports it. */
export function CopyIntoBudgetButton({ name, budgets, year, className = 'btn sm ghost' }: { name: string; budgets: string[]; year: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const others = budgets.filter((b) => b !== name);
  const thisYear = Number(year.slice(0, 4));
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>Fill from…</button>
      {open ? (
        <FormModal title={`Fill ${name} — ${year.slice(0, 4)} fiscal year`} onClose={() => setOpen(false)} onSubmit={(v) => copyBudgetRequest(name, { ...v, year })}
          submitLabel="Fill" successTitle="Budget filled" successDetail={(d) => `${d.entries} month figure(s) written — what the year had before was replaced`}>
          <Field name="source" label="Take figures from" type="select" required
            options={[
              { value: '', label: 'Select…' },
              ...[thisYear - 1, thisYear - 2].map((y) => ({ value: `ACTUALS:${y}${year.slice(4, 7)}-01`, label: `Actual results of the fiscal year starting ${y}${year.slice(4, 7)}` })),
              ...others.map((b) => ({ value: b, label: `Budget ${b} (same fiscal year)` })),
            ]} />
          <Field name="factor" label="Multiply by" type="number" step="0.01" min={0.01} defaultValue={1} required hint="1 = as is · 1.1 = plus 10% · 0.95 = less 5%" />
        </FormModal>
      ) : null}
    </>
  );
}

/** The budget matrix: accounts down, the fiscal year's months across; a cell saves when you leave it. */
export function BudgetGrid({ matrix, editable }: { matrix: BudgetMatrix; editable: boolean }) {
  const toast = useToast();
  const { cur } = useFormat();
  const [values, setValues] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = {};
    for (const r of matrix.rows) for (const m of matrix.months) v[`${r.account_id}|${m}`] = r.cells[m] ? (r.cells[m] / 100).toFixed(2) : '';
    return v;
  });
  const [saving, setSaving] = useState<string | null>(null);
  const save = async (accountId: number, month: string) => {
    const key = `${accountId}|${month}`;
    const typed = values[key] ?? '';
    const before = matrix.rows.find((r) => r.account_id === accountId)?.cells[month] ?? 0;
    const cents = Math.round(Number(typed.replace(/,/g, '') || 0) * 100);
    if (cents === before) return;
    setSaving(key);
    try {
      const res = await setBudgetCellRequest(matrix.name, accountId, month, cents / 100);
      if (!res.ok) { toast('Not saved', res.error, 'err'); setValues((v) => ({ ...v, [key]: before ? (before / 100).toFixed(2) : '' })); }
    } finally { setSaving(null); }
  };
  const rowTotal = (accountId: number) => matrix.months.reduce((s, m) => s + Math.round(Number((values[`${accountId}|${m}`] ?? '').replace(/,/g, '') || 0) * 100), 0);
  const colTotal = (m: string) => matrix.rows.reduce((s, r) => s + Math.round(Number((values[`${r.account_id}|${m}`] ?? '').replace(/,/g, '') || 0) * 100), 0);
  const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  let lastType = '';
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="budget-grid">
        <thead>
          <tr><th style={{ position: 'sticky', left: 0, background: 'var(--surface)' }}>Account</th>{matrix.months.map((m) => <th key={m} className="num">{monthLabel(m)}</th>)}<th className="num">Year</th></tr>
        </thead>
        <tbody>
          {matrix.rows.map((r) => {
            const header = r.type !== lastType ? <tr key={`h-${r.type}`}><td colSpan={matrix.months.length + 2}><b>{r.type === 'INCOME' ? 'Income' : r.type === 'EXPENSE' ? 'Expenses' : r.type}</b></td></tr> : null;
            lastType = r.type;
            return (
              <Fragment key={r.account_id}>
                {header}
                <tr>
                  <td style={{ position: 'sticky', left: 0, background: 'var(--surface)', whiteSpace: 'nowrap' }}><span className="mono">{r.code}</span> {r.name}</td>
                  {matrix.months.map((m) => {
                    const key = `${r.account_id}|${m}`;
                    return (
                      <td key={m} className="num">
                        {editable ? (
                          <input type="text" inputMode="decimal" value={values[key] ?? ''} aria-label={`${r.code} ${m}`} style={{ width: 92, textAlign: 'right', opacity: saving === key ? 0.5 : 1 }}
                            onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} onBlur={() => save(r.account_id, m)}
                            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                        ) : (r.cells[m] ? cur(r.cells[m]) : '')}
                      </td>
                    );
                  })}
                  <td className="num"><b>{cur(rowTotal(r.account_id))}</b></td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
        <tfoot>
          <tr><th style={{ position: 'sticky', left: 0, background: 'var(--surface)' }}>Total</th>{matrix.months.map((m) => <th key={m} className="num">{cur(colTotal(m))}</th>)}<th className="num">{cur(matrix.months.reduce((s, m) => s + colTotal(m), 0))}</th></tr>
        </tfoot>
      </table>
    </div>
  );
}
