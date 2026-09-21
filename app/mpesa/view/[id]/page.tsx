import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAction, currentCanAction } from '@/lib/session';
import { getMpesaTransaction } from '@/lib/mpesa';
import { listActiveMembers } from '@/lib/members';
import { formatDateTime } from '@/lib/format';
import { Page } from '@/components/layout/page';
import { DefinitionList, Pill, Toolbar, Spacer } from '@/components/ui/primitives';
import { CollapsibleCard } from '@/components/ui/collapsible-card';
import { Money } from '@/components/ui/money';
import { AllocateForm, PostNowButton, CheckStatusButton, CancelMpesaButton } from '../../mpesa-actions';

const statusTone = (s: string) => (s === 'POSTED' ? 'ok' : s === 'RECEIVED' ? 'warn' : s === 'PENDING' ? 'info' : 'bad');

export default async function MpesaDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAction('MPESA_READ');
  const { id } = await params;
  const t = await getMpesaTransaction(Number(id));
  if (!t) notFound();
  const canAllocate = await currentCanAction('MPESA_ALLOCATE');
  const members = t.status === 'RECEIVED' && canAllocate ? await listActiveMembers() : [];
  const matched = !!(t.savings_account_id || t.loan_id);
  let payload: unknown = null;
  try { payload = t.raw_payload ? JSON.parse(t.raw_payload) : null; } catch { payload = t.raw_payload; }

  return (
    <Page title={`${t.mpesa_receipt ?? `M-Pesa #${t.id}`} — ${t.kind === 'STK' ? 'Payment request' : 'Paybill receipt'}`}
      crumb={`${t.status === 'RECEIVED' ? 'Needs allocation' : t.status.toLowerCase()} · ${t.phone ?? ''} · ${formatDateTime(t.transaction_time ?? t.created_at)}`} user={user}>
      <Toolbar>
        <Link href="/mpesa" className="btn ghost sm">← All M-Pesa payments</Link>
        {t.member_id ? <Link href={`/members/${t.member_id}`} className="btn ghost sm">View member</Link> : null}
        {t.loan_id ? <Link href={`/loans/view/${t.loan_id}`} className="btn ghost sm">View loan</Link> : null}
        {t.savings_account_id ? <Link href={`/savings/${t.savings_account_id}`} className="btn ghost sm">View account</Link> : null}
        <Spacer />
        {t.status === 'PENDING' ? <CheckStatusButton id={t.id} className="btn ghost" /> : null}
        {t.status === 'RECEIVED' && matched && canAllocate ? <PostNowButton id={t.id} className="btn" /> : null}
        {(t.status === 'RECEIVED' || t.status === 'PENDING') && canAllocate ? <CancelMpesaButton id={t.id} className="btn ghost" /> : null}
      </Toolbar>

      <CollapsibleCard title="Payment" sub={t.kind === 'STK' ? 'A payment request sent to the member’s handset' : 'Money paid to the paybill from a phone'}>
        <div className="grid g2">
          <DefinitionList items={[
            ['Status', <Pill key="s" tone={statusTone(t.status)}>{t.status === 'RECEIVED' ? 'needs allocation' : t.status.toLowerCase()}</Pill>],
            ['Receipt', <span className="mono" key="r">{t.mpesa_receipt ?? '—'}</span>],
            ['Amount', <b key="a"><Money cents={t.amount} /></b>],
            ['From', <>{t.phone ?? '—'}{t.payer_name ? ` · ${t.payer_name}` : ''}</>],
            ['Reference typed / sent', <span className="mono" key="ref">{t.account_reference ?? '—'}</span>],
            ['Transaction time', formatDateTime(t.transaction_time ?? t.created_at)],
            t.result_desc ? ['M-Pesa result', `${t.result_code ?? ''} ${t.result_desc}`.trim()] : null,
          ]} />
          <DefinitionList items={[
            ['Member', t.member_no ? <>{t.member_first_name} {t.member_last_name} <span className="mono">({t.member_no})</span></> : <span className="muted-cell">not matched</span>],
            ['Into', t.loan_no ? <>Loan <span className="mono">{t.loan_no}</span></> : t.account_no ? <><span className="mono">{t.account_no}</span> — {t.account_product_name}</> : <span className="muted-cell">not matched</span>],
            ['Matching note', t.match_note || '—'],
            t.journal_no ? ['Journal', <span className="mono" key="j">{t.journal_no}</span>] : null,
            t.posted_at ? ['Posted', `${formatDateTime(t.posted_at)} by ${t.posted_by ?? ''}`] : null,
            t.checkout_request_id ? ['Checkout request', <span className="mono tiny" key="c">{t.checkout_request_id}</span>] : null,
            ['Recorded', `${formatDateTime(t.created_at)}${t.created_by ? ` by ${t.created_by}` : ''}`],
          ]} />
        </div>
      </CollapsibleCard>

      {t.status === 'RECEIVED' && canAllocate ? (
        <CollapsibleCard title={matched ? 'Re-allocate' : 'Allocate'} sub={matched ? 'The match is set but posting was refused — pick another account or loan, or post as is' : 'Point this payment at the right member account or loan; it posts as soon as it is allocated'}>
          <AllocateForm id={t.id} members={members} initialMemberId={t.member_id} />
        </CollapsibleCard>
      ) : null}

      {payload ? (
        <CollapsibleCard title="What Safaricom sent" sub="The raw callback, kept for the trail" defaultCollapsed>
          <pre className="tiny mono" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2)}</pre>
        </CollapsibleCard>
      ) : null}
    </Page>
  );
}
