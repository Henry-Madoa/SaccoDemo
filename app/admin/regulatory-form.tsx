'use client';

import { useState } from 'react';
import { FormModal } from '@/components/ui/form-modal';
import { Field } from '@/components/ui/field';
import { useRunAction } from '@/components/ui/run-action';
import { createRegulatoryConfigRequest, deleteRegulatoryConfigRequest } from '@/app/actions/regulatory';
import type { RegulatoryConfig } from '@/lib/types';

/** "New version" — pre-filled from the version in force so only what changes is typed. */
export function NewRegulatoryVersionButton({ current, className = 'btn' }: { current: RegulatoryConfig; className?: string }) {
  const [open, setOpen] = useState(false);
  const c = current;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>New version</button>
      {open ? (
        <FormModal title="New regulatory settings version" wide onClose={() => setOpen(false)} onSubmit={createRegulatoryConfigRequest}
          submitLabel="Save version" successTitle="Version saved" successDetail={() => 'It applies from its effective date; earlier dates keep the version they had'}>
          <div className="grid g2">
            <Field name="effective_from" label="Effective from" type="date" required hint="A future date replaces any unstarted version on the same date" />
            <Field name="description" label="Description" placeholder="e.g. SASRA circular 2026/04" />
          </div>
          <h4 style={{ margin: '12px 0 4px' }}>Classification bands — last day in arrears of each class</h4>
          <div className="grid g4">
            <Field name="performing_max_days" label="Performing up to" type="number" min={0} defaultValue={c.performing_max_days} required />
            <Field name="watch_max_days" label="Watch up to" type="number" min={0} defaultValue={c.watch_max_days} required />
            <Field name="substandard_max_days" label="Substandard up to" type="number" min={0} defaultValue={c.substandard_max_days} required />
            <Field name="doubtful_max_days" label="Doubtful up to" type="number" min={0} defaultValue={c.doubtful_max_days} required hint="Loss is everything beyond" />
          </div>
          <h4 style={{ margin: '12px 0 4px' }}>Provision rates — % of outstanding principal</h4>
          <div className="grid g4">
            <Field name="performing_rate" label="Performing" type="number" min={0} max={100} step="0.01" defaultValue={c.performing_rate} required />
            <Field name="watch_rate" label="Watch" type="number" min={0} max={100} step="0.01" defaultValue={c.watch_rate} required />
            <Field name="substandard_rate" label="Substandard" type="number" min={0} max={100} step="0.01" defaultValue={c.substandard_rate} required />
            <Field name="doubtful_rate" label="Doubtful" type="number" min={0} max={100} step="0.01" defaultValue={c.doubtful_rate} required />
            <Field name="loss_rate" label="Loss" type="number" min={0} max={100} step="0.01" defaultValue={c.loss_rate} required />
          </div>
          <h4 style={{ margin: '12px 0 4px' }}>Prudential limits — %</h4>
          <div className="grid g4">
            <Field name="core_capital_to_assets_min" label="Core capital / assets ≥" type="number" min={0} max={100} step="0.01" defaultValue={c.core_capital_to_assets_min} required />
            <Field name="institutional_capital_to_assets_min" label="Institutional capital / assets ≥" type="number" min={0} max={100} step="0.01" defaultValue={c.institutional_capital_to_assets_min} required />
            <Field name="core_capital_to_deposits_min" label="Core capital / deposits ≥" type="number" min={0} max={100} step="0.01" defaultValue={c.core_capital_to_deposits_min} required />
            <Field name="liquidity_min" label="Liquidity ≥" type="number" min={0} max={100} step="0.01" defaultValue={c.liquidity_min} required />
            <Field name="external_borrowing_to_assets_max" label="External borrowing / assets ≤" type="number" min={0} max={100} step="0.01" defaultValue={c.external_borrowing_to_assets_max} required />
            <Field name="single_borrower_to_core_capital_max" label="Single borrower / core capital ≤" type="number" min={0} max={100} step="0.01" defaultValue={c.single_borrower_to_core_capital_max} required />
            <Field name="insider_lending_to_core_capital_max" label="Insider lending / core capital ≤" type="number" min={0} max={100} step="0.01" defaultValue={c.insider_lending_to_core_capital_max} required />
          </div>
        </FormModal>
      ) : null}
    </>
  );
}

export function DeleteVersionButton({ id, className = 'btn sm ghost' }: { id: number; className?: string }) {
  const { run, busy } = useRunAction();
  return (
    <button type="button" className={className} disabled={busy}
      onClick={() => run(() => deleteRegulatoryConfigRequest(id), { confirm: { title: 'Withdraw this version?', message: 'Only a version that has not yet taken effect can be withdrawn.', confirmLabel: 'Withdraw', danger: true }, successTitle: 'Version withdrawn' })}>
      {busy ? 'Working…' : 'Withdraw'}
    </button>
  );
}
