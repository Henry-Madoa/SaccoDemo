import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAction, currentCanAction } from '@/lib/session';
import {
  getDefaulterNotice, listDefaulterNoticeLines, getAdjacentNoticeNos, NOTICE_TYPES, type NoticeView,
} from '@/lib/defaulterNotices';
import { formatDate, formatDateTime } from '@/lib/format';
import { Page } from '@/components/layout/page';
import { DefinitionList, EmptyState, Pill, TableWrap, Toolbar, Spacer, Tabs, type TabDefinition } from '@/components/ui/primitives';
import { CollapsibleCard } from '@/components/ui/collapsible-card';
import { SearchInput } from '@/components/ui/filters';
import { Money } from '@/components/ui/money';
import { DocumentActionsMenu } from '@/components/ui/document-actions';
import { CardNav } from '@/components/ui/card-nav';
import { EditableCard } from '@/components/ui/editable-card';
import { EditNoticeForm, PopulateButton, SendNoticesButton, CloseRunButton, DeleteRunButton, LineControls } from '../../defaulter-notice-actions';
import type { DefaulterNoticeType } from '@/lib/types';

const VIEWS: NoticeView[] = ['open', 'processed'];
const LINE_TABS: TabDefinition[] = [
  { key: 'all', label: 'All' },
  { key: '1ST', label: '1st notice', tone: 'info' },
  { key: '2ND', label: '2nd notice', tone: 'warn' },
  { key: '3RD', label: '3rd notice', tone: 'bad' },
];

