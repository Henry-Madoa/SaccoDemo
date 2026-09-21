'use server';

import { revalidatePath } from 'next/cache';
import { requireAction } from '@/lib/session';
import { actionResult } from '@/lib/errors';
import { createBudget, updateBudget, deleteBudget, setBudgetCell, copyBudget, copyActualsToBudget } from '@/lib/glBudgets';
import type { ActionResult, FormValues } from '@/lib/types';

const revalidate = (name?: string) => {
  revalidatePath('/budgets');
  if (name) revalidatePath(`/budgets/${encodeURIComponent(name)}`);
  revalidatePath('/finance/financial-reports');
};

export async function createBudgetRequest(values: FormValues): Promise<ActionResult<{ name: string }>> {
  return actionResult(async () => {
    const user = await requireAction('GL_BUDGETS_MANAGE');
    const res = await createBudget({ name: String(values.name || ''), description: values.description ? String(values.description) : null }, user);
    revalidate();
    return res;
  });
}

export async function updateBudgetRequest(name: string, values: FormValues): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('GL_BUDGETS_MANAGE');
    await updateBudget(name, { description: values.description ? String(values.description) : null, blocked: !!Number(values.blocked ?? 0) }, user);
    revalidate(name);
    return { updated: true };
  });
}

export async function deleteBudgetRequest(name: string): Promise<ActionResult<{ deleted: true }>> {
  return actionResult(async () => {
    const user = await requireAction('GL_BUDGETS_MANAGE');
    await deleteBudget(name, user);
    revalidate();
    return { deleted: true };
  });
}

/** One matrix cell — `amount` in currency units as typed; stored in cents. */
export async function setBudgetCellRequest(name: string, accountId: number, month: string, amount: number): Promise<ActionResult<{ saved: true }>> {
  return actionResult(async () => {
    const user = await requireAction('GL_BUDGETS_MANAGE');
    await setBudgetCell(name, accountId, month, Math.round(Number(amount) * 100), user);
    revalidate(name);
    return { saved: true };
  });
}

export async function copyBudgetRequest(name: string, values: FormValues): Promise<ActionResult<{ entries: number }>> {
  return actionResult(async () => {
    const user = await requireAction('GL_BUDGETS_MANAGE');
    const factor = Number(values.factor || 1);
    const res = String(values.source || '').startsWith('ACTUALS:')
      ? await copyActualsToBudget(name, String(values.source).slice(8), String(values.year || ''), factor, user)
      : await copyBudget(name, String(values.source || ''), String(values.year || ''), factor, user);
    revalidate(name);
    return res;
  });
}
