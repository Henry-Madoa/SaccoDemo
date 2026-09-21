'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card } from '@/components/ui/primitives';
import { Field, readForm } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast';
import { saveOrganisation } from '@/app/actions/admin';
import { GlAccountSelect, type GlAccountSelectOption } from '@/components/ui/gl-account-select';
import type { BankAccount, LoanProduct, Organisation, TransactionCharge } from '@/lib/types';

/**
 * Sacco Setup — the society's own operating rules, as opposed to who the society IS (that is
 * Company Information) or how the ledger behaves (General Ledger Setup).
 *
 * Membership, guarantorship and cash handling all live on the same `organisation` singleton, so
 * this saves through the same action Company Information does; splitting them is a matter of
 * which screen an administrator goes to, not of where the values are kept.
 */
export function SaccoSetupForm({ org, charges, loanProducts, glAccounts, bankAccounts }: {
  org: Organisation; charges: TransactionCharge[]; loanProducts: LoanProduct[]; glAccounts: GlAccountSelectOption[]; bankAccounts: Pick<BankAccount, 'id' | 'code' | 'name'>[];
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [instantWithdrawalChargeId, setInstantWithdrawalChargeId] = useState(String(org.instant_withdrawal_charge_id ?? ''));
  const [interAccountTransferChargeId, setInterAccountTransferChargeId] = useState(String(org.inter_account_transfer_charge_id ?? ''));
  const [loanRepaymentChargeId, setLoanRepaymentChargeId] = useState(String(org.loan_repayment_charge_id ?? ''));
  const [defaulterLoanProductId, setDefaulterLoanProductId] = useState(String(org.defaulter_loan_product_id ?? ''));
  const [impairmentExpenseId, setImpairmentExpenseId] = useState(String(org.loan_impairment_expense_account_id ?? ''));
  const [lossAllowanceId, setLossAllowanceId] = useState(String(org.loan_loss_allowance_account_id ?? ''));
  const [writeOffAccountId, setWriteOffAccountId] = useState(String(org.loan_write_off_account_id ?? ''));
  const [badDebtRecoveryId, setBadDebtRecoveryId] = useState(String(org.bad_debt_recovery_account_id ?? ''));
  const [tillShortageId, setTillShortageId] = useState(String(org.till_shortage_account_id ?? ''));
  const [tillOverageId, setTillOverageId] = useState(String(org.till_overage_account_id ?? ''));
  const [mpesaBankId, setMpesaBankId] = useState(String(org.mpesa_bank_account_id ?? ''));

  const save = async () => {
    const form = formRef.current;
    if (!form || !form.reportValidity()) return;
    setBusy(true);
    try {
      const res = await saveOrganisation(readForm(form));
      if (!res.ok) { toast('Could not save', res.error, 'err'); return; }
      toast('Sacco Setup saved', 'The change is live across the system', 'ok');
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form ref={formRef} onSubmit={(e) => { e.preventDefault(); save(); }}>
      <Card>
        <h3>Membership</h3>
        <div className="card-sub">Member Exit&apos;s notice period, and when an inactive member is marked Dormant.</div>
        <div className="grid g2">
          <Field name="member_exit_notice_days" label="Exit notice period (days)" type="number" step="1"
            defaultValue={org.member_exit_notice_days ?? 30}
            hint="A member exit cannot be processed before this many days after it was opened" />
          <Field name="dormancy_days" label="Dormancy period (days)" type="number" step="1"
            defaultValue={org.dormancy_days ?? 90}
            hint="No money in a member's Non-Withdrawable Deposit account for this many days flips them Active → Dormant (Setup Pool → General → System Automation)" />
        </div>
        <SearchableSelect name="instant_withdrawal_charge_id" label="Instant withdrawal charge"
          items={charges} getValue={(c) => String(c.id)} getLabel={(c) => `${c.code} — ${c.description}`}
          value={instantWithdrawalChargeId} onChange={setInstantWithdrawalChargeId}
          placeholder="Search charge code or description…" emptyText="No matching charges"
          hint="Auto-applied on Member Exit when Instant Withdrawal is checked" />
        <SearchableSelect name="inter_account_transfer_charge_id" label="Inter-account transfer charge"
          items={charges} getValue={(c) => String(c.id)} getLabel={(c) => `${c.code} — ${c.description}`}
          value={interAccountTransferChargeId} onChange={setInterAccountTransferChargeId}
          placeholder="Search charge code or description…" emptyText="No matching charges"
          hint="Auto-applied to every inter-account transfer, deducted from the source account. Leave blank to fall back to the charge configured for type ‘Acc. Transfer’." />
      </Card>

      <Card>
        <h3>Guarantorship</h3>
        <div className="card-sub">
          How much of their own deposits a member can put up as security — for other
          members&apos; loans, and for their own.
        </div>
        <div className="grid g2">
          <Field name="guarantor_multiplier" label="Guarantor multiplier" type="number" step="0.1"
            defaultValue={org.guarantor_multiplier ?? 1}
            hint="Deposits × this = how much of OTHER members' loans a member qualifies to guarantee" />
          <Field name="self_guarantor_multiplier" label="Self guarantor multiplier" type="number" step="0.1"
            defaultValue={org.self_guarantor_multiplier ?? 1}
            hint="Deposits × this = how much of a member's OWN loan their own deposits can secure" />
        </div>
      </Card>

      <Card>
        <h3>Loan Collections</h3>
        <div className="card-sub">
          The Loan Repayment document&apos;s charge, the product a guarantor&apos;s share of a defaulted
          loan is raised on, and who is copied on every demand notice.
        </div>
        <SearchableSelect name="loan_repayment_charge_id" label="Loan repayment charge"
          items={charges} getValue={(c) => String(c.id)} getLabel={(c) => `${c.code} — ${c.description}`}
          value={loanRepaymentChargeId} onChange={setLoanRepaymentChargeId}
          placeholder="Search charge code or description…" emptyText="No matching charges"
          hint="Applied to every line of a Loan Repayment document, on the amount paid, and deducted from the same account. Leave blank for no charge." />
        <SearchableSelect name="defaulter_loan_product_id" label="Defaulter loan product"
          items={loanProducts} getValue={(p) => String(p.id)} getLabel={(p) => `${p.code} — ${p.name}`}
          value={defaulterLoanProductId} onChange={setDefaulterLoanProductId}
          placeholder="Search loan products…" emptyText="No matching products"
          hint="A Loan Recovery raises a Guarantor Liability Loan on this product for each guarantor's share of the shortfall" />
        <Field name="credit_department_email" label="Credit department e-mail" type="email"
          defaultValue={org.credit_department_email ?? ''}
          hint="Copied on every 1st, 2nd and 3rd demand notice sent to a defaulting member" />
      </Card>

      <Card>
        <h3>Provisioning &amp; Write-offs</h3>
        <div className="card-sub">
          The accounts the monthly loan-loss provision moves between, and where a written-off loan
          and any later recovery on it are posted.
        </div>
        <div className="grid g2">
          <GlAccountSelect name="loan_impairment_expense_account_id" label="Impairment expense" accounts={glAccounts}
            value={impairmentExpenseId} onChange={setImpairmentExpenseId}
            hint="Debited (or credited on a release) by the monthly provisioning run" />
          <GlAccountSelect name="loan_loss_allowance_account_id" label="Allowance for loan losses" accounts={glAccounts}
            value={lossAllowanceId} onChange={setLossAllowanceId}
            hint="The contra-asset the provision is carried in; a write-off draws on it when set" />
          <GlAccountSelect name="loan_write_off_account_id" label="Bad debts written off" accounts={glAccounts}
            value={writeOffAccountId} onChange={setWriteOffAccountId}
            hint="Debited by a write-off when no allowance account is set (or the allowance is exhausted)" />
          <GlAccountSelect name="bad_debt_recovery_account_id" label="Bad debts recovered" accounts={glAccounts}
            value={badDebtRecoveryId} onChange={setBadDebtRecoveryId}
            hint="Credited when a member pays against a loan that was written off" />
        </div>
      </Card>

      <Card>
        <h3>Cash &amp; Tellering</h3>
        <div className="card-sub">
          The General Ledger Setup &ldquo;Validate Cash Denomination&rdquo; rule, applied to the
          FOSA counter, and where a till closing books a count that differs from the ledger.
        </div>
        <Field name="validate_cash_denomination" label="Validate cash denomination" type="checkbox"
          defaultValue={org.validate_cash_denomination ? 1 : 0}
          hint="When on, a Cash Management movement or a teller deposit/withdrawal cannot be submitted or posted unless its denomination breakdown totals exactly the amount" />
        <div className="grid g2" style={{ marginTop: 12 }}>
          <GlAccountSelect name="till_shortage_account_id" label="Till shortages" accounts={glAccounts}
            value={tillShortageId} onChange={setTillShortageId}
            hint="Debited at end of day when the drawer holds less than the ledger says — a receivable from the teller until made good" />
          <GlAccountSelect name="till_overage_account_id" label="Till overages" accounts={glAccounts}
            value={tillOverageId} onChange={setTillOverageId}
            hint="Credited at end of day when the drawer holds more than the ledger says" />
          <SearchableSelect id="f_mpesa_bank" name="mpesa_bank_account_id" label="M-Pesa paybill account" items={bankAccounts}
            getValue={(b) => String(b.id)} getLabel={(b) => `${b.code} — ${b.name}`} value={mpesaBankId} onChange={setMpesaBankId}
            placeholder="Search bank/cashbook account…" emptyText="No bank accounts" hint="The bank account holding the paybill float — debited by every M-Pesa receipt" />
        </div>
      </Card>

      <div className="inline" style={{ justifyContent: 'flex-end' }}>
        <button type="submit" className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save Sacco Setup'}</button>
      </div>
    </form>
  );
}
