"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getSessionUser } from "@/lib/dal";
import { withTenant } from "@/lib/db";
import { applyReview, deleteDocument, retryDocument } from "@/lib/documents";

export async function retry(planId: string, docId: string) {
  const user = await getSessionUser();
  await withTenant(user.orgId, () => retryDocument(user, planId, docId));
  revalidatePath(`/plans/${planId}/documents`);
}

export async function remove(planId: string, docId: string) {
  const user = await getSessionUser();
  await withTenant(user.orgId, () => deleteDocument(user, planId, docId));
  revalidatePath(`/plans/${planId}/documents`);
}

const Decision = z.object({
  id: z.string().max(80),
  accept: z.boolean(),
  key: z.string().max(120),
  label: z.string().max(200),
  value: z.string().max(2000),
  unit: z.string().max(40).nullable(),
  page: z.number().int().nullable(),
  edited: z.boolean(),
});
const Review = z.object({
  decisions: z.array(Decision).max(100),
  person: z.object({ accept: z.boolean(), name: z.string().max(120), kind: z.enum(["OWNER", "MANAGER", "EMPLOYEE", "ADVISOR"]), background: z.string().max(4000) }).nullable(),
});

export async function submitReview(planId: string, docId: string, input: z.infer<typeof Review>) {
  const user = await getSessionUser();
  const parsed = Review.safeParse(input);
  if (!parsed.success) return { error: "Something in the review didn't look right. Reload and try again." };
  await withTenant(user.orgId, () => applyReview(user, planId, docId, parsed.data.decisions, parsed.data.person));
  revalidatePath(`/plans/${planId}`);
  redirect(`/plans/${planId}/documents?reviewed=${docId}`);
}
