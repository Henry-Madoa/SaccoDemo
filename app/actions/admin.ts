'use server';

import { revalidatePath } from 'next/cache';
import { requireAction } from '@/lib/session';
import { actionResult } from '@/lib/errors';
import * as admin from '@/lib/admin';
import * as profiles from '@/lib/profiles';
import * as userPerms from '@/lib/userPermissions';
import { updateOrg, updateTheme } from '@/lib/org';
import { unlockUser } from '@/lib/auth';
import { disableTwoFactor } from '@/lib/totp';
import { toCents } from '@/lib/format';
import type { LoanProductChargeDraft } from '@/lib/loanProductCharges';
import type {
  ActionResult, FormValues, Organisation, PermissionTableOption, Role, SavingsProduct,
  LoanProduct, Theme, ThemeTokens, UserPermissionMatrix, UserStatus,
} from '@/lib/types';
import type { DesiredPermissionRow } from '@/lib/userPermissions';

/* --------------------------------------------------------------- company */
/** Lift a sign-in lockout by hand (Admin Centre → Users). */
/** Clears a user's two-factor enrolment (a lost phone) — they sign in with the password alone, and re-enrol if their permission set requires it. */
export async function resetTwoFactorRequest(userId: number): Promise<ActionResult<{ reset: true }>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_USER_MANAGE');
    await disableTwoFactor(userId, user);
    revalidatePath('/admin');
    return { reset: true };
  });
}

export async function unlockUserRequest(userId: number): Promise<ActionResult<{ unlocked: true }>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_USER_MANAGE');
    await unlockUser(userId, user);
    revalidatePath('/admin');
    return { unlocked: true };
  });
}

export async function saveOrganisation(values: FormValues): Promise<ActionResult<Organisation>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_ORG_MANAGE');
    const org = await updateOrg({
      ...values,
      fy_start_month: Number(values.fy_start_month),
      fy_start_day: Number(values.fy_start_day),
      guarantor_multiplier: Number(values.guarantor_multiplier) || 1,
      self_guarantor_multiplier: Number(values.self_guarantor_multiplier) || 1,
      member_exit_notice_days: Number(values.member_exit_notice_days) || 30,
      dormancy_days: Number(values.dormancy_days) || 90,
      instant_withdrawal_charge_id: values.instant_withdrawal_charge_id ? Number(values.instant_withdrawal_charge_id) : null,
      inter_account_transfer_charge_id: values.inter_account_transfer_charge_id ? Number(values.inter_account_transfer_charge_id) : null,
      allow_posting_from: String(values.allow_posting_from || '').trim() || null,
      allow_posting_to: String(values.allow_posting_to || '').trim() || null,
      validate_cash_denomination: Number(values.validate_cash_denomination) ? 'true' : 'false',
      receipt_approval_limit: Math.round(Number(values.receipt_approval_limit || 0) * 100),
      petty_cash_limit: Math.round(Number(values.petty_cash_limit || 0) * 100),
      max_outstanding_imprests: Number(values.max_outstanding_imprests ?? 1) || 0,
      imprest_control_account_id: values.imprest_control_account_id ? Number(values.imprest_control_account_id) : null,
      imprest_surrender_period: String(values.imprest_surrender_period || '14D').trim() || '14D',
      loan_repayment_charge_id: values.loan_repayment_charge_id ? Number(values.loan_repayment_charge_id) : null,
      defaulter_loan_product_id: values.defaulter_loan_product_id ? Number(values.defaulter_loan_product_id) : null,
      credit_department_email: String(values.credit_department_email || '').trim() || null,
      loan_impairment_expense_account_id: values.loan_impairment_expense_account_id ? Number(values.loan_impairment_expense_account_id) : null,
      loan_loss_allowance_account_id: values.loan_loss_allowance_account_id ? Number(values.loan_loss_allowance_account_id) : null,
      loan_write_off_account_id: values.loan_write_off_account_id ? Number(values.loan_write_off_account_id) : null,
      bad_debt_recovery_account_id: values.bad_debt_recovery_account_id ? Number(values.bad_debt_recovery_account_id) : null,
      till_shortage_account_id: values.till_shortage_account_id ? Number(values.till_shortage_account_id) : null,
      till_overage_account_id: values.till_overage_account_id ? Number(values.till_overage_account_id) : null,
      mpesa_bank_account_id: values.mpesa_bank_account_id ? Number(values.mpesa_bank_account_id) : null,
    }, user);
    // The society's name, logo and currency appear in the shell on every page.
    revalidatePath('/', 'layout');
    return org;
  });
}

