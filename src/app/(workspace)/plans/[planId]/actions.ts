"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePlanWrite, audit } from "@/lib/dal";
import { setCurrentSection, saveDraft, approveSection, answerFact, confirmFact, rejectFact, DraftRejected, type ApprovalResult } from "@/lib/plan-service";
import { maskIdentifiers } from "@/lib/redact";

const id = z.string().min(1).max(64);
const key = z.string().regex(/^[a-z0-9_]+$/);

export async function selectSection(planId: string, sectionKey: string) {
  await requirePlanWrite(id.parse(planId));
  await setCurrentSection(planId, key.parse(sectionKey));
  revalidatePath(`/plans/${planId}`);
}

export async function saveOwnerDraft(planId: string, sectionKey: string, markdown: string): Promise<{ error?: string }> {
  await requirePlanWrite(id.parse(planId));
  try {
    await saveDraft(planId, key.parse(sectionKey), maskIdentifiers(z.string().max(20000).parse(markdown)).text, [], "owner");
  } catch (e) {
    if (e instanceof DraftRejected) return { error: e.message };
    throw e;
  }
  revalidatePath(`/plans/${planId}`);
  return {};
}

export async function approve(planId: string, sectionKey: string): Promise<ApprovalResult & { error?: string }> {
  const user = await requirePlanWrite(id.parse(planId));
  try {
    const r = await approveSection(planId, key.parse(sectionKey));
    await audit(user, "section.approve", "plan", planId, { section: sectionKey, confirmed: r.confirmed.length, pending: r.pending.length });
    revalidatePath(`/plans/${planId}`);
    return r;
  } catch (e) {
    if (e instanceof DraftRejected) return { confirmed: [], pending: [], error: e.message };
    throw e;
  }
}

export async function answer(planId: string, factId: string, value: string): Promise<{ error?: string }> {
  const user = await requirePlanWrite(id.parse(planId));
  const v = maskIdentifiers(value.trim()).text;
  if (!v) return { error: "Enter an answer first." };
  await answerFact(planId, id.parse(factId), v.slice(0, 2000), user.id);
  revalidatePath(`/plans/${planId}`);
  return {};
}

export async function confirm(planId: string, factId: string) {
  const user = await requirePlanWrite(id.parse(planId));
  await confirmFact(planId, id.parse(factId), user.id);
  revalidatePath(`/plans/${planId}`);
}

export async function reject(planId: string, factId: string) {
  await requirePlanWrite(id.parse(planId));
  await rejectFact(planId, id.parse(factId));
  revalidatePath(`/plans/${planId}`);
}
