'use server';

import { revalidatePath } from 'next/cache';
import { requireAction, requireUser } from '@/lib/session';
import { actionResult } from '@/lib/errors';
import {
  createLoanWriteOff, updateLoanWriteOff, deleteLoanWriteOff, submitLoanWriteOff, cancelLoanWriteOffApproval, approveLoanWriteOff,
  rejectLoanWriteOff, reopenLoanWriteOff, postLoanWriteOff, writeOffableLoansForMember, type WriteOffInput, type PostWriteOffResult,
} from '@/lib/loanWriteOffs';
import { findPendingRoutedTask, decideWorkflowTask } from '@/lib/workflow';
import type { ActionResult, FormValues } from '@/lib/types';

const revalidate = (no?: string) => {
  for (const p of ['/loan-write-offs', '/approvals', '/loans', '/gl']) revalidatePath(p);
  if (no) revalidatePath(`/loan-write-offs/view/${no}`);
};

const toInput = (values: FormValues): WriteOffInput => ({
  memberId: Number(values.memberId),
  loanId: Number(values.loanId),
  postingDate: String(values.postingDate || ''),
  reason: values.reason ? String(values.reason) : null,
});

export async function requestLoanWriteOff(values: FormValues): Promise<ActionResult<{ no: string }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_WRITE_OFFS_CREATE');
    const res = await createLoanWriteOff(toInput(values), user);
    revalidate();
    return res;
  });
}

export async function saveLoanWriteOff(no: string, values: FormValues): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_WRITE_OFFS_CREATE');
    await updateLoanWriteOff(no, toInput(values), user);
    revalidate(no);
    return { updated: true };
  });
}

export async function deleteLoanWriteOffRequest(no: string): Promise<ActionResult<{ deleted: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_WRITE_OFFS_CREATE');
    await deleteLoanWriteOff(no, user);
    revalidate();
    return { deleted: true };
  });
}

export async function submitLoanWriteOffRequest(no: string): Promise<ActionResult<{ updated: true; autoApproved: boolean }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_WRITE_OFFS_CREATE');
    const { autoApproved } = await submitLoanWriteOff(no, user);
    revalidate(no);
    return { updated: true, autoApproved };
  });
}

export async function cancelLoanWriteOffApprovalRequest(no: string): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_WRITE_OFFS_CREATE');
    await cancelLoanWriteOffApproval(no, user);
    revalidate(no);
    return { updated: true };
  });
}

export async function approveLoanWriteOffRequest(no: string): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const routed = await findPendingRoutedTask('LOAN_WRITE_OFF', no);
    if (routed) {
      const user = await requireUser();
      await decideWorkflowTask(routed.id, true, null, user);
    } else {
      const user = await requireAction('LOAN_WRITE_OFFS_APPROVE');
      await approveLoanWriteOff(no, user);
    }
    revalidate(no);
    return { updated: true };
  });
}

export async function rejectLoanWriteOffRequest(no: string, reason: string): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const routed = await findPendingRoutedTask('LOAN_WRITE_OFF', no);
    if (routed) {
      const user = await requireUser();
      await decideWorkflowTask(routed.id, false, reason || null, user);
    } else {
      const user = await requireAction('LOAN_WRITE_OFFS_APPROVE');
      await rejectLoanWriteOff(no, reason || null, user);
    }
    revalidate(no);
    return { updated: true };
  });
}

export async function reopenLoanWriteOffRequest(no: string): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_WRITE_OFFS_APPROVE');
    await reopenLoanWriteOff(no, user);
    revalidate(no);
    return { updated: true };
  });
}

export async function postLoanWriteOffRequest(no: string): Promise<ActionResult<PostWriteOffResult>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_WRITE_OFFS_POST');
    const res = await postLoanWriteOff(no, user);
    revalidate(no);
    return res;
  });
}

export async function loansForWriteOff(memberId: number) {
  return actionResult(async () => {
    await requireAction('LOAN_WRITE_OFFS_CREATE');
    return writeOffableLoansForMember(memberId);
  });
}
