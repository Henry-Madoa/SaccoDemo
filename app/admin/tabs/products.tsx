/* Admin Centre tabs — products. Rendered by app/admin/[[...tab]]/page.tsx; moved out of it so each area reads on its own. */
import Link from 'next/link';
import { listSavingsProducts, listLoanProducts, listActiveSavingsProducts } from '@/lib/admin';
import { listCollateralTypes } from '@/lib/collateralTypes';
import { listFixedDepositTypes } from '@/lib/fixedDepositTypes';
import { listSalaryAppraisalParameters } from '@/lib/salaryAppraisal';
import { listEmployers } from '@/lib/employers';
import { listPostableAccounts } from '@/lib/gl';
import { listCharges, listTransactionCharges, getTransactionCharge } from '@/lib/charges';
import { sectorTree } from '@/lib/economicSectors';
import { listLoanProductCharges } from '@/lib/loanProductCharges';
import { Card, CardHead, EmptyState, Pill, Stat, TableWrap, Toolbar, Spacer } from '@/components/ui/primitives';
import { CollapsibleCard } from '@/components/ui/collapsible-card';
import { Money } from '@/components/ui/money';
import { SavingsProductButton, LoanProductButton } from '../product-forms';
import { CollateralTypeButton } from '../collateral-type-form';
import { FixedDepositTypeButton } from '../fixed-deposit-type-form';
import { SalaryAppraisalParameterFormButton } from '../salary-appraisal-parameter-form';
import { EmployerFormButton } from '../employer-form';
import { SectorFormButton, SubsectorFormButton, SubsubsectorFormButton, DeleteSubsectorButton, SubsubsectorChip } from '../sector-form';
import { ChargeFormButton } from '../charge-form';
import { TransactionChargeFormButton } from '../transaction-charge-form';
import { CHARGE_TRANSACTION_TYPES } from '@/lib/constants';

export async function SavingsProductsTab() {
  const [rows, accounts] = await Promise.all([listSavingsProducts(), listPostableAccounts()]);

  return (
    <>
      <Toolbar>
        <Spacer />
        <SavingsProductButton accounts={accounts}>Add product</SavingsProductButton>
      </Toolbar>
      <Card>
        <CardHead
          title="Savings and deposit products"
          sub="Every product maps to a GL control account, so the subsidiary ledger always reconciles"
        />
        <TableWrap>
          <thead>
            <tr>
              <th>Code</th><th>Product</th><th>Category</th><th className="num">Interest</th>
              <th className="num">Min. balance</th><th>Withdrawals</th><th>Loan base</th>
              <th>GL control</th><th className="num">Accounts</th><th className="num">Portfolio</th>
              <th className="num" />
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td className="mono">{p.code}</td>
                <td><b>{p.name}</b></td>
                <td>{p.category}</td>
                <td className="num">{p.interest_rate}%</td>
                <td className="num"><Money cents={p.min_balance} decimals={0} /></td>
                <td>{p.allow_withdrawal ? <Pill tone="ok">ALLOWED</Pill> : <Pill>RESTRICTED</Pill>}</td>
                <td>{p.is_loanable_base ? <Pill tone="info">YES</Pill> : '—'}</td>
                <td className="mono tiny">{p.gl_control_code || ''}</td>
                <td className="num">{p.accounts}</td>
                <td className="num"><Money cents={p.portfolio} decimals={0} /></td>
                <td className="num">
                  <SavingsProductButton product={p} accounts={accounts} className="btn sm ghost">
                    Edit
                  </SavingsProductButton>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
    </>
  );
}

