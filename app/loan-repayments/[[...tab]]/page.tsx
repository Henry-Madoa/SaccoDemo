import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAction, currentCanAction } from '@/lib/session';
import { listLoanRepayments, hasAnyLoanRepayments, REPAYMENT_FILTER_FIELDS, type RepaymentView } from '@/lib/loanRepayments';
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
import { NewLoanRepaymentButton, PostButton } from '../loan-repayment-actions';

const TABS: TabDefinition[] = [
  { key: 'open', label: 'Open', tone: 'info' },
  { key: 'posted', label: 'Posted', tone: 'ok' },
];

export default async function LoanRepaymentsPage({ params, searchParams }: {
  params: Promise<{ tab?: string[] }>;
  searchParams: Promise<{ q?: string; filters?: string; sort?: string }>;
}) {
  const user = await requireAction('LOAN_REPAYMENTS_READ');
  const { tab: segments } = await params;
  const { q = '', filters: filtersRaw, sort: sortRaw } = await searchParams;
  const filters = parseFilters(filtersRaw);
  const sort = parseSort(sortRaw);
  const requested = segments?.[0];
  if (requested && !TABS.some((t) => t.key === requested)) notFound();
  const tab = (requested ?? 'open') as RepaymentView;

  const [rows, empty, canCreate, canPost, members] = await Promise.all([
    listLoanRepayments({ view: tab, search: q, filters, sort }),
    hasAnyLoanRepayments(tab).then((any) => !any),
    currentCanAction('LOAN_REPAYMENTS_CREATE'),
    currentCanAction('LOAN_REPAYMENTS_POST'),
    listActiveMembers(),
  ]);
  const fields = REPAYMENT_FILTER_FIELDS.map((f) => (
    f.key === 'member_id' ? { ...f, options: members.map((m) => ({ value: m.id, label: `${m.member_no} — ${m.first_name} ${m.last_name}` })) } : f
  ));

  return (
    <Page title="Loan Repayments" crumb="Pay one or more of a member's loans from their deposit account" user={user}>
      <Tabs tabs={TABS} active={tab} hrefFor={(k) => `/loan-repayments/${k}`} />
      <Toolbar>
        <SearchInput placeholder="Search member, account or document no.…" disabled={empty} />
        <DynamicFilterBar fields={fields} disabled={empty} />
        <Spacer />
        {canCreate ? <NewLoanRepaymentButton members={members} /> : null}
      </Toolbar>
      <Card>
        {rows.length ? (
          <TableWrap>
            <thead>
              <tr>
                <th><SortLink sortKey="no">No.</SortLink></th>
                <th><SortLink sortKey="member">Member</SortLink></th>
                <th><SortLink sortKey="account">Pay from</SortLink></th>
                <th className="num">Loans</th>
                <th className="num"><SortLink sortKey="amount">Payments</SortLink></th>
                <th className="num">Charges</th>
                <th><SortLink sortKey="posting_date">Posting date</SortLink></th>
                <th>Status</th>
                <th className="num" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.no}>
                  <td className="mono"><Link href={`/loan-repayments/view/${r.no}?view=${tab}`}>{r.no}</Link></td>
                  <td><b>{r.member_first_name} {r.member_last_name}</b><div className="tiny mono">{r.member_no}</div></td>
                  <td className="mono">{r.account_no}<div className="tiny muted-cell">{r.account_product_name}</div></td>
                  <td className="num">{r.line_count}</td>
                  <td className="num"><Money cents={r.payment_amount} /></td>
                  <td className="num"><Money cents={r.charge_amount} /></td>
                  <td>{formatDate(r.posting_date)}</td>
                  <td><Pill status={r.posted ? 'Posted' : 'Open'} /></td>
                  <td className="num">
                    {!r.posted && canPost && r.line_count > 0 ? <PostButton no={r.no} total={Number(r.payment_amount) + Number(r.charge_amount)} /> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState icon="💳" title="No loan repayments here"
            sub="A loan repayment document pays one or more of a member's loans out of one of their deposit accounts, with the setup charge deducted from the same account." />
        )}
      </Card>
    </Page>
  );
}
