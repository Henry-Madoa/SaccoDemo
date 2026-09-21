/* Admin Centre tabs — fosa. Rendered by app/admin/[[...tab]]/page.tsx; moved out of it so each area reads on its own. */
import { getOrg } from '@/lib/org';
import { listUsers } from '@/lib/admin';
import { listPostableAccounts, listActiveBankAccounts } from '@/lib/gl';
import { listTellerSetups } from '@/lib/tellerSetup';
import { listDenominations } from '@/lib/denominations';
import { listActiveTransactionCharges } from '@/lib/charges';
import { listChequeTypes } from '@/lib/chequeTypes';
import { Card, CardHead, EmptyState, Pill, TableWrap, Toolbar, Spacer } from '@/components/ui/primitives';
import { Money } from '@/components/ui/money';
import { TellerSetupFormButton, DeleteTellerSetupButton } from '../teller-setup-form';
import { DenominationFormButton } from '../denomination-form';
import { ChequeTypeFormButton } from '../../bankers-cheques/cheque-type-form';
import { ExternalChequeTypeFormButton } from '../../cheque-deposits/cheque-type-form';

export async function DenominationsTab() {
  const [rows, org] = await Promise.all([listDenominations(), getOrg()]);
  return (
    <>
      <Toolbar>
        <span className="tiny">
          Denomination validation is currently <b>{org?.validate_cash_denomination ? 'ON' : 'OFF'}</b>
          {' '}(Company Information → Cash &amp; Tellering)
        </span>
        <Spacer />
        <DenominationFormButton>Add denomination</DenominationFormButton>
      </Toolbar>
      <Card>
        <CardHead title="Cash Denominations" sub="The note & coin rows in the teller breakdown grid" />
        {rows.length ? (
          <TableWrap>
            <thead>
              <tr><th>Code</th><th>Description</th><th className="num">Value</th><th>Status</th><th className="num">Order</th><th className="num" /></tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td className="mono">{d.code}</td>
                  <td>{d.description}</td>
                  <td className="num"><Money cents={d.value} /></td>
                  <td><Pill tone={d.active ? 'ok' : ''}>{d.active ? 'Active' : 'Inactive'}</Pill></td>
                  <td className="num">{d.sort_order}</td>
                  <td className="num"><DenominationFormButton row={d} className="btn sm ghost">Edit</DenominationFormButton></td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="🪙" title="No denominations defined" />}
      </Card>
    </>
  );
}

export async function TellerSetupTab() {
  const [rows, bankAccounts, users] = await Promise.all([
    listTellerSetups(), listActiveBankAccounts(), listUsers(),
  ]);
  const userOptions = users.map((u) => ({ value: u.username, label: `${u.username} — ${u.full_name}` }));
  const accountOptions = bankAccounts
    .filter((b) => b.account_type === 'TILL' || b.account_type === 'TREASURY')
    .map((b) => ({ value: b.id, label: `${b.code} — ${b.name}`, type: b.account_type }));

  return (
    <>
      <Toolbar>
        <Spacer />
        <TellerSetupFormButton userOptions={userOptions} accountOptions={accountOptions}>Add teller setup</TellerSetupFormButton>
      </Toolbar>
      <Card>
        <CardHead title="Teller Setup" sub="Which cash account each user operates, and its capacity / approval limits" />
        {rows.length ? (
          <TableWrap>
            <thead>
              <tr>
                <th>User</th><th>Type</th><th>Cash account</th>
                <th className="num">Min capacity</th><th className="num">Max capacity</th>
                <th className="num">Approval limit</th><th className="num" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{r.user_username}</td>
                  <td><Pill tone={r.setup_type === 'TREASURY' ? 'accent' : 'info'}>{r.setup_type}</Pill></td>
                  <td><span className="mono">{r.bank_account_code}</span> — {r.bank_account_name}</td>
                  <td className="num"><Money cents={r.min_capacity} /></td>
                  <td className="num"><Money cents={r.max_capacity} /></td>
                  <td className="num">{r.setup_type === 'TELLER' ? <Money cents={r.approval_limit} /> : '—'}</td>
                  <td className="num">
                    <div className="inline" style={{ justifyContent: 'flex-end' }}>
                      <TellerSetupFormButton userOptions={userOptions} accountOptions={accountOptions} row={r} className="btn sm ghost">Edit</TellerSetupFormButton>
                      <DeleteTellerSetupButton id={r.id} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState icon="🧑‍💼" title="No teller setups yet"
            sub="Add a TELLER setup pointing a user at a till, or a TREASURY setup pointing at the vault." />
        )}
      </Card>
    </>
  );
}

export async function BankersChequeTypesTab() {
  const [types, glAccounts, charges] = await Promise.all([
    listChequeTypes('BANKERS'), listPostableAccounts(), listActiveTransactionCharges(),
  ]);
  const glOptions = glAccounts.map((a) => ({ id: a.id, code: a.code, name: a.name }));
  const chargeOptions = charges.map((c) => ({ id: c.id, code: c.code, description: c.description }));
  return (
    <>
      <Toolbar>
        <Spacer />
        <ChequeTypeFormButton glAccounts={glOptions} charges={chargeOptions}>Add cheque type</ChequeTypeFormButton>
      </Toolbar>
      <Card>
        <CardHead title={`${types.length} banker's cheque type${types.length === 1 ? '' : 's'}`}
          sub="Ceiling, clearing G/L account and clearing charge for cheques the SACCO sells" />
        {types.length ? (
          <TableWrap>
            <thead>
              <tr><th>Code</th><th>Description</th><th className="num">Max. amount</th><th>Clearing account</th><th>Clearing charge</th><th>Status</th><th className="num">Issued</th><th className="num" /></tr>
            </thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.id}>
                  <td className="mono">{t.code}</td>
                  <td>{t.description}</td>
                  <td className="num">{t.maximum_amount > 0 ? <Money cents={t.maximum_amount} /> : '—'}</td>
                  <td className="mono">{t.clearing_gl_account_code}<div className="tiny">{t.clearing_gl_account_name}</div></td>
                  <td className="mono">{t.clearing_charge_code || '—'}</td>
                  <td><Pill status={t.status} /></td>
                  <td className="num">{t.cheques_issued}</td>
                  <td className="num">
                    <ChequeTypeFormButton glAccounts={glOptions} charges={chargeOptions} row={t} className="btn sm ghost">Edit</ChequeTypeFormButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="🧾" title="No banker's cheque types defined" />}
      </Card>
    </>
  );
}

export async function ExternalChequeTypesTab() {
  const [types, glAccounts, charges] = await Promise.all([
    listChequeTypes('EXTERNAL'), listPostableAccounts(), listActiveTransactionCharges(),
  ]);
  const glOptions = glAccounts.map((a) => ({ id: a.id, code: a.code, name: a.name }));
  const chargeOptions = charges.map((c) => ({ id: c.id, code: c.code, description: c.description }));
  return (
    <>
      <Toolbar>
        <Spacer />
        <ExternalChequeTypeFormButton glAccounts={glOptions} charges={chargeOptions}>Add cheque type</ExternalChequeTypeFormButton>
      </Toolbar>
      <Card>
        <CardHead title={`${types.length} external cheque type${types.length === 1 ? '' : 's'}`}
          sub="Clearing account, charges and maturity period for third-party cheques members bank" />
        {types.length ? (
          <TableWrap>
            <thead>
              <tr><th>Code</th><th>Description</th><th>Maturity</th><th className="num">Max.</th><th>Clearing acc.</th><th>Clearing / Express / Bounce</th><th>Status</th><th className="num">Used</th><th className="num" /></tr>
            </thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.id}>
                  <td className="mono">{t.code}</td>
                  <td>{t.description}</td>
                  <td>{t.in_house ? 'In-house' : `${t.maturity_days}d`}</td>
                  <td className="num">{t.maximum_amount > 0 ? <Money cents={t.maximum_amount} /> : '—'}</td>
                  <td className="mono">{t.clearing_gl_account_code}</td>
                  <td className="mono tiny">{(t.clearing_charge_code || '—')} / {(t.express_charge_code || '—')} / {(t.bouncing_charge_code || '—')}</td>
                  <td><Pill status={t.status} /></td>
                  <td className="num">{t.cheques_issued}</td>
                  <td className="num">
                    <ExternalChequeTypeFormButton glAccounts={glOptions} charges={chargeOptions} row={t} className="btn sm ghost">Edit</ExternalChequeTypeFormButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="🧾" title="No external cheque types defined" />}
      </Card>
    </>
  );
}
