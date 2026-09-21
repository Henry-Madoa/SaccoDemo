/*
 * The three demand letters — AL Rep52204055 "Defaulter 1st Notice", Rep52204056 "Defaulter 2nd
 * Notice", Rep52204057 "Defaulter 3rd Notice" — laid out as their RDL layouts are:
 *
 *   page header   company picture, name, "P.O Box <Address> - <Post Code>", Email, Phone, Website
 *   body          Notice Date / Notice Reference · "To:" name, e-mail, phone · "Dear <First Name>,"
 *                 "RE: <n> - LOAN DEFAULT NOTICE - <PRODUCT> - KES: <Approved Amount>"
 *                 the notice's paragraphs with the loan's figures inline
 *                 "Yours faithfully," · the Company Information signature · "The Chief Executive
 *                 Officer, <Company Name>"
 *   2nd / 3rd     a "CC:" table of the loan's guarantors — #, Member No, Member Name, Guaranteed Amount
 *
 * One document per notice line, addressed "<notice no>-<loan id>", so the same builder serves the
 * Print button and the e-mail (lib/defaulterNotices.ts sends the rendered letter as the body).
 */
import { esc, printBrand, documentMoney, type PrintDocument } from './documentPrint.ts';
import { formatDate } from './format.ts';
import { getOrg } from './org.ts';
import { imageSrc } from './cloudinary.ts';
import { getDefaulterNotice, listDefaulterNoticeLines, NOTICE_TYPES } from './defaulterNotices.ts';
import { all, one } from './db.ts';
import type { Cents, IsoDate } from './types.ts';

interface LoanForLetter {
  loan_no: string; product_name: string; principal: Cents; disbursed_date: IsoDate | null; installment: Cents;
  principal_balance: Cents; interest_balance: Cents; penalty_balance: Cents; last_pay_date: IsoDate | null;
  member_no: string; first_name: string; last_name: string; phone: string | null; email: string | null;
}

