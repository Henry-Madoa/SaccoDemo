import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAction, currentCanAction } from '@/lib/session';
import { listLoanMoratoriums, hasAnyLoanMoratoriums, MORATORIUM_FILTER_FIELDS, moratoriumTypeLabel, type MoratoriumView } from '@/lib/loanMoratoriums';
import { listActiveMembers } from '@/lib/members';
import { parseFilters } from '@/lib/listFilters';
import { parseSort } from '@/lib/listSort';
import { formatDate } from '@/lib/format';
import { Page } from '@/components/layout/page';
import { Card, EmptyState, Pill, TableWrap, Tabs, Toolbar, Spacer, type TabDefinition } from '@/components/ui/primitives';
import { SearchInput } from '@/components/ui/filters';
import { DynamicFilterBar } from '@/components/ui/dynamic-filter';
import { SortLink } from '@/components/ui/sort-link';
import { Money } from '@/components/ui/money';
import { NewMoratoriumButton, SubmitButton, CancelApprovalButton, PostButton } from '../loan-moratorium-actions';

const TABS: TabDefinition[] = [
  { key: 'open', label: 'Open', tone: 'info' },
  { key: 'pending', label: 'Pending Approval', tone: 'warn' },
  { key: 'approved', label: 'Approved', tone: 'accent' },
  { key: 'posted', label: 'Posted', tone: 'ok' },
];

export default async function LoanMoratoriumsPage({ params, searchParams }: {
  params: Promise<{ tab?: string[] }>;
  searchParams: Promise<{ q?: string; filters?: string; sort?: string }>;
}) {
  const user = await requireAction('LOAN_MORATORIUMS_READ');
  const { tab: segments } = await params;
  const { q = '', filters: filtersRaw, sort: sortRaw } = await searchParams;
  const filters = parseFilters(filtersRaw);
  const sort = parseSort(sortRaw);
  const requested = segments?.[0];
  if (requested && !TABS.some((t) => t.key === requested)) notFound();
  const tab = (requested ?? 'open') as MoratoriumView;

  const [rows, empty, canCreate, canPost, members] = await Promise.all([
    listLoanMoratoriums({ view: tab, search: q, filters, sort }),
    hasAnyLoanMoratoriums(tab).then((any) => !any),
    currentCanAction('LOAN_MORATORIUMS_CREATE'),
    currentCanAction('LOAN_MORATORIUMS_POST'),
    listActiveMembers(),
  ]);
  const fields = MORATORIUM_FILTER_FIELDS.map((f) => (
    f.key === 'member_id' ? { ...f, options: members.map((m) => ({ value: m.id, label: `${m.member_no} — ${m.first_name} ${m.last_name}` })) } : f
  ));

  return (
    <Page title="Moratoriums & Restructures" crumb="Pause or reschedule a loan's remaining repayments" user={user}>
      <Tabs tabs={TABS} active={tab} hrefFor={(k) => `/loan-moratoriums/${k}`} />
      <Toolbar>
        <SearchInput placeholder="Search member, loan or document no.…" disabled={empty} />
        <DynamicFilterBar fields={fields} disabled={empty} />
        <Spacer />
        {canCreate ? <NewMoratoriumButton members={members} /> : null}
      </Toolbar>
      <Card>
        {rows.length ? (
          <TableWrap>
            <thead>
              <tr>
                <th><SortLink sortKey="no">No.</SortLink></th>
                <th><SortLink sortKey="type">Type</SortLink></th>
                <th><SortLink sortKey="member">Member</SortLink></th>
                <th><SortLink sortKey="loan">Loan</SortLink></th>
                <th className="num">Principal</th>
                <th>Window</th>
                <th className="num"><SortLink sortKey="new_installment">New instalment</SortLink></th>
                <th><SortLink sortKey="status">Status</SortLink></th>
                <th className="num" />
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const isOwn = d.created_by === user.username;
                return (
                  <tr key={d.no}>
                    <td className="mono"><Link href={`/loan-moratoriums/view/${d.no}?view=${tab}`}>{d.no}</Link></td>
                    <td><Pill tone={d.type === 'RESTRUCTURE' ? 'info' : 'warn'}>{moratoriumTypeLabel(d.type)}</Pill></td>
                    <td><b>{d.member_first_name} {d.member_last_name}</b><div className="tiny mono">{d.member_no}</div></td>
                    <td className="mono">{d.loan_no}<div className="tiny muted-cell">{d.product_name}</div></td>
                    <td className="num"><Money cents={d.current_principal_balance} /></td>
                    <td>{d.type === 'RESTRUCTURE'
                      ? `${d.installments} months from ${formatDate(d.repayment_start_date)}`
                      : `${formatDate(d.moratorium_start_date)} – ${formatDate(d.moratorium_end_date)}`}</td>
                    <td className="num"><Money cents={d.new_monthly_installment} /></td>
                    <td><Pill status={d.posted ? 'Posted' : d.status} /></td>
                    <td className="num">
                      <div className="inline" style={{ justifyContent: 'flex-end' }}>
                        {d.status === 'Open' && canCreate && isOwn ? <SubmitButton no={d.no} /> : null}
                        {d.status === 'Pending Approval' && canCreate && isOwn ? <CancelApprovalButton no={d.no} /> : null}
                        {d.status === 'Approved' && !d.posted && canPost ? <PostButton no={d.no} /> : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState icon="🗓" title="No moratoriums or restructures here"
            sub="A restructure spreads the outstanding principal over a new term; a moratorium pauses principal, interest or both for a few months. No money moves — only when it falls due." />
        )}
      </Card>
    </Page>
  );
}
