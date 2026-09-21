import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAction, currentCanAction } from '@/lib/session';
import { listDefaulterNotices, hasAnyDefaulterNotices, NOTICE_FILTER_FIELDS, type NoticeView } from '@/lib/defaulterNotices';
import { parseFilters } from '@/lib/listFilters';
import { parseSort } from '@/lib/listSort';
import { formatDate, formatDateTime } from '@/lib/format';
import { Page } from '@/components/layout/page';
import { Card, EmptyState, Pill, TableWrap, Tabs, Toolbar, Spacer, type TabDefinition } from '@/components/ui/primitives';
import { SearchInput } from '@/components/ui/filters';
import { DynamicFilterBar } from '@/components/ui/dynamic-filter';
import { SortLink } from '@/components/ui/sort-link';
import { Money } from '@/components/ui/money';
import { NewNoticeRunButton } from '../defaulter-notice-actions';

const TABS: TabDefinition[] = [
  { key: 'open', label: 'Open', tone: 'info' },
  { key: 'processed', label: 'Closed', tone: 'ok' },
];

export default async function DefaulterNoticesPage({ params, searchParams }: {
  params: Promise<{ tab?: string[] }>;
  searchParams: Promise<{ q?: string; filters?: string; sort?: string }>;
}) {
  const user = await requireAction('DEFAULTER_NOTICES_READ');
  const { tab: segments } = await params;
  const { q = '', filters: filtersRaw, sort: sortRaw } = await searchParams;
  const requested = segments?.[0];
  if (requested && !TABS.some((t) => t.key === requested)) notFound();
  const tab = (requested ?? 'open') as NoticeView;
  const [rows, empty, canCreate] = await Promise.all([
    listDefaulterNotices({ view: tab, search: q, filters: parseFilters(filtersRaw), sort: parseSort(sortRaw) }),
    hasAnyDefaulterNotices(tab).then((any) => !any),
    currentCanAction('DEFAULTER_NOTICES_CREATE'),
  ]);

  return (
    <Page title="Demand Notices" crumb="1st, 2nd and 3rd loan default notices to members in arrears" user={user}>
      <Tabs tabs={TABS} active={tab} hrefFor={(k) => `/defaulter-notices/${k}`} />
      <Toolbar>
        <SearchInput placeholder="Search run no. or date…" disabled={empty} />
        <DynamicFilterBar fields={NOTICE_FILTER_FIELDS} disabled={empty} />
        <Spacer />
        {canCreate ? <NewNoticeRunButton /> : null}
      </Toolbar>
      <Card>
        {rows.length ? (
          <TableWrap>
            <thead>
              <tr>
                <th><SortLink sortKey="no">No.</SortLink></th>
                <th><SortLink sortKey="notice_date">Notice date</SortLink></th>
                <th className="num"><SortLink sortKey="lines">Loans</SortLink></th>
                <th className="num">1st / 2nd / 3rd</th>
                <th className="num"><SortLink sortKey="arrears">Total arrears</SortLink></th>
                <th className="num">Sent</th>
                <th>Last sent</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((n) => {
                const lastSent = [n.third_notice_sent_at, n.second_notice_sent_at, n.first_notice_sent_at].find(Boolean);
                return (
                  <tr key={n.no}>
                    <td className="mono"><Link href={`/defaulter-notices/view/${n.no}?view=${tab}`}>{n.no}</Link></td>
                    <td>{formatDate(n.notice_date)}</td>
                    <td className="num">{n.line_count}</td>
                    <td className="num">{n.first_count} / {n.second_count} / {n.third_count}</td>
                    <td className="num"><Money cents={n.total_arrears} /></td>
                    <td className="num">{n.notified_count}</td>
                    <td>{lastSent ? formatDateTime(lastSent) : '—'}</td>
                    <td><Pill status={n.processed ? 'Closed' : 'Open'} /></td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState icon="✉" title="No notice runs here"
            sub="A run lists every loan in arrears at its date, banded into 1st (up to 30 days), 2nd (31–60) and 3rd (beyond) notices, and sends or prints the letters." />
        )}
      </Card>
    </Page>
  );
}