export default async function DefaulterNoticeDetailPage({ params, searchParams }: {
  params: Promise<{ no: string }>;
  searchParams: Promise<{ view?: string; type?: string; q?: string }>;
}) {
  const user = await requireAction('DEFAULTER_NOTICES_READ');
  const { no } = await params;
  const { view: viewRaw, type: typeRaw, q = '' } = await searchParams;
  const view = VIEWS.includes(viewRaw as NoticeView) ? (viewRaw as NoticeView) : undefined;
  const lineTab = LINE_TABS.some((t) => t.key === typeRaw) ? (typeRaw as string) : 'all';
  const type = lineTab === 'all' ? null : (lineTab as DefaulterNoticeType);

  const n = await getDefaulterNotice(no);
  if (!n) notFound();
  const [lines, canCreate, canSend, { prevNo, nextNo }] = await Promise.all([
    listDefaulterNoticeLines(no, { type, search: q }),
    currentCanAction('DEFAULTER_NOTICES_CREATE'),
    currentCanAction('DEFAULTER_NOTICES_SEND'),
    getAdjacentNoticeNos(no, view),
  ]);
  const isOpen = !n.processed;
  const canEdit = isOpen && canCreate;
  const pending = (t: DefaulterNoticeType) => lines.filter((l) => l.notice_type === t && !l.notified && !l.skip && l.email).length;
  const q1 = view ? `&view=${view}` : '';
  const hrefFor = (k: string) => `/defaulter-notices/view/${no}?type=${k}${q1}`;

  return (
    <>
      <CardNav prevHref={prevNo ? `/defaulter-notices/view/${prevNo}${view ? `?view=${view}` : ''}` : null}
        nextHref={nextNo ? `/defaulter-notices/view/${nextNo}${view ? `?view=${view}` : ''}` : null} />
      <Page title={`${n.no} — Demand Notices`} crumb={`${n.processed ? 'Closed' : 'Open'} · notice date ${formatDate(n.notice_date)} · ${n.line_count} loan${n.line_count === 1 ? '' : 's'}`} user={user}>
        <Toolbar>
          <Link href="/defaulter-notices" className="btn ghost sm">← All notice runs</Link>
          <a className="btn ghost sm" href={`/print/defaulter-notices/${encodeURIComponent(n.no)}${type ? `?type=${type}` : ''}`} target="_blank" rel="noreferrer">
            Print {type ? `${NOTICE_TYPES.find((t) => t.value === type)?.label}s` : 'all letters'}
          </a>
          <Spacer />
          {canEdit && n.notified_count === 0 ? <DeleteRunButton no={n.no} className="btn ghost" /> : null}
          {canEdit ? <PopulateButton no={n.no} className="btn ghost" /> : null}
          {isOpen && canSend ? <CloseRunButton no={n.no} className="btn ghost" /> : null}
          <DocumentActionsMenu />
        </Toolbar>

        <EditableCard collapsible title="Notice run" sub="Arrears are measured at the notice date; it is also the date on every letter"
          canEdit={canEdit} form={<EditNoticeForm notice={n} />} badge={<Pill status={n.processed ? 'Closed' : 'Open'} />}>
          <div className="grid g2">
            <DefinitionList items={[
              ['Run no.', <span className="mono" key="no">{n.no}</span>],
              ['Notice date', formatDate(n.notice_date)],
              ['Loans in arrears', String(n.line_count)],
              ['1st / 2nd / 3rd', `${n.first_count} / ${n.second_count} / ${n.third_count}`],
              ['Total arrears', <Money cents={n.total_arrears} key="a" />],
            ]} />
            <DefinitionList items={[
              ['1st notices sent', n.first_notice_sent_at ? formatDateTime(n.first_notice_sent_at) : '—'],
              ['2nd notices sent', n.second_notice_sent_at ? formatDateTime(n.second_notice_sent_at) : '—'],
              ['3rd notices sent', n.third_notice_sent_at ? formatDateTime(n.third_notice_sent_at) : '—'],
              ['Created by', `${n.created_by || '—'} · ${formatDateTime(n.created_at)}`],
            ]} />
          </div>
          {isOpen && canSend ? (
            <div className="inline" style={{ marginTop: 12 }}>
              {NOTICE_TYPES.map((t) => <SendNoticesButton key={t.value} no={n.no} type={t.value} count={pending(t.value)} />)}
              <span className="tiny muted-cell">Counts are lines of that notice not yet sent, not skipped, with an e-mail address.</span>
            </div>
          ) : null}
        </EditableCard>

        <CollapsibleCard title="Defaulting loans" sub="Banded by days in arrears: up to 30 → 1st, 31–60 → 2nd, beyond → 3rd">
          <Tabs tabs={LINE_TABS} active={lineTab} hrefFor={hrefFor} />
          <Toolbar><SearchInput placeholder="Search member or loan…" /></Toolbar>
          {lines.length ? (
            <TableWrap>
              <thead>
                <tr>
                  <th>Notice</th><th>Member</th><th>Loan</th><th className="num">Loan balance</th><th className="num">Arrears</th>
                  <th className="num">Days</th><th className="num">Instalments</th><th>E-mail</th><th>Sent</th><th className="num" />
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} className={l.skip ? 'muted-cell' : undefined}>
                    <td><Pill tone={l.notice_type === '1ST' ? 'info' : l.notice_type === '2ND' ? 'warn' : 'bad'}>{NOTICE_TYPES.find((t) => t.value === l.notice_type)?.label}</Pill>
                      {l.self_guarantee ? <div className="tiny muted-cell">Self-guaranteed</div> : null}</td>
                    <td><b>{l.member_first_name} {l.member_last_name}</b><div className="tiny mono">{l.member_no}</div></td>
                    <td className="mono"><Link href={`/loans/view/${l.loan_id}`}>{l.loan_no}</Link><div className="tiny muted-cell">{l.product_name}</div></td>
                    <td className="num"><Money cents={l.loan_balance} /></td>
                    <td className="num"><b><Money cents={l.total_arrears} /></b></td>
                    <td className="num">{l.defaulted_days}</td>
                    <td className="num">{l.defaulted_installments}</td>
                    <td>{l.email || <span className="muted-cell">none</span>}</td>
                    <td>
                      {l.notified ? <Pill tone="ok">Sent {formatDate(l.notified_at)}</Pill>
                        : l.skip ? <Pill tone="warn">Skipped</Pill> : <Pill tone="info">Pending</Pill>}
                      {l.skip_reason ? <div className="tiny muted-cell">{l.skip_reason}</div> : null}
                    </td>
                    <td className="num">
                      <div className="inline" style={{ justifyContent: 'flex-end' }}>
                        <a className="btn sm ghost" href={`/print/defaulter-notice/${encodeURIComponent(`${n.no}-${l.loan_id}`)}`} target="_blank" rel="noreferrer">Letter</a>
                        <LineControls no={n.no} line={l} canEdit={canEdit} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : (
            <EmptyState icon="✉" title={n.line_count ? 'No lines match' : 'Not populated yet'}
              sub={n.line_count ? undefined : 'Populate defaulters to list every loan with an instalment unpaid at the notice date.'} />
          )}
        </CollapsibleCard>
      </Page>
    </>
  );
}