export async function LoanProductsTab() {
  const [rows, accounts, charges] = await Promise.all([
    listLoanProducts(), listPostableAccounts(), listCharges(),
  ]);
  const chargeLinesByProduct = await Promise.all(rows.map((p) => listLoanProductCharges(p.id)));

  return (
    <>
      <Toolbar>
        <Spacer />
        <LoanProductButton charges={charges} accounts={accounts}>Add product</LoanProductButton>
      </Toolbar>
      <Card>
        <CardHead
          title="Loan products"
          sub="Product parameters drive eligibility, pricing, schedules and posting"
        />
        <TableWrap>
          <thead>
            <tr>
              <th>Code</th><th>Product</th><th className="num">Rate</th><th>Method</th>
              <th className="num">Max term</th><th className="num">Multiplier</th><th className="num">Charges</th>
              <th className="num">Live loans</th><th className="num">Portfolio</th><th className="num" />
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={p.id}>
                <td className="mono">{p.code}</td>
                <td><b>{p.name}</b></td>
                <td className="num">{p.interest_rate}%</td>
                <td>{p.interest_method}</td>
                <td className="num">{p.max_term_months}m</td>
                <td className="num">{p.deposit_multiplier}×</td>
                <td className="num">
                  {chargeLinesByProduct[i].length
                    ? `${chargeLinesByProduct[i].length} configured`
                    : 'None configured'}
                </td>
                <td className="num">{p.active_loans}</td>
                <td className="num"><Money cents={p.portfolio} decimals={0} /></td>
                <td className="num">
                  <LoanProductButton
                    product={p} chargeLines={chargeLinesByProduct[i]} charges={charges} accounts={accounts}
                    className="btn sm ghost"
                  >
                    Edit
                  </LoanProductButton>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
    </>
  );
}

