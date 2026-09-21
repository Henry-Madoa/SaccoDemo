'use server';

import { revalidatePath } from 'next/cache';
import { requireAction } from '@/lib/session';
import { actionResult } from '@/lib/errors';
import {
  createDefaulterNotice, updateDefaulterNotice, deleteDefaulterNotice, closeDefaulterNotice, populateDefaulters,
  setNoticeLineSkip, setNoticeLineType, sendDefaulterNotices, type PopulateResult, type SendNoticesResult,
} from '@/lib/defaulterNotices';
import type { ActionResult, DefaulterNoticeType, FormValues } from '@/lib/types';

const revalidate = (no?: string) => {
  revalidatePath('/defaulter-notices');
  if (no) revalidatePath(`/defaulter-notices/view/${no}`);
};

export async function requestDefaulterNotice(values: FormValues): Promise<ActionResult<{ no: string }>> {
  return actionResult(async () => {
    const user = await requireAction('DEFAULTER_NOTICES_CREATE');
    const res = await createDefaulterNotice(String(values.noticeDate || ''), user);
    revalidate();
    return res;
  });
}

export async function saveDefaulterNotice(no: string, values: FormValues): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('DEFAULTER_NOTICES_CREATE');
    await updateDefaulterNotice(no, String(values.noticeDate || ''), user);
    revalidate(no);
    return { updated: true };
  });
}

export async function deleteDefaulterNoticeRequest(no: string): Promise<ActionResult<{ deleted: true }>> {
  return actionResult(async () => {
    const user = await requireAction('DEFAULTER_NOTICES_CREATE');
    await deleteDefaulterNotice(no, user);
    revalidate();
    return { deleted: true };
  });
}

export async function closeDefaulterNoticeRequest(no: string): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('DEFAULTER_NOTICES_SEND');
    await closeDefaulterNotice(no, user);
    revalidate(no);
    return { updated: true };
  });
}

export async function populateDefaultersRequest(no: string): Promise<ActionResult<PopulateResult>> {
  return actionResult(async () => {
    const user = await requireAction('DEFAULTER_NOTICES_CREATE');
    const res = await populateDefaulters(no, user);
    revalidate(no);
    return res;
  });
}

export async function skipNoticeLine(no: string, lineId: number, values: FormValues): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('DEFAULTER_NOTICES_CREATE');
    await setNoticeLineSkip(lineId, values.reason ? String(values.reason) : null, user);
    revalidate(no);
    return { updated: true };
  });
}

export async function changeNoticeLineType(no: string, lineId: number, type: DefaulterNoticeType): Promise<ActionResult<{ updated: true }>> {
  return actionResult(async () => {
    const user = await requireAction('DEFAULTER_NOTICES_CREATE');
    await setNoticeLineType(lineId, type, user);
    revalidate(no);
    return { updated: true };
  });
}

export async function sendDefaulterNoticesRequest(no: string, type: DefaulterNoticeType): Promise<ActionResult<SendNoticesResult>> {
  return actionResult(async () => {
    const user = await requireAction('DEFAULTER_NOTICES_SEND');
    const res = await sendDefaulterNotices(no, type, user);
    revalidate(no);
    return res;
  });
}
