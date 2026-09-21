import { currentCanAction } from '@/lib/session';
import { listRegulatoryConfigs, regulatoryConfigAt, bandLabelUnder } from '@/lib/regulatory';
import { CLASSIFICATION_ORDER } from '@/lib/loans';
import { formatDate, formatDateTime, today } from '@/lib/format';
import { Card, CardHead, DefinitionList, EmptyState, Pill, TableWrap, Toolbar, Spacer } from '@/components/ui/primitives';
import { NewRegulatoryVersionButton, DeleteVersionButton } from './regulatory-form';

/**
 * Admin Centre → Setup Pool → Credit → Regulatory Settings: the version in force today, and every
 * version on file (lib/regulatory.ts). A change is always a new version from a date, never an edit.
 */
export async function RegulatoryTab() {
  const [versions, current, canManage] = await Promise.all([listRegulatoryConfigs(), regulatoryConfigAt(), currentCanAction('ADMIN_POOL_REGULATORY_MANAGE')]);
  const rate = (cls: string) => ({ PERFORMING: current.performing_rate, WATCH: current.watch_rate, SUBSTANDARD: current.substandard_rate, DOUBTFUL: current.doubtful_rate, LOSS: current.loss_rate })[cls] ?? 0;
  return (
    <>
      <Toolbar>
        <Spacer />
        {canManage ? <NewRegulatoryVersionButton current={current} /> : null}
      </Toolbar>
      <Card>
        <CardHead title={`In force today — from ${formatDate(current.effective_from)}`} sub={current.description ?? 'The classification bands, provision rates and prudential limits every ageing run, provisioning run and return reads'} />
        <div className="grid g2">
          <div>
            <h4 style={{ margin: '0 0 6px' }}>Classification & provisioning</h4>
            <TableWrap>
              <thead><tr><th>Class</th><th>Days in arrears</th><th className="num">Provision</th></tr></thead>
              <tbody>
                {CLASSIFICATION_ORDER.map((cls) => (
                  <tr key={cls}><td><Pill status={cls} /></td><td>{bandLabelUnder(cls, current)}</td><td className="num">{rate(cls)}%</td></tr>
                ))}
              </tbody>
            </TableWrap>
          </div>
          <div>
            <h4 style={{ margin: '0 0 6px' }}>Prudential limits</h4>
            <DefinitionList items={[
              ['Core capital / total assets', `≥ ${current.core_capital_to_assets_min}%`],
              ['Institutional capital / total assets', `≥ ${current.institutional_capital_to_assets_min}%`],
              ['Core capital / member deposits', `≥ ${current.core_capital_to_deposits_min}%`],
              ['Liquidity', `≥ ${current.liquidity_min}%`],
              ['External borrowing / total assets', `≤ ${current.external_borrowing_to_assets_max}%`],
              ['Single borrower / core capital', `≤ ${current.single_borrower_to_core_capital_max}%`],
              ['Insider lending / core capital', `≤ ${current.insider_lending_to_core_capital_max}%`],
            ]} />
          </div>
        </div>
      </Card>
      <Card>
        <CardHead title="Versions" sub="Each applies from its effective date until the next one; a return for an earlier date is produced under the version that applied then" />
        {versions.length ? (
          <TableWrap>
            <thead><tr><th>Effective from</th><th>Description</th><th>Bands (days)</th><th>Rates (%)</th><th>Added</th><th /><th className="num" /></tr></thead>
            <tbody>
              {versions.map((v) => {
                const future = v.effective_from > today();
                return (
                  <tr key={v.id}>
                    <td>{formatDate(v.effective_from)}</td>
                    <td>{v.description ?? '—'}</td>
                    <td className="mono tiny">{v.performing_max_days} / {v.watch_max_days} / {v.substandard_max_days} / {v.doubtful_max_days}</td>
                    <td className="mono tiny">{v.performing_rate} / {v.watch_rate} / {v.substandard_rate} / {v.doubtful_rate} / {v.loss_rate}</td>
                    <td className="tiny">{v.created_at ? formatDateTime(v.created_at) : '—'}<div className="muted-cell">{v.created_by}</div></td>
                    <td>{v.id === current.id ? <Pill tone="ok">In force</Pill> : future ? <Pill tone="info">Scheduled</Pill> : <Pill>Superseded</Pill>}</td>
                    <td className="num">{canManage && future ? <DeleteVersionButton id={v.id} /> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="🏛" title="No versions on file — the built-in defaults apply" />}
      </Card>
    </>
  );
}
