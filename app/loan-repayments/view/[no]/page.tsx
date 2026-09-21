import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAction, currentCanAction } from '@/lib/session';
import { getLoanRepayment, listLoanRepaymentLines, getAdjacentRepaymentNos, type RepaymentView } from '@/lib/loanRepayments';
import { listActiveMembers } from '@/lib/members';
import { formatDate, formatDateTime } from '@/lib/format';
import { Page } from '@/components/layout/page';
import { DefinitionList, EmptyState, Pill, TableWrap, Toolbar, Spacer } from '@/components/ui/primitives';
import { CollapsibleCard } from '@/components/ui/collapsible-card';
import { Money } from '@/components/ui/money';
import { DocumentActionsMenu } from '@/components/ui/document-actions';
import { CardNav } from '@/components/ui/card-nav';
import { EditableCard } from '@/components/ui/editable-card';
import { EditHeaderForm, AddLineRow, LineRow, PostButton, DeleteButton } from '../../loan-repayment-actions';

const VIEWS: RepaymentView[] = ['open', 'posted'];

export default async function LoanRepaymentDetailPage({ params, searchParams }: {
  params: Promise<{ no: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const user = await requireAction('LOAN_REPAYMENTS_READ');
  const { no } = await params;
  const { view: viewRaw } = await searchParams;
  const view = VIEWS.includes(viewRaw as RepaymentView) ? (viewRaw as RepaymentView) : undefined;

  const r = await getLoanRepayment(no);
  if (!r) notFound();
  const [lines, canCreate, canPost, { prevNo, nextNo }] = await Promise.all([
    listLoanRepaymentLines(no),
    currentCanAction('LOAN_REPAYMENTS_CREATE'),
    currentCanAction('LOAN_REPAYMENTS_POST'),
    getAdjacentRepaymentNos(no, view),
  ]);
  const isOwn = r.created_by === user.username;
  const canEdit = !r.posted && canCreate && isOwn;
  const members = canEdit ? await listActiveMembers() : [];
  const total = Number(r.payment_amount) + Number(r.charge_amount);
  // What the inline add/edit rows may still draw on: the account's live availability less what
  // the other lines already take. The server re-checks; this only keeps the buttons honest.
  const remaining = Math.max(Number(r.account_available) - total, 0);
  const q = view ? `?view=${view}` : '';

  return (
    <>
      <CardNav prevHref={prevNo ? `/loan-repayments/view/${prevNo}${q}` : null} nextHref={nextNo ? `/loan-repayments/view/${nextNo}${q}` : null} />
      <Page title={`${r.no} — Loan Repayment`}
        crumb={`${r.posted ? 'Posted' : 'Open'} · ${r.member_first_name} ${r.member_last_name} (${r.member_no})`} user={user}>
        <Toolbar>
          <Link href="/loan-repayments" className="btn ghost sm">← All loan repayments</Link>
          <Link href={`/members/${r.member_id}`} className="btn ghost sm">View member</Link>
          <a className="btn ghost sm" href={`/print/loan-repayment/${encodeURIComponent(r.no)}`} target="_blank" rel="noreferrer">Print</a>
          <Spacer />
          {canEdit ? <DeleteButton no={r.no} className="btn ghost" /> : null}
          {!r.posted && canPost && lines.length ? <PostButton no={r.no} total={total} className="btn" /> : null}
          <DocumentActionsMenu />
        </Toolbar>

        <EditableCard collapsible title="Repayment details" sub="Who is paying, and from which account"
          canEdit={canEdit} form={<EditHeaderForm repayment={r} members={members} />}
          badge={<Pill status={r.posted ? 'Posted' : 'Open'} />}>
          <div className="grid g2">
            <DefinitionList items={[
              ['Document no.', <span className="mono" key="no">{r.no}</span>],
              ['Member', <>{r.member_first_name} {r.member_last_name} <span className="mono">({r.member_no})</span></>],
              ['Pay from', <><span className="mono">{r.account_no}</span> — {r.account_product_name}</>],
              ['Posting date', formatDate(r.posting_date)],
              ['Description', r.description || '—'],
            ]} />
            <DefinitionList items={[
              ['Account balance', <Money cents={r.account_balance} key="b" />],
              ['Available now', <Money cents={r.account_available} key="av" />],
              ['Available at capture', <Money cents={r.available_balance} key="ac" />],
              ['Payments', <Money cents={r.payment_amount} key="p" />],
              ['Charges', <Money cents={r.charge_amount} key="c" />],
              ['Total to debit', <b key="t"><Money cents={total} /></b>],
            ]} />
          </div>
        </EditableCard>

        <CollapsibleCard title="Loans to pay" sub={`${lines.length} loan${lines.length === 1 ? '' : 's'} on this document`}>
          {lines.length || canEdit ? (
            <TableWrap>
              <thead>
                <tr>
                  <th>Loan</th><th>Product</th><th className="num">Owes</th><th className="num">Payment</th><th className="num">Charge</th><th className="num" />
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => <LineRow key={l.id} no={r.no} line={l} canEdit={canEdit} available={remaining} />)}
                {canEdit ? <AddLineRow no={r.no} memberId={r.member_id} available={remaining} existingLoanIds={lines.map((l) => l.loan_id)} /> : null}
              </tbody>
              {lines.length ? (
                <tfoot>
                  <tr><th colSpan={3} className="num">Total</th><th className="num"><Money cents={r.payment_amount} /></th><th className="num"><Money cents={r.charge_amount} /></th><th /></tr>
                </tfoot>
              ) : null}
            </TableWrap>
          ) : <EmptyState icon="📄" title="No loans on this document" />}
        </CollapsibleCard>

        {r.posted ? (
          <CollapsibleCard title="Posting" sub="The journals each line raised">
            <TableWrap>
              <thead><tr><th>Loan</th><th>Repayment journal</th><th>Charge journal</th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td className="mono"><Link href={`/loans/view/${l.loan_id}`}>{l.loan_no}</Link></td>
                    <td className="mono">{l.journal_no ?? '—'}</td>
                    <td className="mono">{l.charge_journal_no ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </CollapsibleCard>
        ) : null}

        <CollapsibleCard title="Document trail" sub="Who raised this, and when">
          <DefinitionList items={[
            ['Created by', r.created_by || '—'],
            ['Created on', formatDateTime(r.created_at)],
            ['Posted by', r.posted_by || '—'],
            ['Posted on', formatDateTime(r.posted_at)],
          ]} />
        </CollapsibleCard>
      </Page>
    </>
  );
}
