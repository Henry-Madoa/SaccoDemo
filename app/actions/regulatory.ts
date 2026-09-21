'use server';

import { revalidatePath } from 'next/cache';
import { requireAction } from '@/lib/session';
import { actionResult } from '@/lib/errors';
import { createRegulatoryConfig, deleteRegulatoryConfig, type RegulatoryConfigInput } from '@/lib/regulatory';
import type { ActionResult, FormValues } from '@/lib/types';

const revalidate = () => { for (const p of ['/admin/pool/credit/regulatory', '/credit-reports', '/reports']) revalidatePath(p); };

const NUMERIC = [
  'performing_max_days', 'watch_max_days', 'substandard_max_days', 'doubtful_max_days',
  'performing_rate', 'watch_rate', 'substandard_rate', 'doubtful_rate', 'loss_rate',
  'core_capital_to_assets_min', 'institutional_capital_to_assets_min', 'core_capital_to_deposits_min', 'liquidity_min',
  'external_borrowing_to_assets_max', 'single_borrower_to_core_capital_max', 'insider_lending_to_core_capital_max',
] as const;

export async function createRegulatoryConfigRequest(values: FormValues): Promise<ActionResult<{ id: number }>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_POOL_REGULATORY_MANAGE');
    const input: RegulatoryConfigInput = { effective_from: String(values.effective_from || ''), description: values.description ? String(values.description) : null };
    for (const k of NUMERIC) if (values[k] !== undefined && values[k] !== '') (input as Record<string, unknown>)[k] = Number(values[k]);
    const res = await createRegulatoryConfig(input, user);
    revalidate();
    return res;
  });
}

export async function deleteRegulatoryConfigRequest(id: number): Promise<ActionResult<{ deleted: true }>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_POOL_REGULATORY_MANAGE');
    await deleteRegulatoryConfig(id, user);
    revalidate();
    return { deleted: true };
  });
}
