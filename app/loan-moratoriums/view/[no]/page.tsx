import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAction, currentCanAction } from '@/lib/session';
import {
  getLoanMoratorium, getAdjacentMoratoriumNos, previewMoratoriumSchedule, listLoanMoratoriumHistory, moratoriumTypeLabel, type MoratoriumView,
} from '@/lib/loanMoratoriums';
import { listActiveMembers } from '@/lib/members';
import { findPendingRoutedTask, isEligibleApprover, listWorkflowTasksForDocument } from '@/lib/workflow';
import { all } from '@/lib/db';
import { formatDate, formatDateTime } from '@/lib/format';
import { Page } from '@/components/layout/page';
import { DefinitionList, EmptyState, Pill, TableWrap, Toolbar, Spacer } from '@/components/ui/primitives';
import { CollapsibleCard } from '@/components/ui/collapsible-card';
import { Money } from '@/components/ui/money';
import { DocumentActionsMenu } from '@/components/ui/document-actions';
import { CardNav } from '@/components/ui/card-nav';
import { EditableCard } from '@/components/ui/editable-card';
import {
  EditForm, SubmitButton, CancelApprovalButton, ApproveButton, RejectButton, DelegateButton, ReopenButton, PostButton, DeleteButton,
} from '../../loan-moratorium-actions';
import type { LoanScheduleRow } from '@/lib/types';

const VIEWS: MoratoriumView[] = ['open', 'pending', 'approved', 'posted'];