export async function buildDefaulterNoticePrint(key: string): Promise<PrintDocument | null> {
  const dash = key.lastIndexOf('-');
  if (dash < 0) return null;
  const noticeNo = key.slice(0, dash);
  const loanId = Number(key.slice(dash + 1));
  const notice = await getDefaulterNotice(noticeNo);
  if (!notice) return null;
  const line = (await listDefaulterNoticeLines(noticeNo)).find((l) => l.loan_id === loanId);
  if (!line) return null;
  const [brand, org] = await Promise.all([printBrand(), getOrg()]);
  if (!brand || !org) return null;
  const money = documentMoney(brand, null);
  const loan = await one<LoanForLetter>(
    `SELECT l.loan_no, p.name AS product_name, l.principal, l.disbursed_date, l.installment, l.principal_balance, l.interest_balance,
            l.penalty_balance, (SELECT MAX(t.value_date) FROM txn t WHERE t.loan_id = l.id AND t.txn_type = 'REPAYMENT') AS last_pay_date,
            m.member_no, m.first_name, m.last_name, m.phone, m.email
     FROM loan l JOIN loan_product p ON p.id = l.product_id JOIN member m ON m.id = l.member_id WHERE l.id = ?`, loanId,
  );
  if (!loan) return null;
  const guarantors = await all<{ member_no: string; first_name: string; last_name: string; amount: Cents }>(
    `SELECT m.member_no, m.first_name, m.last_name, g.amount FROM loan_guarantor g JOIN member m ON m.id = g.member_id
     WHERE g.loan_id = ? AND g.status = 'COMMITTED' AND m.id <> ? ORDER BY m.member_no`, loanId, line.member_id,
  );
  const type = line.notice_type;
  const ordinal = NOTICE_TYPES.find((t) => t.value === type)?.ordinal ?? '1st';
  const re = `${type === '1ST' ? '1ST' : ordinal} - LOAN DEFAULT NOTICE`;
  // AL: "Loan Balance" is the loan's outstanding balance; "Interest Due" its interest balance.
  const balance = Number(loan.principal_balance) + Number(loan.interest_balance) + Number(loan.penalty_balance);
  const issued = loan.disbursed_date ? formatDate(loan.disbursed_date) : '—';
  const lastPay = loan.last_pay_date ? formatDate(loan.last_pay_date) : 'not on record';
  const b = (s: string) => `<b>${esc(s)}</b>`;

  const para: string[] = [];
  if (type === '1ST') {
    para.push(`As the above subject refers, this notice is hereby issued to you following the default of Loan no ${b(loan.loan_no)} of ${b(money(Number(loan.principal)))} issued on ${b(issued)} whose outstanding loan balance is ${b(money(balance))}, has an outstanding Principal of ${b(money(Number(loan.principal_balance)))} and Interest Due ${b(money(Number(loan.interest_balance)))}. Your loan has been in arrears for ${b(`${line.defaulted_days} days`)} and its last repayment date was ${b(lastPay)}.`);
    para.push('Kindly regularize your account by making payment to clear all the outstanding balances (loan and interest arrears) within thirty (30) days from the date of this letter, failure to which we will be left with no other option but to commence recovery of the outstanding debt from your deposits and loan guarantors.');
  } else if (type === '2ND') {
    para.push(`As the above subject refers, this 2nd notice is hereby issued to you following your continued default of Loan no ${b(loan.loan_no)} of ${b(money(Number(loan.principal)))} issued on ${b(issued)} whose outstanding loan balance is ${b(money(balance))} which has remained unpaid despite an earlier notice(s).`);
    para.push(`In reference to ${esc(brand.name)} credit policy, we shall proceed to recover the outstanding amount due from your SACCO deposits (Non-withdrawable / Withdrawable deposit) and your Loan guarantors (also copied) in the next 120 days from the date of this notice if you remain non-responsive to notices requiring you to remedy your debt status position.`);
    para.push('Kindly take this as a further reminder to regularize your account by making payment to clear all the outstanding arrears, failure to which we will be left with no other option but to commence recovery of the outstanding debt.');
  } else {
    para.push(`As the above subject refers, this 3rd notice is hereby issued to you and your loan guarantors (also copied) to inform you that in line with ${esc(brand.name)} credit policy, we have recovered the defaulted Loan no ${b(loan.loan_no)} of ${b(money(Number(loan.principal)))} issued on ${b(issued)} whose outstanding loan balance as at ${b(formatDate(notice.notice_date))} is ${b(money(balance))}.`);
    para.push('The recovery follows earlier notices relating to the subject loan sent to the loanee and its guarantors.');
    para.push('This action has been taken at your own risk as to legal costs and other consequences arising thereof. Consequently, we shall proceed to list/share the negative information status with the CRB in line with regulation 50(1) of the Credit Reference Bureau (CRB) Regulations, 2013.');
  }

  const signature = imageSrc(org.ceo_signature, { width: 240, height: 90, crop: 'fit' });
  const headerLines = [
    org.postal_address ? `P.O Box ${org.postal_address}${org.city ? ` - ${org.city}` : ''}` : org.physical_address,
    org.email ? `Email : ${org.email}` : null,
    org.phone_primary ? `Phone : ${org.phone_primary}` : null,
    org.website ? `Website : ${org.website}` : null,
  ].filter((l): l is string => !!l);

  const doc: PrintDocument = {
    brand,
    title: re,
    subtitle: `${notice.no} · ${formatDate(notice.notice_date)}`,
    parties: [], meta: [], columns: [], rows: [], totals: [],
    footnote: `${brand.name} · Loan default notice ${ordinal} · ${notice.no} · ${loan.loan_no}`,
  };
  doc.custom_html = `
  <header class="dn-head">
    ${brand.logo ? `<img class="dn-logo" src="${esc(brand.logo)}" alt="" />` : ''}
    <div class="dn-company">
      <div class="dn-org">${esc(brand.name)}</div>
      ${headerLines.map((l) => `<div>${esc(l)}</div>`).join('')}
    </div>
  </header>
  <div class="dp-rule"></div>
  <div class="dp-rule-2"></div>
  <div class="dn-letter">
    <table class="dn-ref"><tr>
      <td><b>Notice Date :</b> ${esc(formatDate(notice.notice_date))}</td>
      <td class="dn-right"><b>Notice Reference :</b> ${esc(notice.no)}</td>
    </tr></table>
    <div class="dn-to">
      <div><b>To:</b></div>
      <div>${esc(`${loan.first_name} ${loan.last_name}`)}</div>
      ${loan.email ? `<div>${esc(loan.email)}</div>` : ''}
      ${loan.phone ? `<div>${esc(loan.phone)}</div>` : ''}
      <div class="dn-muted">Member No. ${esc(loan.member_no)}</div>
    </div>
    <p>Dear ${esc(loan.first_name)},</p>
    <p class="dn-re">RE: ${esc(re)} - ${esc(loan.product_name.toUpperCase())} - KES: ${esc(money(Number(loan.principal)).replace(/^[^\d]*/, ''))}</p>
    ${para.map((p) => `<p>${p}</p>`).join('')}
    <p>Yours faithfully,</p>
    <div class="dn-sign">
      ${signature ? `<img class="dn-sig" src="${esc(signature)}" alt="" />` : '<div class="dn-sig-line"></div>'}
      <div><b>The Chief Executive Officer,</b></div>
      ${org.ceo_name ? `<div>${esc(org.ceo_name)}</div>` : ''}
      <div>${esc(brand.name)}</div>
    </div>
    ${type !== '1ST' ? `
    <div class="dn-cc">
      <div><b>CC:</b></div>
      ${guarantors.length ? `
      <table class="dn-guarantors">
        <thead><tr><th>#</th><th>Member No</th><th>Member Name</th><th class="dn-right">Guaranteed Amount</th></tr></thead>
        <tbody>${guarantors.map((g, i) => `<tr><td>${i + 1}</td><td>${esc(g.member_no)}</td><td>${esc(`${g.first_name} ${g.last_name}`)}</td><td class="dn-right">${esc(money(Number(g.amount)))}</td></tr>`).join('')}</tbody>
      </table>` : '<div class="dn-muted">No guarantors on record for this loan.</div>'}
    </div>` : ''}
  </div>`;
  doc.custom_css = `
  /* The logo sits above the society's details rather than beside them, so the letterhead text
     starts on the same left margin as the letter body below it. */
  .dn-head { display: block; margin-bottom: 3mm; }
  .dn-logo { width: 22mm; height: 22mm; object-fit: contain; object-position: left center; display: block; margin-bottom: 2mm; }
  .dn-company { font-size: 10pt; line-height: 1.45; }
  .dn-org { font-size: 14pt; font-weight: 700; color: ${brand.primary}; }
  .dn-letter { font-size: 11pt; line-height: 1.55; margin-top: 6mm; }
  .dn-ref { width: 100%; margin-bottom: 6mm; }
  .dn-right { text-align: right; }
  .dn-to { margin-bottom: 6mm; }
  .dn-muted { color: #666; font-size: 10pt; }
  .dn-re { font-weight: 700; text-decoration: underline; margin: 4mm 0; }
  .dn-sign { margin-top: 10mm; }
  .dn-sig { height: 22mm; object-fit: contain; display: block; margin-bottom: 1mm; }
  .dn-sig-line { width: 60mm; border-bottom: 1px solid #333; height: 12mm; margin-bottom: 2mm; }
  .dn-cc { margin-top: 10mm; font-size: 10pt; }
  .dn-guarantors { width: 100%; border-collapse: collapse; margin-top: 2mm; }
  .dn-guarantors th, .dn-guarantors td { border: 1px solid #cfd6dd; padding: 1.5mm 3mm; text-align: left; }
  .dn-guarantors th { background: #f3f5f7; font-weight: 600; }`;
  return doc;
}

/** Every letter of a run, one per line of `type` (or all), for a batch print. */
export async function buildDefaulterNoticeBatch(noticeNo: string, type?: string | null): Promise<PrintDocument[]> {
  const lines = await listDefaulterNoticeLines(noticeNo, { type: (type as '1ST' | '2ND' | '3RD') || null });
  const docs: PrintDocument[] = [];
  for (const l of lines) {
    if (l.skip) continue;
    const d = await buildDefaulterNoticePrint(`${noticeNo}-${l.loan_id}`);
    if (d) docs.push(d);
  }
  return docs;
}
