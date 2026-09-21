'use server';

import { revalidatePath } from 'next/cache';
import { requireAction } from '@/lib/session';
import { actionResult } from '@/lib/errors';
import {
  createLoanRepayment, updateLoanRepayment, deleteLoanRepayment, addLoanRepaymentLine, updateLoanRepaymentLine,
  deleteLoanRepaymentLine, postLoanRepayment, repaymentSourceAccountsForMember, payableLoansForMember, repaymentChargeFor,
  type RepaymentHeaderInput, type PostRepaymentResult,
} from '@/lib/loanRepayments';
import type { ActionResult, FormValues } from '@/lib/types';

const revalidate = (no?: string) => {
  for (const p of ['/loan-repayments', '/loans', '/savings']) revalidatePath(p);
  if (no) revalidatePath(`/loan-repayments/view/${no}`);
};

const toHeader = (values: FormValues): RepaymentHeaderInput => ({
  memberId: Number(values.memberId),
  savingsAccountId: Number(values.savingsAccountId),
  postingDate: String(values.postingDate || ''),
  description: values.description ? String(values.description) : null,
});

export async function requestLoanRepayment(values: FormValues): Promise<ActionResult<{ no: string }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_REPAYMENTS_CREATE');
    const res = await createLoanRepayment(toHeader(values), user);
    revalidate();
    return res;
  });
}

export async function saveLoanRepayment(no: string, values: FormValues): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_REPAYMENTS_CREATE');
    await updateLoanRepayment(no, toHeader(values), user);
    revalidate(no);
    return { updated: true };
  });
}

export async function deleteLoanRepaymentRequest(no: string): Promise<ActionResult<{ deleted: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_REPAYMENTS_CREATE');
    await deleteLoanRepayment(no, user);
    revalidate();
    return { deleted: true };
  });
}

export async function addRepaymentLine(no: string, values: FormValues): Promise<ActionResult<{ id: number }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_REPAYMENTS_CREATE');
    const res = await addLoanRepaymentLine(no, { loanId: Number(values.loanId), paymentAmount: Math.round(Number(values.paymentAmount || 0) * 100) }, user);
    revalidate(no);
    return res;
  });
}

export async function saveRepaymentLine(no: string, lineId: number, values: FormValues): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_REPAYMENTS_CREATE');
    await updateLoanRepaymentLine(no, lineId, { loanId: 0, paymentAmount: Math.round(Number(values.paymentAmount || 0) * 100) }, user);
    revalidate(no);
    return { updated: true };
  });
}

export async function removeRepaymentLine(no: string, lineId: number): Promise<ActionResult<{ deleted: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_REPAYMENTS_CREATE');
    await deleteLoanRepaymentLine(no, lineId, user);
    revalidate(no);
    return { deleted: true };
  });
}

export async function postLoanRepaymentRequest(no: string): Promise<ActionResult<PostRepaymentResult>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_REPAYMENTS_POST');
    const res = await postLoanRepayment(no, user);
    revalidate(no);
    return res;
  });
}

export async function sourceAccountsForRepayment(memberId: number) {
  return actionResult(async () => {
    await requireAction('LOAN_REPAYMENTS_CREATE');
    return repaymentSourceAccountsForMember(memberId);
  });
}

export async function loansForRepayment(memberId: number) {
  return actionResult(async () => {
    await requireAction('LOAN_REPAYMENTS_CREATE');
    return payableLoansForMember(memberId);
  });
}

export async function previewRepaymentCharge(paymentAmount: number) {
  return actionResult(async () => {
    await requireAction('LOAN_REPAYMENTS_CREATE');
    return repaymentChargeFor(Math.round(paymentAmount * 100));
  });
}