/* ------------------------------------------------------------- appearance */
export async function saveTheme(tokens: ThemeTokens, preset: string): Promise<ActionResult<Theme>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_THEME_MANAGE');
    const theme = await updateTheme({ tokens, preset }, user);
    revalidatePath('/', 'layout');
    return theme;
  });
}

/* ------------------------------------------------------------------ users */
/** Create returns the new id; update just confirms. The caller only needs "it worked". */
export type SaveUserResult = { id: number } | { updated: true };

export async function saveUser(id: number | null, values: FormValues): Promise<ActionResult<SaveUserResult>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_USER_MANAGE');
    // The profile / permission-set chips each post one comma-separated hidden field; an empty
    // string is a deliberate "none", absent (undefined) leaves the current set alone.
    const csvIds = (v: unknown): number[] | undefined => (v === undefined
      ? undefined
      : String(v).split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0));
    const body = {
      username: String(values.username || ''),
      full_name: String(values.full_name || ''),
      email: String(values.email || '') || null,
      phone: String(values.phone || '') || null,
      role_id: Number(values.role_id) || null,
      status: (values.status as UserStatus) || null,
      // An empty box means "leave the password alone", not "set it to empty".
      password: String(values.password || '') || null,
      profileIds: csvIds(values.profileIds),
      permissionSetIds: csvIds(values.permissionSetIds),
      company_code: values.company_code === undefined ? undefined : String(values.company_code || '') || null,
    };
    const result = id ? await admin.updateUser(id, body, user) : await admin.createUser(body, user);
    revalidatePath('/admin/users');
    revalidatePath('/', 'layout');
    return result;
  });
}

/* -------------------------------------------------------- role centre profiles */
export async function saveProfileRequest(id: number | null, values: FormValues): Promise<ActionResult<{ id: number }>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_PROFILES_MANAGE');
    const res = await profiles.saveProfile({
      id,
      code: String(values.code || ''),
      name: String(values.name || ''),
      description: String(values.description || ''),
      roleCentre: String(values.roleCentre || 'SUPER'),
      icon: String(values.icon || ''),
      sort: Number(values.sort) || 0,
    }, user);
    revalidatePath('/admin/pool/general/profiles');
    revalidatePath('/', 'layout');
    return res;
  });
}

export async function deleteProfileRequest(code: string): Promise<ActionResult<null>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_PROFILES_MANAGE');
    await profiles.deleteProfile(code, user);
    revalidatePath('/admin/pool/general/profiles');
    revalidatePath('/', 'layout');
    return null;
  });
}

/* ------------------------------------------------------------------ roles */
export async function saveRole(
  id: number | null,
  values: FormValues,
  lines: admin.RoleLineInput[],
): Promise<ActionResult<{ id?: number } | Role>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_ROLE_MANAGE');
    const body = {
      name: String(values.name || ''),
      description: String(values.description || '') || null,
      lines,
      requireTwoFactor: !!Number(values.require_two_factor ?? 0),
    };
    const result = id ? await admin.updateRole(id, body, user) : await admin.createRole(body, user);
    revalidatePath('/admin/roles');
    // Editing a permission set changes the sidebar and access of everyone holding it.
    revalidatePath('/', 'layout');
    return result;
  });
}

export async function listPermissionTablesAction(): Promise<ActionResult<PermissionTableOption[]>> {
  return actionResult(async () => {
    await requireAction('ADMIN_ROLE_MANAGE');
    return admin.listPermissionTables();
  });
}