export default async function LoanMoratoriumDetailPage({ params, searchParams }: {
  params: Promise<{ no: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const user = await requireAction('LOAN_MORATORIUMS_READ');
  const { no } = await params;
  const { view: viewRaw } = await searchParams;
  const view = VIEWS.includes(viewRaw as MoratoriumView) ? (viewRaw as MoratoriumView) : undefined;

  const d = await getLoanMoratorium(no);
  if (!d) notFound();
  const isRestructure = d.type === 'RESTRUCTURE';
  const [canCreate, canApprove, canPost, tasks, { prevNo, nextNo }, history] = await Promise.all([
    currentCanAction('LOAN_MORATORIUMS_CREATE'),
    currentCanAction('LOAN_MORATORIUMS_APPROVE'),
    currentCanAction('LOAN_MORATORIUMS_POST'),
    listWorkflowTasksForDocument('LOAN_MORATORIUM', no),
    getAdjacentMoratoriumNos(no, view),
    listLoanMoratoriumHistory(d.loan_id),
  ]);
  const isOwn = d.created_by === user.username;
  const isOpen = d.status === 'Open';
  const canEdit = isOpen && canCreate && isOwn;
  const members = canEdit ? await listActiveMembers() : [];
  const routedTask = d.status === 'Pending Approval' ? await findPendingRoutedTask('LOAN_MORATORIUM', no) : null;
  const canDecideThis = routedTask ? await isEligibleApprover(routedTask, user.id) : canApprove;
  const canCancelThis = canCreate && (routedTask?.requested_by ?? d.created_by) === user.username;
  const pendingWith = tasks.find((t) => t.status === 'PENDING')?.pending_with;
  const q = view ? `?view=${view}` : '';

  // The schedule: the live one once posted; the proposal (with what stays greyed) until then.
  let scheduleNote: string;
  let rows: { installment_no: number; due_date: string; opening_balance: number; principal_due: number; interest_due: number; principal_paid?: number; interest_paid?: number; status?: string; kept?: boolean }[] = [];
  let scheduleError: string | null = null;
  if (d.posted) {
    rows = await all<LoanScheduleRow>('SELECT * FROM loan_schedule WHERE loan_id = ? ORDER BY installment_no', d.loan_id);
    scheduleNote = `The loan's schedule since this document was posted on ${formatDate(d.posted_at)}`;
  } else {
    try {
      const { kept, planned } = await previewMoratoriumSchedule(no);
      rows = [...kept.map((r) => ({ ...r, kept: true })), ...planned];
      scheduleNote = kept.length ? `${kept.length} instalment${kept.length === 1 ? '' : 's'} before the moratorium stay as they are (greyed); the rest is replaced by the ${planned.length} below` : `${planned.length} instalments replace the whole remaining schedule`;
    } catch (e) {
      scheduleNote = '';
      scheduleError = (e as Error).message;
    }
  }

  return (
    <>
      <CardNav prevHref={prevNo ? `/loan-moratoriums/view/${prevNo}${q}` : null} nextHref={nextNo ? `/loan-moratoriums/view/${nextNo}${q}` : null} />
      <Page title={`${d.no} — ${moratoriumTypeLabel(d.type)}`}
        crumb={`${d.posted ? 'Posted' : d.status} · ${d.member_first_name} ${d.member_last_name} (${d.member_no}) · ${d.loan_no}${pendingWith ? ` · pending with ${pendingWith}` : ''}`} user={user}>
        <Toolbar>
          <Link href="/loan-moratoriums" className="btn ghost sm">← All moratoriums</Link>
          <Link href={`/loans/view/${d.loan_id}`} className="btn ghost sm">View loan</Link>
          <a className="btn ghost sm" href={`/print/loan-moratorium/${encodeURIComponent(d.no)}`} target="_blank" rel="noreferrer">Print schedule</a>
          <Spacer />
          {canEdit ? <DeleteButton no={d.no} className="btn ghost" /> : null}
          {canEdit ? <SubmitButton no={d.no} className="btn ghost" /> : null}
          {d.status === 'Pending Approval' && canCancelThis ? <CancelApprovalButton no={d.no} className="btn ghost" /> : null}
          {d.status === 'Pending Approval' && canDecideThis ? (
            <>
              {routedTask ? <DelegateButton taskId={routedTask.id} className="btn ghost" /> : null}
              <ApproveButton no={d.no} />
              <RejectButton no={d.no} className="btn ghost" />
            </>
          ) : null}
          {d.status === 'Approved' && !d.posted && canApprove ? <ReopenButton no={d.no} className="btn ghost" /> : null}
          {d.status === 'Approved' && !d.posted && canPost ? <PostButton no={d.no} className="btn" /> : null}
          <DocumentActionsMenu />
        </Toolbar>

        <EditableCard collapsible title="Reschedule details" sub={isRestructure ? 'A new term for the outstanding principal' : 'A pause, then the balance over what is left of the term'}
          canEdit={canEdit} form={<EditForm doc={d} members={members} />} badge={<Pill status={d.posted ? 'Posted' : d.status} />}>
          <div className="grid g2">
            <DefinitionList items={[
              ['Document no.', <span className="mono" key="no">{d.no}</span>],
              ['Type', <Pill tone={isRestructure ? 'info' : 'warn'} key="t">{moratoriumTypeLabel(d.type)}</Pill>],
              ['Member', <>{d.member_first_name} {d.member_last_name} <span className="mono">({d.member_no})</span></>],
              ['Loan', <><Link href={`/loans/view/${d.loan_id}`} className="mono">{d.loan_no}</Link> — {d.product_name}</>],
              ['Principal outstanding', <Money cents={d.current_principal_balance} key="p" />],
              ['Instalment before', <Money cents={d.monthly_installment} key="i" />],
              ['Last instalment before', formatDate(d.loan_repayment_end_date)],
              ['Reason', d.reason || '—'],
            ]} />
            <DefinitionList items={isRestructure ? [
              ['Restructure date', formatDate(d.restructure_date)],
              ['First instalment', formatDate(d.repayment_start_date)],
              ['New term', `${d.installments} months (product max ${d.repayment_period})`],
              ['Last instalment', formatDate(d.repayment_end_date)],
              ['New instalment', <b key="n"><Money cents={d.new_monthly_installment} /></b>],
              d.decision_reason ? ['Decision reason', d.decision_reason] : null,
            ] : [
              ['Moratorium date', formatDate(d.moratorium_date)],
              ['Pause', `${formatDate(d.moratorium_start_date)} – ${formatDate(d.moratorium_end_date)} (${d.moratorium_period} months)`],
              ['Repayments resume', formatDate(d.repayment_start_date)],
              ['Instalments after', `${d.remaining_installments} months`],
              ['Last instalment', formatDate(d.repayment_end_date)],
              ['New instalment', <b key="n"><Money cents={d.new_monthly_installment} /></b>],
              d.decision_reason ? ['Decision reason', d.decision_reason] : null,
            ]} />
          </div>
        </EditableCard>

        <CollapsibleCard title={d.posted ? 'Schedule in force' : 'Proposed schedule'} sub={scheduleNote || undefined}>
          {scheduleError ? <div className="note" style={{ color: 'var(--danger)' }}>{scheduleError}</div> : rows.length ? (
            <TableWrap>
              <thead><tr><th>#</th><th>Due</th><th className="num">Opening</th><th className="num">Principal</th><th className="num">Interest</th><th className="num">Instalment</th><th>Status</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.installment_no}-${r.due_date}`} className={r.kept ? 'muted-cell' : undefined}>
                    <td>{r.installment_no}</td>
                    <td>{formatDate(r.due_date)}</td>
                    <td className="num"><Money cents={r.opening_balance} /></td>
                    <td className="num"><Money cents={r.principal_due} /></td>
                    <td className="num"><Money cents={r.interest_due} /></td>
                    <td className="num"><b><Money cents={r.principal_due + r.interest_due} /></b></td>
                    <td>{r.status ? <Pill status={r.status} /> : <Pill tone="info">{r.kept ? 'Kept' : 'Planned'}</Pill>}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : <EmptyState icon="🗓" title="No schedule" />}
        </CollapsibleCard>

        {history.length ? (
          <CollapsibleCard title="Reschedule history" sub={`${history.length} posted on ${d.loan_no}`}>
            <TableWrap>
              <thead><tr><th>No.</th><th>Type</th><th>Window</th><th className="num">New instalment</th><th>Posted</th></tr></thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.no}>
                    <td className="mono"><Link href={`/loan-moratoriums/view/${h.no}`}>{h.no}</Link></td>
                    <td>{moratoriumTypeLabel(h.type)}</td>
                    <td>{h.type === 'RESTRUCTURE' ? `${h.installments} months from ${formatDate(h.repayment_start_date)}` : `${formatDate(h.moratorium_start_date)} – ${formatDate(h.moratorium_end_date)}`}</td>
                    <td className="num"><Money cents={h.new_monthly_installment} /></td>
                    <td>{formatDate(h.posted_at)} · {h.posted_by}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </CollapsibleCard>
        ) : null}

        <CollapsibleCard title="Document trail" sub="Who raised this, and when">
          <DefinitionList items={[
            ['Created by', d.created_by || '—'],
            ['Created on', formatDateTime(d.created_at)],
            ['Posted by', d.posted_by || '—'],
            ['Posted on', formatDate(d.posted_at)],
          ]} />
        </CollapsibleCard>

        <CollapsibleCard title="Approval details" sub={`${tasks.length} approval step${tasks.length === 1 ? '' : 's'} routed`}>
          {tasks.length ? (
            <TableWrap>
              <thead><tr><th>Sent by</th><th>Sent date</th><th>Approver</th><th>Approved on</th><th /></tr></thead>
              <tbody>
                {tasks.map((t) => (
                  <tr key={t.id}>
                    <td>{t.requested_by || '—'}</td>
                    <td>{formatDateTime(t.requested_at)}</td>
                    <td className="muted-cell">{t.decided_by || t.pending_with || '—'}</td>
                    <td>{t.decided_at ? formatDateTime(t.decided_at) : '—'}</td>
                    <td><Pill status={t.status} /></td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : <EmptyState icon="🕓" title="Not yet sent for approval" />}
        </CollapsibleCard>
      </Page>
    </>
  );
}
