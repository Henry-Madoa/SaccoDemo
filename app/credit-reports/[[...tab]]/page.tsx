import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAction } from '@/lib/session';
import { delinquencyReport, portfolioReport, exposureReport, prudentialReport } from '@/lib/creditReports';
import { listActiveLoanProducts } from '@/lib/admin';
import { CLASSIFICATION_ORDER } from '@/lib/loans';
import { formatDate } from '@/lib/format';
import { Page } from '@/components/layout/page';
import { Card, CardHead, DefinitionList, EmptyState, Pill, Stat, TableWrap, Tabs, Toolbar, Spacer, type TabDefinition } from '@/components/ui/primitives';
import { CollapsibleCard } from '@/components/ui/collapsible-card';
import { Money } from '@/components/ui/money';
import { DocumentActionsMenu } from '@/components/ui/document-actions';
import { ReportFilters } from '../report-filters';
import type { Classification } from '@/lib/types';

const TABS: TabDefinition[] = [
  { key: 'delinquency', label: 'Delinquency (arrears ageing)' },
  { key: 'portfolio', label: 'Portfolio by product' },
  { key: 'exposure', label: 'Large exposures & insiders' },
  { key: 'prudential', label: 'Prudential ratios' },
];

const pct = (v: number | null) => (v == null ? '—' : `${v.toFixed(2)}%`);

export default async function CreditReportsPage({ params, searchParams }: {
  params: Promise<{ tab?: string[] }>;
  searchParams: Promise<{ product?: string; minClass?: string }>;
}) {
  const user = await requireAction('CREDIT_REPORTS_VIEW');
  const { tab: segments } = await params;
  const { product, minClass } = await searchParams;
  const requested = segments?.[0];
  if (requested && !TABS.some((t) => t.key === requested)) notFound();
  const tab = requested ?? 'delinquency';

  return (
    <Page title="Credit & Regulatory Reports" crumb="Arrears ageing, portfolio quality, large exposures and prudential ratios — under the regulatory settings in force" user={user}>
      <Tabs tabs={TABS} active={tab} hrefFor={(k) => `/credit-reports/${k}`} />
      {tab === 'delinquency' ? <Delinquency productId={product ? Number(product) : null} minClass={(CLASSIFICATION_ORDER as string[]).includes(minClass ?? '') ? (minClass as Classification) : 'WATCH'} /> : null}
      {tab === 'portfolio' ? <Portfolio /> : null}
      {tab === 'exposure' ? <Exposure /> : null}
      {tab === 'prudential' ? <Prudential /> : null}
    </Page>
  );
}

