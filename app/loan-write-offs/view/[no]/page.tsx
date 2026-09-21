import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAction, currentCanAction } from '@/lib/session';
import { getLoanWriteOff, getAdjacentWriteOffNos, type WriteOffView } from '@/lib/loanWriteOffs';
import { listLoanNoticeHistory, NOTICE_TYPES } from '@/lib/defaulterNotices';
import { listLoanRecoveryHistory } from '@/lib/loanRecoveries';
import { listActiveMembers } from '@/lib/members';
import { findPendingRoutedTask, isEligibleApprover, listWorkflowTasksForDocument } from '@/lib/workflow';
import { formatDate, formatDateTime } from '@/lib/format';
import { Page } from '@/components/layout/page';
import { DefinitionList, EmptyState, Pill, TableWrap, Toolbar, Spacer } from '@/components/ui/primitives';
import { CollapsibleCard } from '@/components/ui/collapsible-card';
import { Money } from '@/components/ui/money';
import { DocumentActionsMenu } from '@/components/ui/document-actions';
import { CardNav } from '@/components/ui/card-nav';
import { EditableCard } from '@/components/ui/editable-card';
import {
  EditWriteOffForm, SubmitButton, CancelApprovalButton, ApproveButton, RejectButton, DelegateButton, ReopenButton, PostButton, DeleteButton,
} from '../../loan-write-off-actions';

const VIEWS: WriteOffView[] = ['open', 'pending', 'approved', 'posted'];

