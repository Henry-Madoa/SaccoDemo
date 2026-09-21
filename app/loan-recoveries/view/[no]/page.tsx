import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAction, currentCanAction } from '@/lib/session';
import {
  getLoanRecovery, listLoanRecoveryAccounts, listLoanRecoveryLines, getAdjacentRecoveryNos, type RecoveryView,
} from '@/lib/loanRecoveries';
import { listLoanNoticeHistory, NOTICE_TYPES } from '@/lib/defaulterNotices';
import { listActiveMembers } from '@/lib/members';
import { listActiveLoanProducts } from '@/lib/admin';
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
  EditRecoveryForm, ApportionButton, AccountRow, AddAccountRow, GuarantorLineRow, SubmitButton, CancelApprovalButton, ApproveButton,
  RejectButton, DelegateButton, ReopenButton, PostButton, DeleteButton,
} from '../../loan-recovery-actions';

const VIEWS: RecoveryView[] = ['open', 'pending', 'approved', 'processed'];

export default async function LoanRecoveryDetailPage({ params, searchParams }: {
  params: Promise<{ no: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const user = await requireAction('LOAN_RECOVERIES_READ');
  const { no } = await params;
  const { view: viewRaw } = await searchParams;
  const view = VIEWS.includes(viewRaw as RecoveryView) ? (viewRaw as RecoveryView) : undefined;

  const r = await getLoanRecovery(no);
  if (!r) notFound();
  const [accounts, lines, notices, canCreate, canApprove, canPost, tasks, { prevNo, nextNo }] = await Promise.all([
    listLoanRecoveryAccounts(no),
    listLoanRecoveryLines(no),
    listLoanNoticeHistory(r.loan_id),
    currentCanAction('LOAN_RECOVERIES_CREATE'),
    currentCanAction('LOAN_RECOVERIES_APPROVE'),
    currentCanAction('LOAN_RECOVERIES_POST'),
    listWorkflowTasksForDocument('LOAN_RECOVERY', no),
    getAdjacentRecoveryNos(no, view),
  ]);
  const isOwn = r.created_by === user.username;
  const isOpen = r.status === 'Open';
  const canEdit = isOpen && canCreate && isOwn;
  const [members, products] = canEdit ? await Promise.all([listActiveMembers(), listActiveLoanProducts()]) : [[], []];
  const routedTask = r.status === 'Pending Approval' ? await findPendingRoutedTask('LOAN_RECOVERY', no) : null;
  const canDecideThis = routedTask ? await isEligibleApprover(routedTask, user.id) : canApprove;
  const canCancelThis = canCreate && (routedTask?.requested_by ?? r.created_by) === user.username;
  const pendingWith = tasks.find((t) => t.status === 'PENDING')?.pending_with;
  const sourced = Number(r.self_recovery_amount) + Number(r.guarantor_deposit_recovery) + Number(r.guarantor_liability_recovery);
  const shortfall = Number(r.total_recoverable) - sourced;
  const q = view ? `?view=${view}` : '';

  return (
    <>
      <CardNav prevHref={prevNo ? `/loan-recoveries/view/${prevNo}${q}` : null} nextHref={nextNo ? `/loan-recoveries/view/${nextNo}${q}` : null} />
      <Page title={`${r.no} — Loan Recovery`}
        crumb={`${r.processed ? 'Posted' : r.status} · ${r.member_first_name} ${r.member_last_name} (${r.member_no}) · ${r.loan_no}${pendingWith ? ` · pending with ${pendingWith}` : ''}`} user={user}>
        <Toolbar>
          <Link href="/loan-recoveries" className="btn ghost sm">← All recoveries</Link>
          <Link href={`/loans/view/${r.loan_id}`} className="btn ghost sm">View loan</Link>
          <a className="btn ghost sm" href={`/print/loan-recovery/${encodeURIComponent(r.no)}`} target="_blank" rel="noreferrer">Print</a>
          <Spacer />
          {canEdit ? <DeleteButton no={r.no} className="btn ghost" /> : null}
          {canEdit ? <ApportionButton no={r.no} className="btn ghost" /> : null}
          {canEdit && sourced > 0 ? <SubmitButton no={r.no} className="btn ghost" /> : null}
          {r.status === 'Pending Approval' && canCancelThis ? <CancelApprovalButton no={r.no} className="btn ghost" /> : null}
          {r.status === 'Pending Approval' && canDecideThis ? (
            <>
              {routedTask ? <DelegateButton taskId={routedTask.id} className="btn ghost" /> : null}
              <ApproveButton no={r.no} />
              <RejectButton no={r.no} className="btn ghost" />
            </>
          ) : null}
          {r.status === 'Approved' && !r.processed && canApprove ? <ReopenButton no={r.no} className="btn ghost" /> : null}
          {r.status === 'Approved' && !r.processed && canPost ? <PostButton no={r.no} total={sourced} className="btn" /> : null}
          <DocumentActionsMenu />
        </Toolbar>

        <EditableCard collapsible title="Recovery details" sub="What the loan owes at the posting date, and where it will be taken from"
          canEdit={canEdit} form={<EditRecoveryForm recovery={r} members={members} />} badge={<Pill status={r.processed ? 'Posted' : r.status} />}>
          <div className="grid g2">
            <DefinitionList items={[
              ['Document no.', <span className="mono" key="no">{r.no}</span>],
              ['Member', <>{r.member_first_name} {r.member_last_name} <span className="mono">({r.member_no})</span></>],
              ['Loan', <><Link href={`/loans/view/${r.loan_id}`} className="mono">{r.loan_no}</Link> — {r.product_name}</>],
              ['Posting date', formatDate(r.posting_date)],
              ['Reason', r.reason || '—'],
              r.decision_reason ? ['Decision reason', r.decision_reason] : null,
            ]} />
            <DefinitionList items={[
              ['Loan balance due', <Money cents={r.loan_balance} key="lb" />],
              ['Accrued interest', <Money cents={r.accrued_interest} key="ai" />],
              ['Total recoverable', <b key="tr"><Money cents={r.total_recoverable} /></b>],
              ["Member's deposits", <Money cents={r.member_deposits} key="md" />],
              ['From own deposits', <Money cents={r.self_recovery_amount} key="s" />],
              ['From guarantors', <Money cents={Number(r.guarantor_deposit_recovery) + Number(r.guarantor_liability_recovery)} key="g" />],
              [shortfall > 0 ? 'Still unsourced' : 'Sourced', <b key="sf"><Money cents={shortfall > 0 ? shortfall : sourced} /></b>],
              r.journal_no ? ['Journal', <span className="mono" key="j">{r.journal_no}</span>] : null,
            ]} />
          </div>
        </EditableCard>

        <CollapsibleCard title="Own deposit accounts" sub="The member's non-withdrawable deposits, taken first">
          {accounts.length || canEdit ? (
            <TableWrap>
              <thead><tr><th>Account</th><th>Product</th><th className="num">Balance now</th><th className="num">Recover</th><th className="num" /></tr></thead>
              <tbody>
                {accounts.map((a) => <AccountRow key={a.id} no={r.no} account={a} canEdit={canEdit} />)}
                {canEdit ? <AddAccountRow no={r.no} memberId={r.member_id} existingAccountIds={accounts.map((a) => a.savings_account_id)} /> : null}
              </tbody>
              {accounts.length ? <tfoot><tr><th colSpan={3} className="num">Total</th><th className="num"><Money cents={r.self_recovery_amount} /></th><th /></tr></tfoot> : null}
            </TableWrap>
          ) : <EmptyState icon="🏦" title="No deposit accounts on this recovery" sub="Apportion the loan balance to fill these in." />}
        </CollapsibleCard>

        <CollapsibleCard title="Guarantors" sub="Each guarantor's share of the shortfall — from their deposits, or as a liability loan raised on them">
          {lines.length ? (
            <TableWrap>
              <thead><tr><th>Guarantor</th><th className="num">Their deposits</th><th className="num">Guaranteed</th><th>How</th><th className="num">Recover</th><th>Liability loan</th><th className="num" /></tr></thead>
              <tbody>{lines.map((l) => <GuarantorLineRow key={l.id} no={r.no} line={l} products={products} canEdit={canEdit} />)}</tbody>
              <tfoot><tr><th colSpan={4} className="num">Total</th><th className="num"><Money cents={Number(r.guarantor_deposit_recovery) + Number(r.guarantor_liability_recovery)} /></th><th colSpan={2} /></tr></tfoot>
            </TableWrap>
          ) : <EmptyState icon="🤝" title="No guarantors on this recovery" sub={shortfall > 0 ? 'The member’s deposits do not cover the balance — apportion to bring the guarantors in.' : 'The member’s own deposits cover the whole balance.'} />}
        </CollapsibleCard>

        <CollapsibleCard title="Demand notices served" sub={`${notices.length} notice${notices.length === 1 ? '' : 's'} on ${r.loan_no}`}>
          {notices.length ? (
            <TableWrap>
              <thead><tr><th>Run</th><th>Notice date</th><th>Notice</th><th className="num">Arrears then</th><th className="num">Days</th><th>Sent</th></tr></thead>
              <tbody>
                {notices.map((nl) => (
                  <tr key={nl.id}>
                    <td className="mono"><Link href={`/defaulter-notices/view/${nl.notice_no}`}>{nl.notice_no}</Link></td>
                    <td>{formatDate(nl.notice_date)}</td>
                    <td>{NOTICE_TYPES.find((t) => t.value === nl.notice_type)?.label}</td>
                    <td className="num"><Money cents={nl.total_arrears} /></td>
                    <td className="num">{nl.defaulted_days}</td>
                    <td>{nl.notified ? formatDateTime(nl.notified_at) : nl.skip ? 'Skipped' : 'Not sent'}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : <EmptyState icon="✉" title="No demand notices have been issued on this loan" />}
        </CollapsibleCard>

        <CollapsibleCard title="Document trail" sub="Who raised this, and when">
          <DefinitionList items={[
            ['Created by', r.created_by || '—'],
            ['Created on', formatDateTime(r.created_at)],
            ['Posted by', r.processed_by || '—'],
            ['Posted on', formatDateTime(r.processed_at)],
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