async function Delinquency({ productId, minClass }: { productId: number | null; minClass: Classification }) {
  const [r, products] = await Promise.all([delinquencyReport({ productId, minClass }), listActiveLoanProducts()]);
  return (
    <>
      <Toolbar>
        <ReportFilters products={products.map((p) => ({ id: p.id, name: p.name }))} productId={productId} minClass={minClass} />
        <Spacer />
        <DocumentActionsMenu />
      </Toolbar>
      <div className="grid g4 stack-2">
        <Stat label="Loans in arrears" value={r.totals.loans} foot={`${minClass.toLowerCase()} and worse, as at ${formatDate(r.asOf)}`} />
        <Stat label="Outstanding principal" value={<Money cents={r.totals.outstanding} decimals={0} />} />
        <Stat label="Arrears" value={<span className="neg"><Money cents={r.totals.arrears} decimals={0} /></span>} foot="instalments fallen due and unpaid" />
        <Stat label="Provision required" value={<Money cents={r.totals.provision} decimals={0} />} foot={`rules from ${formatDate(r.config.effective_from)}`} />
      </div>
      <Card>
        <CardHead title="By classification band" sub="Days in arrears decide the class; the class decides the provision rate" />
        <TableWrap>
          <thead><tr><th>Class</th><th>Band</th><th className="num">Loans</th><th className="num">Outstanding</th><th className="num">Arrears</th><th className="num">Rate</th><th className="num">Provision</th></tr></thead>
          <tbody>
            {r.bands.map((b) => (
              <tr key={b.classification}>
                <td><Pill status={b.classification} /></td><td>{b.label}</td><td className="num">{b.loans}</td>
                <td className="num"><Money cents={b.outstanding} /></td><td className="num"><Money cents={b.arrears} /></td>
                <td className="num">{b.rate}%</td><td className="num"><Money cents={b.provision} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th colSpan={2}>Total</th><th className="num">{r.totals.loans}</th><th className="num"><Money cents={r.totals.outstanding} /></th><th className="num"><Money cents={r.totals.arrears} /></th><th /><th className="num"><Money cents={r.totals.provision} /></th></tr></tfoot>
        </TableWrap>
      </Card>
      <Card>
        <CardHead title="Delinquent loans" sub="Worst first — the follow-up list for demand notices and recoveries" />
        {r.loans.length ? (
          <TableWrap>
            <thead><tr><th>Loan</th><th>Member</th><th>Product</th><th>Disbursed</th><th className="num">Principal</th><th className="num">Outstanding</th><th className="num">Arrears</th><th className="num">Days</th><th>Class</th><th className="num">Provision</th></tr></thead>
            <tbody>
              {r.loans.map((l) => (
                <tr key={l.id}>
                  <td className="mono"><Link href={`/loans/view/${l.id}`}>{l.loan_no}</Link></td>
                  <td><Link href={`/members/${l.member_id}`}>{l.member_name}</Link><div className="tiny mono">{l.member_no}{l.phone ? ` · ${l.phone}` : ''}</div></td>
                  <td>{l.product_name}</td>
                  <td>{l.disbursed_date ? formatDate(l.disbursed_date) : '—'}</td>
                  <td className="num"><Money cents={l.principal} /></td>
                  <td className="num"><Money cents={l.principal_balance} /></td>
                  <td className="num neg"><Money cents={l.arrears_amount} /></td>
                  <td className="num">{l.days_in_arrears}</td>
                  <td><Pill status={l.classification} /></td>
                  <td className="num"><Money cents={l.provision} /></td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="✅" title="No loans in these bands" />}
      </Card>
    </>
  );
}

async function Portfolio() {
  const r = await portfolioReport();
  return (
    <>
      <Toolbar><Spacer /><DocumentActionsMenu /></Toolbar>
      <div className="grid g4 stack-2">
        <Stat label="Loans" value={r.totals.loans} foot={`${r.totals.borrowers} borrowers, as at ${formatDate(r.asOf)}`} />
        <Stat label="Outstanding principal" value={<Money cents={r.totals.outstanding} decimals={0} />} foot={<>of <Money cents={r.totals.disbursed} decimals={0} /> disbursed</>} />
        <Stat label="Portfolio at risk" value={pct(r.totals.par_pct)} foot={<Money cents={r.totals.at_risk} decimals={0} />} />
        <Stat label="Provision required" value={<Money cents={r.totals.provision} decimals={0} />} />
      </div>
      <Card>
        <CardHead title="By loan product" sub="Every disbursed loan, grouped by product" />
        {r.rows.length ? (
          <TableWrap>
            <thead><tr><th>Product</th><th className="num">Loans</th><th className="num">Borrowers</th><th className="num">Avg rate</th><th className="num">Disbursed</th><th className="num">Outstanding</th><th className="num">Interest due</th><th className="num">At risk</th><th className="num">PAR</th><th className="num">Provision</th></tr></thead>
            <tbody>
              {r.rows.map((p) => (
                <tr key={p.product_id}>
                  <td><b>{p.product_name}</b><div className="tiny mono">{p.product_code}</div></td>
                  <td className="num">{p.loans}</td><td className="num">{p.borrowers}</td><td className="num">{p.avg_rate.toFixed(2)}%</td>
                  <td className="num"><Money cents={p.disbursed} /></td><td className="num"><Money cents={p.outstanding} /></td><td className="num"><Money cents={p.interest_balance} /></td>
                  <td className="num"><Money cents={p.at_risk} /></td><td className="num">{pct(p.par_pct)}</td><td className="num"><Money cents={p.provision} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><th>Total</th><th className="num">{r.totals.loans}</th><th className="num">{r.totals.borrowers}</th><th /><th className="num"><Money cents={r.totals.disbursed} /></th><th className="num"><Money cents={r.totals.outstanding} /></th><th className="num"><Money cents={r.totals.interest_balance} /></th><th className="num"><Money cents={r.totals.at_risk} /></th><th className="num">{pct(r.totals.par_pct)}</th><th className="num"><Money cents={r.totals.provision} /></th></tr></tfoot>
          </TableWrap>
        ) : <EmptyState icon="📄" title="No disbursed loans" />}
      </Card>
    </>
  );
}

async function Exposure() {
  const r = await exposureReport();
  return (
    <>
      <Toolbar><Spacer /><DocumentActionsMenu /></Toolbar>
      <div className="grid g4 stack-2">
        <Stat label="Core capital" value={<Money cents={r.coreCapital} decimals={0} />} foot="equity, or accounts tagged Core capital" />
        <Stat label="Single-borrower limit" value={<Money cents={r.singleLimit} decimals={0} />} foot={`${r.config.single_borrower_to_core_capital_max}% of core capital`} />
        <Stat label="Insider lending" value={<span className={r.insiderOverLimit ? 'neg' : undefined}>{pct(r.insiderPct)}</span>} foot={<>limit {r.config.insider_lending_to_core_capital_max}% · <Money cents={r.insiderTotal} decimals={0} /> to {r.insiders.length} staff</>} />
        <Stat label="Over the limit" value={<span className={r.largest.some((x) => x.over_limit) ? 'neg' : undefined}>{r.largest.filter((x) => x.over_limit).length}</span>} foot="borrowers above the single-borrower limit" />
      </div>
      {!r.coreCapital ? <div className="note">Core capital is nil — the limits cannot be measured. Tag the share capital and reserve accounts on the chart of accounts, or post the opening balances.</div> : null}
      <Card>
        <CardHead title="Largest borrowers" sub="Each member's loans together, against the single-borrower limit" />
        {r.largest.length ? (
          <TableWrap>
            <thead><tr><th>#</th><th>Member</th><th className="num">Loans</th><th className="num">Outstanding</th><th className="num">% of core capital</th><th>Status</th></tr></thead>
            <tbody>
              {r.largest.map((x, i) => (
                <tr key={x.member_id}>
                  <td>{i + 1}</td>
                  <td><Link href={`/members/${x.member_id}`}>{x.member_name}</Link><div className="tiny mono">{x.member_no}{x.is_staff ? ' · staff' : ''}</div></td>
                  <td className="num">{x.loans}</td><td className="num"><Money cents={x.outstanding} /></td><td className="num">{pct(x.pct_of_core_capital)}</td>
                  <td>{x.over_limit ? <Pill tone="bad">Over limit</Pill> : <Pill tone="ok">Within</Pill>}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="🎯" title="No disbursed loans" />}
      </Card>
      <CollapsibleCard title="Insider lending" sub="Loans to members who are employees of the society">
        {r.insiders.length ? (
          <TableWrap>
            <thead><tr><th>Member</th><th className="num">Loans</th><th className="num">Outstanding</th><th className="num">% of core capital</th></tr></thead>
            <tbody>
              {r.insiders.map((x) => (
                <tr key={x.member_id}><td><Link href={`/members/${x.member_id}`}>{x.member_name}</Link> <span className="tiny mono">{x.member_no}</span></td><td className="num">{x.loans}</td><td className="num"><Money cents={x.outstanding} /></td><td className="num">{pct(x.pct_of_core_capital)}</td></tr>
              ))}
            </tbody>
            <tfoot><tr><th>Total</th><th /><th className="num"><Money cents={r.insiderTotal} /></th><th className="num">{pct(r.insiderPct)}</th></tr></tfoot>
          </TableWrap>
        ) : <EmptyState icon="🧑‍💼" title="No loans to staff members" sub="Staff are recognised through the employee record's member link." />}
      </CollapsibleCard>
    </>
  );
}

async function Prudential() {
  const r = await prudentialReport();
  const heads: { cls: string; label: string }[] = [
    { cls: 'CORE_CAPITAL', label: 'Core capital' }, { cls: 'INSTITUTIONAL_CAPITAL', label: 'Institutional capital' }, { cls: 'LIQUID_ASSET', label: 'Liquid assets' },
    { cls: 'MEMBER_DEPOSIT', label: 'Member deposits' }, { cls: 'EXTERNAL_BORROWING', label: 'External borrowing' },
  ];
  return (
    <>
      <Toolbar><Spacer /><DocumentActionsMenu /></Toolbar>
      <Card>
        <CardHead title={`Prudential ratios as at ${formatDate(r.asOf)}`} sub={`Limits from the regulatory settings effective ${formatDate(r.config.effective_from)}`} />
        <TableWrap>
          <thead><tr><th>Ratio</th><th className="num">Numerator</th><th className="num">Denominator</th><th className="num">Actual</th><th className="num">Limit</th><th>Status</th></tr></thead>
          <tbody>
            {r.ratios.map((x) => (
              <tr key={x.key}>
                <td>{x.label}{x.note ? <div className="tiny muted-cell">{x.note}</div> : null}</td>
                <td className="num"><Money cents={x.numerator} /></td><td className="num"><Money cents={x.denominator} /></td>
                <td className="num"><b>{pct(x.value)}</b></td><td className="num">{x.kind === 'min' ? '≥' : '≤'} {x.limit}%</td>
                <td>{x.ok == null ? <Pill>n/a</Pill> : x.ok ? <Pill tone="ok">Compliant</Pill> : <Pill tone="bad">Breach</Pill>}</td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
      <CollapsibleCard title="Working" sub="The G/L accounts behind each head — tag an account on the chart of accounts to move it" defaultCollapsed>
        <DefinitionList items={[['Total assets', <Money cents={r.base.totalAssets} key="ta" />]]} />
        {heads.map((h) => {
          const lines = r.base.lines.filter((l) => l.cls === h.cls);
          return (
            <div key={h.cls} style={{ marginTop: 10 }}>
              <h4 style={{ margin: '0 0 4px' }}>{h.label}</h4>
              {lines.length ? (
                <TableWrap>
                  <tbody>{lines.map((l) => <tr key={l.code}><td className="mono">{l.code}</td><td>{l.name}</td><td className="num"><Money cents={l.amount} /></td></tr>)}</tbody>
                </TableWrap>
              ) : <div className="tiny muted-cell">No accounts counted.</div>}
            </div>
          );
        })}
      </CollapsibleCard>
    </>
  );
}
