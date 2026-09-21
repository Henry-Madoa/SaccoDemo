import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAction, currentCanAction } from '@/lib/session';
import { listLoanWriteOffs, hasAnyLoanWriteOffs, WRITE_OFF_FILTER_FIELDS, type WriteOffView } from '@/lib/loanWriteOffs';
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
import { NewWriteOffButton, SubmitButton, CancelApprovalButton, PostButton } from '../loan-write-off-actions';

const TABS: TabDefinition[] = [
  { key: 'open', label: 'Open', tone: 'info' },
  { key: 'pending', label: 'Pending Approval', tone: 'warn' },
  { key: 'approved', label: 'Approved', tone: 'accent' },
  { key: 'posted', label: 'Posted', tone: 'ok' },
];

export default async function LoanWriteOffsPage({ params, searchParams }: {
  params: Promise<{ tab?: string[] }>;
  searchParams: Promise<{ q?: string; filters?: string; sort?: string }>;
}) {
  const user = await requireAction('LOAN_WRITE_OFFS_READ');
  const { tab: segments } = await params;
  const { q = '', filters: filtersRaw, sort: sortRaw } = await searchParams;
  const requested = segments?.[0];
  if (requested && !TABS.some((t) => t.key === requested)) notFound();
  const tab = (requested ?? 'open') as WriteOffView;
  const [rows, empty, canCreate, canPost, members] = await Promise.all([
    listLoanWriteOffs({ view: tab, search: q, filters: parseFilters(filtersRaw), sort: parseSort(sortRaw) }),
    hasAnyLoanWriteOffs(tab).then((any) => !any),
    currentCanAction('LOAN_WRITE_OFFS_CREATE'),
    currentCanAction('LOAN_WRITE_OFFS_POST'),
    listActiveMembers(),
  ]);
  const fields = WRITE_OFF_FILTER_FIELDS.map((f) => (
    f.key === 'member_id' ? { ...f, options: members.map((m) => ({ value: m.id, label: `${m.member_no} — ${m.first_name} ${m.last_name}` })) } : f
  ));

  return (
    <Page title="Loan Write-offs" crumb="Take an uncollectable loan off the book once collection is exhausted" user={user}>
      <Tabs tabs={TABS} active={tab} hrefFor={(k) => `/loan-write-offs/${k}`} />
      <Toolbar>
        <SearchInput placeholder="Search member, loan or document no.…" disabled={empty} />
        <DynamicFilterBar fields={fields} disabled={empty} />
        <Spacer />
        {canCreate ? <NewWriteOffButton members={members} /> : null}
      </Toolbar>
      <Card>
        {rows.length ? (
          <TableWrap>
            <thead>
              <tr>
                <th><SortLink sortKey="no">No.</SortLink></th>
                <th><SortLink sortKey="member">Member</SortLink></th>
                <th><SortLink sortKey="loan">Loan</SortLink></th>
                <th className="num">Principal</th>
                <th className="num">Interest</th>
                <th className="num">Penalties</th>
                <th className="num"><SortLink sortKey="amount">Total</SortLink></th>
                <th><SortLink sortKey="posting_date">Posting date</SortLink></th>
                <th><SortLink sortKey="status">Status</SortLink></th>
                <th className="num" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isOwn = r.created_by === user.username;
                const total = Number(r.principal) + Number(r.interest) + Number(r.penalty);
                return (
                  <tr key={r.no}>
                    <td className="mono"><Link href={`/loan-write-offs/view/${r.no}?view=${tab}`}>{r.no}</Link></td>
                    <td><b>{r.member_first_name} {r.member_last_name}</b><div className="tiny mono">{r.member_no}</div></td>
                    <td className="mono">{r.loan_no}<div className="tiny muted-cell">{r.product_name}</div></td>
                    <td className="num"><Money cents={r.principal} /></td>
                    <td className="num"><Money cents={r.interest} /></td>
                    <td className="num"><Money cents={r.penalty} /></td>
                    <td className="num"><b><Money cents={total} /></b></td>
                    <td>{formatDate(r.posting_date)}</td>
                    <td><Pill status={r.posted ? 'Posted' : r.status} /></td>
                    <td className="num">
                      <div className="inline" style={{ justifyContent: 'flex-end' }}>
                        {r.status === 'Open' && canCreate && isOwn ? <SubmitButton no={r.no} /> : null}
                        {r.status === 'Pending Approval' && canCreate && isOwn ? <CancelApprovalButton no={r.no} /> : null}
                        {r.status === 'Approved' && !r.posted && canPost ? <PostButton no={r.no} total={total} /> : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState icon="🗑" title="No loan write-offs here"
            sub="When notices, recovery and the guarantors have all been exhausted, a write-off charges what is left to the loan-loss allowance and marks the loan written off. Later payments are booked as bad-debt recovery." />
        )}
      </Card>
    </Page>
  );
}