/* --------------------------------------------------- per-user permission overrides */
export async function fetchUserPermissionMatrix(userId: number): Promise<ActionResult<UserPermissionMatrix>> {
  return actionResult(async () => {
    await requireAction('ADMIN_USER_MANAGE');
    return userPerms.getUserPermissionMatrix(userId);
  });
}

export async function saveUserPermissionsRequest(
  userId: number, rows: DesiredPermissionRow[],
): Promise<ActionResult<{ overrides: number }>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_USER_MANAGE');
    const res = await userPerms.setUserPermissions(userId, rows, user);
    revalidatePath('/admin/users');
    revalidatePath('/', 'layout');
    return res;
  });
}

export async function resetUserPermissionsRequest(userId: number): Promise<ActionResult<null>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_USER_MANAGE');
    await userPerms.resetUserPermissions(userId, user);
    revalidatePath('/admin/users');
    revalidatePath('/', 'layout');
    return null;
  });
}

/* -------------------------------------------------------- savings products */
export async function saveSavingsProduct(
  id: number | null,
  values: FormValues,
): Promise<ActionResult<SavingsProduct | { id: number }>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_PRODUCTS_SAVINGS_MANAGE');
    const body: admin.SavingsProductInput = {
      code: String(values.code || ''),
      name: String(values.name || ''),
      category: String(values.category || ''),
      status: String(values.status || 'ACTIVE'),
      interest_rate: Number(values.interest_rate) || 0,
      min_opening: toCents(values.min_opening_sh),
      min_balance: toCents(values.min_balance_sh),
      withdrawal_fee: toCents(values.withdrawal_fee_sh),
      withdrawal_notice_days: Number(values.withdrawal_notice_days) || 0,
      allow_withdrawal: Number(values.allow_withdrawal) ? 1 : 0,
      allow_transfer: Number(values.allow_transfer) ? 1 : 0,
      is_loanable_base: Number(values.is_loanable_base) ? 1 : 0,
      is_business_account: Number(values.is_business_account) ? 1 : 0,
      gl_control_id: Number(values.gl_control_id) || null,
      gl_interest_exp_id: Number(values.gl_interest_exp_id) || null,
      gl_fee_income_id: Number(values.gl_fee_income_id) || null,
    };
    const result = id
      ? await admin.updateSavingsProduct(id, body, user)
      : await admin.createSavingsProduct(body, user);
    revalidatePath('/admin/savings');
    return result;
  });
}

/* ----------------------------------------------------------- loan products */
const LOAN_NUMERIC = [
  'interest_rate', 'max_term_months', 'deposit_multiplier', 'min_membership_months',
  'penalty_rate', 'guarantors_required', 'max_dsr_pct', 'salary_based', 'min_salary_count', 'repayment_cutoff_date',
  'gl_receivable_id', 'gl_interest_income_id', 'gl_penalty_income_id',
] as const;

export async function saveLoanProduct(
  id: number | null,
  values: FormValues,
  chargeLines: LoanProductChargeDraft[] = [],
): Promise<ActionResult<LoanProduct>> {
  return actionResult(async () => {
    const user = await requireAction('ADMIN_PRODUCTS_LOANS_MANAGE');
    const body: admin.LoanProductInput = {
      code: String(values.code || ''),
      name: String(values.name || ''),
      status: String(values.status || 'ACTIVE'),
      interest_method: String(values.interest_method || 'REDUCING'),
      salary_appraisal_type: String(values.salary_appraisal_type || 'AVERAGE_NET'),
      min_amount: toCents(values.min_amount_sh),
      max_amount: toCents(values.max_amount_sh),
    };
    for (const key of LOAN_NUMERIC) body[key] = Number(values[key]) || 0;

    const result = await admin.saveLoanProductWithCharges(id, body, chargeLines, user);
    revalidatePath('/admin/loans');
    return result;
  });
}
