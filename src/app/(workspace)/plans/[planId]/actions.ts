"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePlanWrite, audit, type SessionUser } from "@/lib/dal";
import { withTenant } from "@/lib/db";
import { setCurrentSection, saveDraft, approveSection, answerFact, confirmFact, rejectFact, DraftRejected, type ApprovalResult } from "@/lib/plan-service";
import { maskIdentifiers } from "@/lib/redact";

const id = z.string().min(1).max(64);
const key = z.string().regex(/^[a-z0-9_]+$/);

/** Owner-only plan write, run under the owner's row-level-security context. */
async function asOwner<T>(planId: string, fn: (user: SessionUser) => Promise<T>): Promise<T> {
  const user = await requirePlanWrite(id.parse(planId));
  return withTenant(user.orgId, () => fn(user));
}

export async function selectSection(planId: string, sectionKey: string) {
  await asOwner(planId, () => setCurrentSection(planId, key.parse(sectionKey)));
  revalidatePath(`/plans/${planId}`);
}

export async function saveOwnerDraft(planId: string, sectionKey: string, markdown: string): Promise<{ error?: string }> {
  try {
    await asOwner(planId, () => saveDraft(planId, key.parse(sectionKey), maskIdentifiers(z.string().max(20000).parse(markdown)).text, [], "owner"));
  } catch (e) {
    if (e instanceof DraftRejected) return { error: e.message };
    throw e;
  }
  revalidatePath(`/plans/${planId}`);
  return {};
}

export async function approve(planId: string, sectionKey: string): Promise<ApprovalResult & { error?: string }> {
  try {
    const r = await asOwner(planId, async (user) => {
      const res = await approveSection(planId, key.parse(sectionKey));
      await audit(user, "section.approve", "plan", planId, { section: sectionKey, confirmed: res.confirmed.length, pending: res.pending.length });
      return res;
    });
    revalidatePath(`/plans/${planId}`);
    return r;
  } catch (e) {
    if (e instanceof DraftRejected) return { confirmed: [], pending: [], error: e.message };
    throw e;
  }
}

export async function answer(planId: string, factId: string, value: string): Promise<{ error?: string }> {
  const v = maskIdentifiers(value.trim()).text;
  if (!v) return { error: "Enter an answer first." };
  await asOwner(planId, (user) => answerFact(planId, id.parse(factId), v.slice(0, 2000), user.id));
  revalidatePath(`/plans/${planId}`);
  return {};
}

export async function confirm(planId: string, factId: string) {
  await asOwner(planId, (user) => confirmFact(planId, id.parse(factId), user.id));
  revalidatePath(`/plans/${planId}`);
}

export async function reject(planId: string, factId: string) {
  await asOwner(planId, () => rejectFact(planId, id.parse(factId)));
  revalidatePath(`/plans/${planId}`);
}
