/* Admin Centre tabs — crm. Rendered by app/admin/[[...tab]]/page.tsx; moved out of it so each area reads on its own. */
import { listActiveSavingsProducts } from '@/lib/admin';
import { listPostableAccounts } from '@/lib/gl';
import { listAccountInstructions } from '@/lib/accountInstructions';
import { listMemberCategories, getMemberCategoryDefaultAccounts, listCounties, listSubCounties } from '@/lib/pool';
import { Card, CardHead, EmptyState, Pill, TableWrap, Toolbar, Spacer } from '@/components/ui/primitives';
import { MemberCategoryFormButton, MemberCategoryRow } from '../member-category-form';
import { CountyFormButton, CountyRow } from '../county-form';
import { AccountInstructionFormButton, DeleteAccountInstructionButton } from '../account-instruction-form';

export async function AccountInstructionsTab() {
  const rows = await listAccountInstructions();
  return (
    <>
      <Toolbar>
        <span className="tiny muted-cell">
          The dropdown a member picks from at registration. Members can still add their own free-text
          instruction for anything unusual.
        </span>
        <Spacer />
        <AccountInstructionFormButton>Add instruction</AccountInstructionFormButton>
      </Toolbar>
      <Card>
        <CardHead title="Account Instructions"
          sub="Predefined operating instructions for member accounts" />
        {rows.length ? (
          <TableWrap>
            <thead>
              <tr>
                <th>Code</th><th>Instruction</th><th className="num">Sort</th><th>Status</th><th className="num" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{r.code}</td>
                  <td>{r.description}</td>
                  <td className="num">{r.sort}</td>
                  <td>{r.active ? <Pill tone="ok">Active</Pill> : <Pill tone="">Inactive</Pill>}</td>
                  <td className="num">
                    <span className="inline" style={{ gap: 4 }}>
                      <AccountInstructionFormButton row={r} className="btn sm ghost">Edit</AccountInstructionFormButton>
                      <DeleteAccountInstructionButton id={r.id} />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="📋" title="No predefined instructions" sub="Add the standard ones your SACCO uses" />}
      </Card>
    </>
  );
}


/* ------------------------------------------------------- Finance: shared master data
 *
 * Payment Terms, Payment Methods and the two Posting Groups are admin master data that the
 * Customer and Vendor cards, the Receipt and the Payment Voucher all relate to — so they are
 * defined once here rather than inside whichever module happened to need them first. The forms
 * themselves are the Receivables / Payables ones, reused rather than reimplemented.
 */

export async function MemberCategoriesTab() {
  const [categories, accounts, products] = await Promise.all([
    listMemberCategories(), listPostableAccounts(), listActiveSavingsProducts(),
  ]);
  const defaultAccountsByCategory = Object.fromEntries(
    await Promise.all(categories.map(async (c) => [c.id, await getMemberCategoryDefaultAccounts(c.id)] as const)),
  );

  return (
    <>
      <Toolbar>
        <Spacer />
        <MemberCategoryFormButton accounts={accounts} savingsProducts={products}>
          Add category
        </MemberCategoryFormButton>
      </Toolbar>
      <Card>
        <CardHead
          title="Member categories"
          sub="Classifies members and drives their registration fee and default savings accounts"
        />
        {categories.length ? (
          <TableWrap>
            <thead>
              <tr>
                <th>Code</th><th>Description</th><th>Type</th><th className="num">Registration fee</th>
                <th>Fee account</th><th className="num">Default accounts</th><th className="num">Members</th>
                <th>Status</th><th className="num" />
              </tr>
            </thead>
            <tbody>
              {categories.map((c) => (
                <MemberCategoryRow
                  key={c.id}
                  category={c}
                  defaultAccounts={defaultAccountsByCategory[c.id]}
                  accounts={accounts}
                  savingsProducts={products}
                />
              ))}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="🏷" title="No member categories yet" />}
      </Card>
    </>
  );
}

export async function CountiesTab() {
  const [counties, subCounties] = await Promise.all([listCounties(), listSubCounties()]);

  return (
    <>
      <Toolbar>
        <Spacer />
        <CountyFormButton>Add county</CountyFormButton>
      </Toolbar>
      <Card>
        <CardHead title="Counties" sub="Kenya's counties and sub-counties with their codes (019 = Nyeri) — feeds the County and Sub-county fields on member, employee and collateral forms" />
        {counties.length ? (
          <TableWrap>
            <thead>
              <tr>
                <th>Name</th><th className="num">Sub-counties</th><th className="num">Members</th>
                <th>Status</th><th className="num" />
              </tr>
            </thead>
            <tbody>
              {counties.map((c) => (
                <CountyRow key={c.id} county={c} subCounties={subCounties} />
              ))}
            </tbody>
          </TableWrap>
        ) : <EmptyState icon="🗺" title="No counties yet" />}
      </Card>
    </>
  );
}
