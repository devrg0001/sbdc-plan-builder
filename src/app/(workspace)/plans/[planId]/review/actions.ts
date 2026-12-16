"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSessionUser } from "@/lib/dal";
import { withTenant } from "@/lib/db";
import { addComment, setCommentResolved, setPlanStatus, setScore } from "@/lib/review";

const Score = z.enum(["MET", "PARTIAL", "NOT_MET"]).nullable();

export async function commentAction(planId: string, sectionKey: string | null, body: string) {
  const user = await getSessionUser();
  const parsed = z.string().trim().min(1).max(4000).safeParse(body);
  if (!parsed.success) return { error: "Write a comment first (4,000 characters at most)." };
  await withTenant(user.orgId, () => addComment(user, planId, sectionKey, parsed.data));
  revalidatePath(`/plans/${planId}/review`);
  return {};
}

export async function resolveAction(planId: string, commentId: string, resolved: boolean) {
  const user = await getSessionUser();
  await withTenant(user.orgId, () => setCommentResolved(user, planId, commentId, resolved));
  revalidatePath(`/plans/${planId}/review`);
}

export async function scoreAction(planId: string, itemId: string, score: string | null, comment: string) {
  const user = await getSessionUser();
  const s = Score.parse(score);
  await withTenant(user.orgId, () => setScore(user, planId, itemId, s, comment));
  revalidatePath(`/plans/${planId}/review`);
}

export async function statusAction(planId: string, status: "SUBMITTED_FOR_REVIEW" | "REVIEWED" | "IN_PROGRESS") {
  const user = await getSessionUser();
  await withTenant(user.orgId, () => setPlanStatus(user, planId, status));
  revalidatePath(`/plans/${planId}/review`);
}
