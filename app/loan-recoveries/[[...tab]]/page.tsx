import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAction, currentCanAction } from '@/lib/session';
import { listLoanRecoveries, hasAnyLoanRecoveries, RECOVERY_FILTER_FIELDS, type RecoveryView } from '@/lib/loanRecoveries';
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
import { NewRecoveryButton, SubmitButton, CancelApprovalButton, PostButton } from '../loan-recovery-actions';

const TABS: TabDefinition[] = [
  { key: 'open', label: 'Open', tone: 'info' },
  { key: 'pending', label: 'Pending Approval', tone: 'warn' },
  { key: 'approved', label: 'Approved', tone: 'accent' },
  { key: 'processed', label: 'Posted', tone: 'ok' },
];

export default async function LoanRecoveriesPage({ params, searchParams }: {
  params: Promise<{ tab?: string[] }>;
  searchParams: Promise<{ q?: string; filters?: string; sort?: string }>;
}) {
  const user = await requireAction('LOAN_RECOVERIES_READ');
  const { tab: segments } = await params;
  const { q = '', filters: filtersRaw, sort: sortRaw } = await searchParams;
  const requested = segments?.[0];
  if (requested && !TABS.some((t) => t.key === requested)) notFound();
  const tab = (requested ?? 'open') as RecoveryView;
  const [rows, empty, canCreate, canPost, members] = await Promise.all([
    listLoanRecoveries({ view: tab, search: q, filters: parseFilters(filtersRaw), sort: parseSort(sortRaw) }),
    hasAnyLoanRecoveries(tab).then((any) => !any),
    currentCanAction('LOAN_RECOVERIES_CREATE'),
    currentCanAction('LOAN_RECOVERIES_POST'),
    listActiveMembers(),
  ]);
  const fields = RECOVERY_FILTER_FIELDS.map((f) => (
    f.key === 'member_id' ? { ...f, options: members.map((m) => ({ value: m.id, label: `${m.member_no} — ${m.first_name} ${m.last_name}` })) } : f
  ));

  return (
    <Page title="Loan Recoveries" crumb="Recover a defaulted loan from the member's deposits and their guarantors" user={user}>
      <Tabs tabs={TABS} active={tab} hrefFor={(k) => `/loan-recoveries/${k}`} />
      <Toolbar>
        <SearchInput placeholder="Search member, loan or document no.…" disabled={empty} />
        <DynamicFilterBar fields={fields} disabled={empty} />
        <Spacer />
        {canCreate ? <NewRecoveryButton members={members} /> : null}
      </Toolbar>
      <Card>
        {rows.length ? (
          <TableWrap>
            <thead>
              <tr>
                <th><SortLink sortKey="no">No.</SortLink></th>
                <th><SortLink sortKey="member">Member</SortLink></th>
                <th><SortLink sortKey="loan">Loan</SortLink></th>
                <th className="num"><SortLink sortKey="recoverable">Recoverable</SortLink></th>
                <th className="num">Own deposits</th>
                <th className="num">Guarantors</th>
                <th><SortLink sortKey="posting_date">Posting date</SortLink></th>
                <th><SortLink sortKey="status">Status</SortLink></th>
                <th className="num" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isOwn = r.created_by === user.username;
                const sourced = Number(r.self_recovery_amount) + Number(r.guarantor_deposit_recovery) + Number(r.guarantor_liability_recovery);
                return (
                  <tr key={r.no}>
                    <td className="mono"><Link href={`/loan-recoveries/view/${r.no}?view=${tab}`}>{r.no}</Link></td>
                    <td><b>{r.member_first_name} {r.member_last_name}</b><div className="tiny mono">{r.member_no}</div></td>
                    <td className="mono">{r.loan_no}<div className="tiny muted-cell">{r.product_name}</div></td>
                    <td className="num"><Money cents={r.total_recoverable} /></td>
                    <td className="num"><Money cents={r.self_recovery_amount} /></td>
                    <td className="num"><Money cents={Number(r.guarantor_deposit_recovery) + Number(r.guarantor_liability_recovery)} /></td>
                    <td>{formatDate(r.posting_date)}</td>
                    <td><Pill status={r.processed ? 'Posted' : r.status} /></td>
                    <td className="num">
                      <div className="inline" style={{ justifyContent: 'flex-end' }}>
                        {r.status === 'Open' && canCreate && isOwn && sourced > 0 ? <SubmitButton no={r.no} /> : null}
                        {r.status === 'Pending Approval' && canCreate && isOwn ? <CancelApprovalButton no={r.no} /> : null}
                        {r.status === 'Approved' && !r.processed && canPost ? <PostButton no={r.no} total={sourced} /> : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState icon="⚖" title="No loan recoveries here"
            sub="After the 3rd demand notice, a recovery takes what the loan owes from the member's own deposits first, then from the guarantors — from their deposits, or as a liability loan raised on each of them." />
        )}
      </Card>
    </Page>
  );
}