export default async function LoanWriteOffDetailPage({ params, searchParams }: {
  params: Promise<{ no: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const user = await requireAction('LOAN_WRITE_OFFS_READ');
  const { no } = await params;
  const { view: viewRaw } = await searchParams;
  const view = VIEWS.includes(viewRaw as WriteOffView) ? (viewRaw as WriteOffView) : undefined;

  const w = await getLoanWriteOff(no);
  if (!w) notFound();
  const [notices, recoveries, canCreate, canApprove, canPost, tasks, { prevNo, nextNo }] = await Promise.all([
    listLoanNoticeHistory(w.loan_id),
    listLoanRecoveryHistory(w.loan_id),
    currentCanAction('LOAN_WRITE_OFFS_CREATE'),
    currentCanAction('LOAN_WRITE_OFFS_APPROVE'),
    currentCanAction('LOAN_WRITE_OFFS_POST'),
    listWorkflowTasksForDocument('LOAN_WRITE_OFF', no),
    getAdjacentWriteOffNos(no, view),
  ]);
  const isOwn = w.created_by === user.username;
  const canEdit = w.status === 'Open' && canCreate && isOwn;
  const members = canEdit ? await listActiveMembers() : [];
  const routedTask = w.status === 'Pending Approval' ? await findPendingRoutedTask('LOAN_WRITE_OFF', no) : null;
  const canDecideThis = routedTask ? await isEligibleApprover(routedTask, user.id) : canApprove;
  const canCancelThis = canCreate && (routedTask?.requested_by ?? w.created_by) === user.username;
  const pendingWith = tasks.find((t) => t.status === 'PENDING')?.pending_with;
  const total = Number(w.principal) + Number(w.interest) + Number(w.penalty);
  const q = view ? `?view=${view}` : '';

  return (
    <>
      <CardNav prevHref={prevNo ? `/loan-write-offs/view/${prevNo}${q}` : null} nextHref={nextNo ? `/loan-write-offs/view/${nextNo}${q}` : null} />
      <Page title={`${w.no} — Loan Write-off`}
        crumb={`${w.posted ? 'Posted' : w.status} · ${w.member_first_name} ${w.member_last_name} (${w.member_no}) · ${w.loan_no}${pendingWith ? ` · pending with ${pendingWith}` : ''}`} user={user}>
        <Toolbar>
          <Link href="/loan-write-offs" className="btn ghost sm">← All write-offs</Link>
          <Link href={`/loans/view/${w.loan_id}`} className="btn ghost sm">View loan</Link>
          <a className="btn ghost sm" href={`/print/loan-write-off/${encodeURIComponent(w.no)}`} target="_blank" rel="noreferrer">Print</a>
          <Spacer />
          {canEdit ? <DeleteButton no={w.no} className="btn ghost" /> : null}
          {canEdit ? <SubmitButton no={w.no} className="btn ghost" /> : null}
          {w.status === 'Pending Approval' && canCancelThis ? <CancelApprovalButton no={w.no} className="btn ghost" /> : null}
          {w.status === 'Pending Approval' && canDecideThis ? (
            <>
              {routedTask ? <DelegateButton taskId={routedTask.id} className="btn ghost" /> : null}
              <ApproveButton no={w.no} />
              <RejectButton no={w.no} className="btn ghost" />
            </>
          ) : null}
          {w.status === 'Approved' && !w.posted && canApprove ? <ReopenButton no={w.no} className="btn ghost" /> : null}
          {w.status === 'Approved' && !w.posted && canPost ? <PostButton no={w.no} total={total} className="btn" /> : null}
          <DocumentActionsMenu />
        </Toolbar>

        <EditableCard collapsible title="Write-off details" sub="The loan and what it still owes, as captured for this write-off"
          canEdit={canEdit} form={<EditWriteOffForm writeOff={w} members={members} />} badge={<Pill status={w.posted ? 'Posted' : w.status} />}>
          <div className="grid g2">
            <DefinitionList items={[
              ['Document no.', <span className="mono" key="no">{w.no}</span>],
              ['Member', <>{w.member_first_name} {w.member_last_name} <span className="mono">({w.member_no})</span></>],
              ['Loan', <><Link href={`/loans/view/${w.loan_id}`} className="mono">{w.loan_no}</Link> — {w.product_name}</>],
              ['Loan status now', <Pill status={w.loan_status} key="ls" />],
              ['Classification', `${w.classification} · ${w.days_in_arrears} days in arrears`],
              ['Posting date', formatDate(w.posting_date)],
              ['Reason', w.reason || '—'],
              w.decision_reason ? ['Decision reason', w.decision_reason] : null,
            ]} />
            <DefinitionList items={[
              ['Principal', <Money cents={w.principal} key="p" />],
              ['Interest', <Money cents={w.interest} key="i" />],
              ['Penalties', <Money cents={w.penalty} key="pe" />],
              ['Total written off', <b key="t"><Money cents={total} /></b>],
              w.posted ? ['Recovered since', <Money cents={w.recovered_after_write_off} key="r" />] : null,
              w.journal_no ? ['Journal', <span className="mono" key="j">{w.journal_no}</span>] : null,
            ]} />
          </div>
          {!w.posted ? (
            <div className="note" style={{ marginTop: 12 }}>
              Only the principal moves in the ledger — it is charged to the loan-loss allowance where the allowance covers it, otherwise to bad debts written off.
              Interest and penalties are recognised when collected, so writing them off clears the loan without a ledger entry.
            </div>
          ) : null}
        </EditableCard>

        <CollapsibleCard title="Collection steps taken" sub="Demand notices served and recoveries run on this loan before the write-off">
          {notices.length || recoveries.length ? (
            <div className="grid g2">
              <div>
                <div className="tiny muted-cell" style={{ marginBottom: 6 }}>Demand notices</div>
                {notices.length ? (
                  <TableWrap>
                    <thead><tr><th>Run</th><th>Notice</th><th className="num">Arrears then</th><th>Sent</th></tr></thead>
                    <tbody>
                      {notices.map((nl) => (
                        <tr key={nl.id}>
                          <td className="mono"><Link href={`/defaulter-notices/view/${nl.notice_no}`}>{nl.notice_no}</Link><div className="tiny muted-cell">{formatDate(nl.notice_date)}</div></td>
                          <td>{NOTICE_TYPES.find((t) => t.value === nl.notice_type)?.label}</td>
                          <td className="num"><Money cents={nl.total_arrears} /></td>
                          <td>{nl.notified ? formatDateTime(nl.notified_at) : nl.skip ? 'Skipped' : 'Not sent'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                ) : <div className="muted-cell">None served.</div>}
              </div>
              <div>
                <div className="tiny muted-cell" style={{ marginBottom: 6 }}>Recoveries</div>
                {recoveries.length ? (
                  <TableWrap>
                    <thead><tr><th>No.</th><th className="num">Recoverable</th><th className="num">Sourced</th><th>Status</th></tr></thead>
                    <tbody>
                      {recoveries.map((r) => (
                        <tr key={r.no}>
                          <td className="mono"><Link href={`/loan-recoveries/view/${r.no}`}>{r.no}</Link><div className="tiny muted-cell">{formatDate(r.posting_date)}</div></td>
                          <td className="num"><Money cents={r.total_recoverable} /></td>
                          <td className="num"><Money cents={Number(r.self_recovery_amount) + Number(r.guarantor_deposit_recovery) + Number(r.guarantor_liability_recovery)} /></td>
                          <td><Pill status={r.processed ? 'Posted' : r.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                ) : <div className="muted-cell">None run.</div>}
              </div>
            </div>
          ) : <EmptyState icon="📣" title="No notices or recoveries on this loan" sub="A write-off is normally the last step — consider serving notices and running a recovery first." />}
        </CollapsibleCard>

        <CollapsibleCard title="Document trail" sub="Who raised this, and when">
          <DefinitionList items={[
            ['Created by', w.created_by || '—'],
            ['Created on', formatDateTime(w.created_at)],
            ['Posted by', w.posted_by || '—'],
            ['Posted on', formatDateTime(w.posted_at)],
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
