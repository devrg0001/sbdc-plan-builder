"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/dal";
import { withTenant } from "@/lib/db";
import { approveFinancials, saveFinancials, SaveSchema, StaleModel } from "@/lib/financials";

type Result = { ok: true; version: number } | { ok: false; error: string };

export async function saveModel(planId: string, payload: unknown): Promise<Result> {
  const user = await getSessionUser();
  const parsed = SaveSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, error: "Some values aren't valid numbers. Check the highlighted fields." };
  try {
    const model = await withTenant(user.orgId, () => saveFinancials(user, planId, parsed.data));
    revalidatePath(`/plans/${planId}`, "layout");
    return { ok: true, version: model.version };
  } catch (e) {
    if (e instanceof StaleModel) return { ok: false, error: e.message };
    console.error("[financials] save failed", e);
    return { ok: false, error: "Couldn't save the model. Try again." };
  }
}

export async function approveModel(planId: string, version: number): Promise<Result> {
  const user = await getSessionUser();
  try {
    await withTenant(user.orgId, () => approveFinancials(user, planId, version));
    revalidatePath(`/plans/${planId}`, "layout");
    return { ok: true, version };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Couldn't approve the model.";
    return { ok: false, error: msg };
  }
}