export async function CollateralTypesTab() {
  const rows = await listCollateralTypes();

  return (
    <>
      <Toolbar>
        <Spacer />
        <CollateralTypeButton>Add collateral type</CollateralTypeButton>
      </Toolbar>
      <Card>
        <CardHead
          title="Collateral types"
          sub="Each type's loan-to-value multiplier drives the realisable security value of anything pledged under it"
        />
        {rows.length ? (
          <TableWrap>
            <thead>
              <tr>
                <th>Code</th><th>Description</th><th>Category</th><th className="num">LTV multiplier</th>
                <th className="num">Applications</th><th>Status</th><th className="num" />
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="mono">{t.code}</td>
                  <td><b>{t.description}</b></td>
                  <td>{t.category === 'VEHICLE' ? 'Vehicle' : 'Real Estate'}</td>
                  <td className="num">{t.value_multiplier}%</td>
                  <td className="num">{t.applications}</td>
                  <td><Pill status={t.status} /></td>
                  <td className="num">
                    <CollateralTypeButton collateralType={t} className="btn sm ghost">Edit</CollateralTypeButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="🏠" title="No collateral types yet" sub="Add one before collateral can be pledged against it" />}
      </Card>
    </>
  );
}

export async function SalaryParamsTab() {
  const rows = await listSalaryAppraisalParameters();

  return (
    <>
      <Toolbar>
        <Spacer />
        <SalaryAppraisalParameterFormButton>Add parameter</SalaryAppraisalParameterFormButton>
      </Toolbar>
      <Card>
        <CardHead
          title="Salary appraisal parameters"
          sub="Predefined payslip line items — every active one is auto-added to a salary-based loan product's Salary Appraisal card"
        />
        {rows.length ? (
          <TableWrap>
            <thead>
              <tr><th>Code</th><th>Name</th><th>Type</th><th>Special type</th><th>Status</th><th className="num" /></tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.code}</td>
                  <td><b>{p.name}</b></td>
                  <td>{p.type === 'EARNING' ? 'Earning' : 'Deduction'}</td>
                  <td>{p.special_type === 'BASIC_SALARY' ? <Pill tone="info">BASIC SALARY</Pill> : '—'}</td>
                  <td><Pill status={p.status} /></td>
                  <td className="num">
                    <SalaryAppraisalParameterFormButton parameter={p} className="btn sm ghost">Edit</SalaryAppraisalParameterFormButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="🧾" title="No salary appraisal parameters yet" sub="Add earning and deduction codes before turning a loan product Salary based" />}
      </Card>
    </>
  );
}

export async function FixedDepositTypesTab() {
  const [rows, products, accounts] = await Promise.all([
    listFixedDepositTypes(), listActiveSavingsProducts(), listPostableAccounts(),
  ]);

  return (
    <>
      <Toolbar>
        <Spacer />
        <FixedDepositTypeButton products={products} accounts={accounts}>Add fixed deposit type</FixedDepositTypeButton>
      </Toolbar>
      <Card>
        <CardHead
          title="Fixed deposit types"
          sub="Interest rate bounds, calc method and the GL accounts a term deposit of this type posts to"
        />
        {rows.length ? (
          <TableWrap>
            <thead>
              <tr>
                <th>Code</th><th>Description</th><th>Rate range</th><th>Calc type</th><th>Linked product</th>
                <th className="num">Fixed deposits</th><th>Status</th><th className="num" />
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="mono">{t.code}</td>
                  <td><b>{t.description}</b></td>
                  <td>{t.min_interest_rate}% – {t.max_interest_rate}%</td>
                  <td>{t.interest_calc_type === 'REDUCING' ? 'Reducing balance' : 'Flat rate'}</td>
                  <td>{t.linked_product_name}</td>
                  <td className="num">{t.fixed_deposits}</td>
                  <td><Pill status={t.status} /></td>
                  <td className="num">
                    <FixedDepositTypeButton fdType={t} products={products} accounts={accounts} className="btn sm ghost">Edit</FixedDepositTypeButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="🏛" title="No fixed deposit types yet" sub="Add one before a member can open a fixed deposit" />}
      </Card>
    </>
  );
}

/** Economic Sectors — AL Tab52204077-79. The three-level SASRA classification a loan carries
 *  (Sector Code / Sub Sector Code / Sub-Subsector Code), feeding the Sectorial Lending Return. */
export async function SectorsTab() {
  const tree = await sectorTree();
  const subCount = tree.reduce((n, s) => n + s.subsectors.length, 0);
  const subSubCount = tree.reduce((n, s) => n + s.subsectors.reduce((m, ss) => m + ss.subsubsectors.length, 0), 0);
  const classified = tree.reduce((n, s) => n + s.loans, 0);

  if (!tree.length) {
    return (
      <Card>
        <Toolbar><Spacer /><SectorFormButton>Add sector</SectorFormButton></Toolbar>
        <EmptyState icon="🗂" title="No economic sectors defined"
          sub="Add the sectors used in your SASRA Sectorial Lending Return" />
      </Card>
    );
  }

  return (
    <>
      <div className="grid g4 stack-2">
        <Stat small label="Sectors" value={tree.length} />
        <Stat small label="Sub-sectors" value={subCount} />
        <Stat small label="Sub-subsectors" value={subSubCount} />
        <Stat small label="Loans classified" value={classified} />
      </div>

      <Toolbar>
        <Spacer />
        <SectorFormButton>Add sector</SectorFormButton>
      </Toolbar>

      {tree.map((sector) => {
        const sectorSubSubs = sector.subsectors.reduce((m, ss) => m + ss.subsubsectors.length, 0);
        return (
          <CollapsibleCard
            key={sector.code}
            defaultCollapsed
            title={<><span className="pill">{sector.code}</span> {sector.name}</>}
            sub={[
              `${sector.subsectors.length} sub-sector${sector.subsectors.length === 1 ? '' : 's'}`,
              `${sectorSubSubs} sub-subsector${sectorSubSubs === 1 ? '' : 's'}`,
              sector.loans ? `${sector.loans} loan${sector.loans === 1 ? '' : 's'}` : null,
            ].filter(Boolean).join(' · ')}
          >
            <Toolbar>
              <Spacer />
              <SectorFormButton row={sector} className="btn sm ghost">Edit sector</SectorFormButton>
              <SubsectorFormButton sectorCode={sector.code} className="btn sm">Add sub-sector</SubsectorFormButton>
            </Toolbar>

            {sector.subsectors.length ? sector.subsectors.map((sub) => (
              <Card key={sub.id} className="inset">
                <div className="inline" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <span className="pill info">{sub.code}</span> <b>{sub.name}</b>
                  </div>
                  <div className="inline" style={{ gap: 4, flexShrink: 0 }}>
                    <SubsubsectorFormButton sectorCode={sector.code} subsectorCode={sub.code} className="btn sm ghost">+ Sub-subsector</SubsubsectorFormButton>
                    <SubsectorFormButton sectorCode={sector.code} row={sub} className="btn sm ghost">Edit</SubsectorFormButton>
                    <DeleteSubsectorButton id={sub.id} className="btn sm ghost" />
                  </div>
                </div>
                {sub.subsubsectors.length ? (
                  <div className="chip-row" style={{ marginTop: 8 }}>
                    {sub.subsubsectors.map((sss) => (
                      <SubsubsectorChip key={sss.id} sectorCode={sector.code} subsectorCode={sub.code} row={sss} />
                    ))}
                  </div>
                ) : <div className="tiny muted-cell" style={{ marginTop: 6 }}>No sub-subsectors</div>}
              </Card>
            )) : <EmptyState icon="🌱" title="No sub-sectors yet" sub="Add one to start classifying loans within this sector" />}
          </CollapsibleCard>
        );
      })}
    </>
  );
}

export async function EmployersTab() {
  const rows = await listEmployers();

  return (
    <>
      <Toolbar>
        <Spacer />
        <EmployerFormButton>Add employer</EmployerFormButton>
      </Toolbar>
      <Card>
        <CardHead
          title="Employers"
          sub="Members linked to an employer can be pulled into a Checkoff & Salary Processing batch for it"
        />
        {rows.length ? (
          <TableWrap>
            <thead>
              <tr><th>Code</th><th>Name</th><th>Phone</th><th>Email</th><th className="num">Members</th><th>Status</th><th className="num" /></tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td className="mono"><Link href={`/employers/view/${e.id}`}>{e.code}</Link></td>
                  <td><b>{e.name}</b></td>
                  <td>{e.phone || '—'}</td>
                  <td>{e.email || '—'}</td>
                  <td className="num">{e.member_count}</td>
                  <td><Pill status={e.status} /></td>
                  <td className="num">
                    <Link href={`/employers/view/${e.id}`} className="btn sm ghost">View</Link>{' '}
                    <EmployerFormButton employer={e} className="btn sm ghost">Edit</EmployerFormButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="💼" title="No employers yet" sub="Add one before a checkoff/salary batch can find its members" />}
      </Card>
    </>
  );
}

export async function TransactionChargesTab() {
  const [charges, accounts, list, savingsProducts] = await Promise.all([
    listCharges(), listPostableAccounts(), listTransactionCharges(), listActiveSavingsProducts(),
  ]);
  const details = await Promise.all(list.map((t) => getTransactionCharge(t.id)));
  const typeLabel = (t: string): string => CHARGE_TRANSACTION_TYPES.find((o) => o.value === t)?.label ?? t;

  return (
    <>
      <Toolbar>
        <Spacer />
        <TransactionChargeFormButton charges={charges} accounts={accounts} savingsProducts={savingsProducts}>
          Add transaction charge
        </TransactionChargeFormButton>
      </Toolbar>
      <Card>
        <CardHead
          title="Transaction charges"
          sub="Code is the unique identifier — several charges can share a transaction type (e.g. a standard vs. a waived fee); each one's components run in priority order when it applies"
        />
        {list.length ? (
          <TableWrap>
            <thead>
              <tr>
                <th>Code</th><th>Description</th><th>Transaction type</th>
                <th className="num">Components</th><th>Status</th><th className="num" />
              </tr>
            </thead>
            <tbody>
              {list.map((t, i) => {
                const detail = details[i];
                return (
                  <tr key={t.id}>
                    <td className="mono">{t.code}</td>
                    <td>{t.description}</td>
                    <td>{typeLabel(t.transaction_type)}</td>
                    <td className="num">{detail?.components.length ?? 0}</td>
                    <td><Pill status={t.status} /></td>
                    <td className="num">
                      {detail ? (
                        <TransactionChargeFormButton
                          transactionCharge={detail} charges={charges} accounts={accounts}
                          savingsProducts={savingsProducts} className="btn sm ghost"
                        >
                          Edit
                        </TransactionChargeFormButton>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState icon="💳" title="No transaction charges yet" sub="Configure one to charge a fee when that transaction type happens" />
        )}
      </Card>
    </>
  );
}

export async function ChargesMasterTab() {
  const charges = await listCharges();

  return (
    <>
      <Toolbar>
        <Spacer />
        <ChargeFormButton>Add charge</ChargeFormButton>
      </Toolbar>
      <Card>
        <CardHead title="Charge codes" sub="Reusable fee codes a transaction charge's components pick from" />
        {charges.length ? (
          <TableWrap>
            <thead>
              <tr><th>Code</th><th>Description</th><th>Status</th><th className="num" /></tr>
            </thead>
            <tbody>
              {charges.map((c) => (
                <tr key={c.id}>
                  <td className="mono">{c.code}</td>
                  <td>{c.description}</td>
                  <td><Pill status={c.status} /></td>
                  <td className="num">
                    <ChargeFormButton charge={c} className="btn sm ghost">Edit</ChargeFormButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="💳" title="No charges yet" />}
      </Card>
    </>
  );
}
