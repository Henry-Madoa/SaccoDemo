'use server';

import { revalidatePath } from 'next/cache';
import { requireAction, requireUser } from '@/lib/session';
import { actionResult } from '@/lib/errors';
import {
  createLoanMoratorium, updateLoanMoratorium, deleteLoanMoratorium, submitLoanMoratorium, cancelLoanMoratoriumApproval,
  approveLoanMoratorium, rejectLoanMoratorium, reopenLoanMoratorium, postLoanMoratorium, reschedulableLoansForMember,
  deriveMoratorium, type MoratoriumInput, type PostMoratoriumResult,
} from '@/lib/loanMoratoriums';
import { findPendingRoutedTask, decideWorkflowTask } from '@/lib/workflow';
import type { ActionResult, FormValues, MoratoriumType } from '@/lib/types';

const revalidate = (no?: string) => {
  for (const p of ['/loan-moratoriums', '/approvals', '/loans']) revalidatePath(p);
  if (no) revalidatePath(`/loan-moratoriums/view/${no}`);
};

const toInput = (values: FormValues): MoratoriumInput => ({
  memberId: Number(values.memberId),
  loanId: Number(values.loanId),
  type: String(values.type || 'RESTRUCTURE') as MoratoriumType,
  restructureDate: values.restructureDate ? String(values.restructureDate) : null,
  installments: Number(values.installments || 0),
  moratoriumDate: values.moratoriumDate ? String(values.moratoriumDate) : null,
  moratoriumPeriod: Number(values.moratoriumPeriod || 0),
  reason: values.reason ? String(values.reason) : null,
});

export async function requestLoanMoratorium(values: FormValues): Promise<ActionResult<{ no: string }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_MORATORIUMS_CREATE');
    const res = await createLoanMoratorium(toInput(values), user);
    revalidate();
    return res;
  });
}

export async function saveLoanMoratorium(no: string, values: FormValues): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_MORATORIUMS_CREATE');
    await updateLoanMoratorium(no, toInput(values), user);
    revalidate(no);
    return { updated: true };
  });
}

export async function deleteLoanMoratoriumRequest(no: string): Promise<ActionResult<{ deleted: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_MORATORIUMS_CREATE');
    await deleteLoanMoratorium(no, user);
    revalidate();
    return { deleted: true };
  });
}

export async function submitLoanMoratoriumRequest(no: string): Promise<ActionResult<{ updated: true; autoApproved: boolean }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_MORATORIUMS_CREATE');
    const { autoApproved } = await submitLoanMoratorium(no, user);
    revalidate(no);
    return { updated: true, autoApproved };
  });
}

export async function cancelLoanMoratoriumApprovalRequest(no: string): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_MORATORIUMS_CREATE');
    await cancelLoanMoratoriumApproval(no, user);
    revalidate(no);
    return { updated: true };
  });
}

export async function approveLoanMoratoriumRequest(no: string): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const routed = await findPendingRoutedTask('LOAN_MORATORIUM', no);
    if (routed) {
      const user = await requireUser();
      await decideWorkflowTask(routed.id, true, null, user);
    } else {
      const user = await requireAction('LOAN_MORATORIUMS_APPROVE');
      await approveLoanMoratorium(no, user);
    }
    revalidate(no);
    return { updated: true };
  });
}

export async function rejectLoanMoratoriumRequest(no: string, reason: string): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const routed = await findPendingRoutedTask('LOAN_MORATORIUM', no);
    if (routed) {
      const user = await requireUser();
      await decideWorkflowTask(routed.id, false, reason || null, user);
    } else {
      const user = await requireAction('LOAN_MORATORIUMS_APPROVE');
      await rejectLoanMoratorium(no, reason || null, user);
    }
    revalidate(no);
    return { updated: true };
  });
}

export async function reopenLoanMoratoriumRequest(no: string): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_MORATORIUMS_APPROVE');
    await reopenLoanMoratorium(no, user);
    revalidate(no);
    return { updated: true };
  });
}

export async function postLoanMoratoriumRequest(no: string): Promise<ActionResult<PostMoratoriumResult>> {
  return actionResult(async () => {
    const user = await requireAction('LOAN_MORATORIUMS_POST');
    const res = await postLoanMoratorium(no, user);
    revalidate(no);
    return res;
  });
}

export async function loansForMoratorium(memberId: number) {
  return actionResult(async () => {
    await requireAction('LOAN_MORATORIUMS_CREATE');
    return reschedulableLoansForMember(memberId);
  });
}

/** Live preview of the derived dates and new instalment as the officer fills in the card. */
export async function previewMoratorium(values: FormValues) {
  return actionResult(async () => {
    await requireAction('LOAN_MORATORIUMS_CREATE');
    const { plan, ...derived } = await deriveMoratorium(toInput(values));
    return { ...derived, rows: plan.rows.slice(0, 6), totalRows: plan.rows.length, totalInterest: plan.totalInterest };
  });
}
