'use server';

import { revalidatePath } from 'next/cache';
import { requireAction, requireUser } from '@/lib/session';
import { actionResult } from '@/lib/errors';
import {
  createLoanRecovery, updateLoanRecovery, deleteLoanRecovery, apportionLoanRecovery, setRecoveryAccountAmount, addRecoveryAccount,
  removeRecoveryAccount, setRecoveryLine, removeRecoveryLine, submitLoanRecovery, cancelLoanRecoveryApproval, approveLoanRecovery,
  rejectLoanRecovery, reopenLoanRecovery, postLoanRecovery, recoverableLoansForMember, recoveryAccountsForMember, recoveryFigures,
  type RecoveryInput, type ApportionResult, type PostRecoveryResult,
} from '@/lib/loanRecoveries';
import { findPendingRoutedTask, decideWorkflowTask } from '@/lib/workflow';
import type { ActionResult, FormValues, GuarantorRecoveryType } from '@/lib/types';

const revalidate = (no?: string) => {
  for (const p of ['/loan-recoveries', '/approvals', '/loans', '/savings']) revalidatePath(p);
  if (no) revalidatePath(`/loan-recoveries/view/${no}`);
};

const toInput = (values: FormValues): RecoveryInput => ({
  memberId: Number(values.memberId),
  loanId: Number(values.loanId),
  postingDate: String(values.postingDate || ''),
  reason: values.reason ? String(values.reason) : null,
});

export async function requestLoanRecovery(values: FormValues): Promise<ActionResult<{ no: string }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_RECOVERIES_CREATE');
    const res = await createLoanRecovery(toInput(values), user);
    revalidate();
    return res;
  });
}

export async function saveLoanRecovery(no: string, values: FormValues): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_RECOVERIES_CREATE');
    await updateLoanRecovery(no, toInput(values), user);
    revalidate(no);
    return { updated: true };
  });
}

export async function deleteLoanRecoveryRequest(no: string): Promise<ActionResult<{ deleted: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_RECOVERIES_CREATE');
    await deleteLoanRecovery(no, user);
    revalidate();
    return { deleted: true };
  });
}

export async function apportionLoanRecoveryRequest(no: string): Promise<ActionResult<ApportionResult>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_RECOVERIES_CREATE');
    const res = await apportionLoanRecovery(no, user);
    revalidate(no);
    return res;
  });
}

export async function saveRecoveryAccount(no: string, accountId: number, values: FormValues): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_RECOVERIES_CREATE');
    await setRecoveryAccountAmount(no, accountId, Math.round(Number(values.amount || 0) * 100), user);
    revalidate(no);
    return { updated: true };
  });
}

export async function addRecoveryAccountRequest(no: string, values: FormValues): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_RECOVERIES_CREATE');
    await addRecoveryAccount(no, Number(values.savingsAccountId), Math.round(Number(values.amount || 0) * 100), user);
    revalidate(no);
    return { updated: true };
  });
}

export async function removeRecoveryAccountRequest(no: string, accountId: number): Promise<ActionResult<{ deleted: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_RECOVERIES_CREATE');
    await removeRecoveryAccount(no, accountId, user);
    revalidate(no);
    return { deleted: true };
  });
}

export async function saveRecoveryLine(no: string, lineId: number, values: FormValues): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_RECOVERIES_CREATE');
    await setRecoveryLine(no, lineId, {
      recoveryType: String(values.recoveryType || 'GUARANTOR_LIABILITY_LOAN') as GuarantorRecoveryType,
      amount: Math.round(Number(values.amount || 0) * 100),
      savingsAccountId: values.savingsAccountId ? Number(values.savingsAccountId) : null,
      productId: values.productId ? Number(values.productId) : null,
    }, user);
    revalidate(no);
    return { updated: true };
  });
}

export async function removeRecoveryLineRequest(no: string, lineId: number): Promise<ActionResult<{ deleted: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_RECOVERIES_CREATE');
    await removeRecoveryLine(no, lineId, user);
    revalidate(no);
    return { deleted: true };
  });
}

export async function submitLoanRecoveryRequest(no: string): Promise<ActionResult<{ updated: true; autoApproved: boolean }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_RECOVERIES_CREATE');
    const { autoApproved } = await submitLoanRecovery(no, user);
    revalidate(no);
    return { updated: true, autoApproved };
  });
}

export async function cancelLoanRecoveryApprovalRequest(no: string): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_RECOVERIES_CREATE');
    await cancelLoanRecoveryApproval(no, user);
    revalidate(no);
    return { updated: true };
  });
}

export async function approveLoanRecoveryRequest(no: string): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const routed = await findPendingRoutedTask('LOAN_RECOVERY', no);
    if (routed) {
      const user = await requireUser();
      await decideWorkflowTask(routed.id, true, null, user);
    } else {
      const user = await requireAction('LOAN_RECOVERIES_APPROVE');
      await approveLoanRecovery(no, user);
    }
    revalidate(no);
    return { updated: true };
  });
}

export async function rejectLoanRecoveryRequest(no: string, reason: string): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const routed = await findPendingRoutedTask('LOAN_RECOVERY', no);
    if (routed) {
      const user = await requireUser();
      await decideWorkflowTask(routed.id, false, reason || null, user);
    } else {
      const user = await requireAction('LOAN_RECOVERIES_APPROVE');
      await rejectLoanRecovery(no, reason || null, user);
    }
    revalidate(no);
    return { updated: true };
  });
}

export async function reopenLoanRecoveryRequest(no: string): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_RECOVERIES_APPROVE');
    await reopenLoanRecovery(no, user);
    revalidate(no);
    return { updated: true };
  });
}

export async function postLoanRecoveryRequest(no: string): Promise<ActionResult<PostRecoveryResult>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_RECOVERIES_POST');
    const res = await postLoanRecovery(no, user);
    revalidate(no);
    return res;
  });
}

export async function loansForRecovery(memberId: number) {
  return actionResult(async () => {
    await requireAction('LOAN_RECOVERIES_CREATE');
    return recoverableLoansForMember(memberId);
  });
}

export async function depositAccountsForRecovery(memberId: number) {
  return actionResult(async () => {
    await requireAction('LOAN_RECOVERIES_CREATE');
    return recoveryAccountsForMember(memberId);
  });
}

/** What the loan owes at a date — shown live on the card as the officer picks loan and date. */
export async function previewRecoveryFigures(loanId: number, postingDate: string) {
  return actionResult(async () => {
    await requireAction('LOAN_RECOVERIES_CREATE');
    const f = await recoveryFigures(loanId, postingDate);
    return { loanBalance: f.loanBalance, accruedInterest: f.accruedInterest, totalRecoverable: f.totalRecoverable, memberDeposits: f.memberDeposits };
  });
}
