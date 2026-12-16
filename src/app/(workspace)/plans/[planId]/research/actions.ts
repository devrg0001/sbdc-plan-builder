"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/dal";
import { withTenant } from "@/lib/db";
import { addCompetitor, CompetitorInput, confirmCompetitor, pullMarketData, removeCompetitor, setCounty } from "@/lib/research-service";
import type { z } from "zod";

type CompetitorFields = z.infer<typeof CompetitorInput>;

export async function runMarketData(planId: string) {
  const user = await getSessionUser();
  const r = await withTenant(user.orgId, () => pullMarketData(user, planId));
  revalidatePath(`/plans/${planId}/research`);
  return { recorded: r.recorded.length, unavailable: r.unavailable, needs: r.needs };
}

export async function saveCounty(planId: string, county: string) {
  const user = await getSessionUser();
  await withTenant(user.orgId, () => setCounty(user, planId, county));
  revalidatePath(`/plans/${planId}/research`);
}

export async function confirmCompetitorAction(planId: string, id: string, input: CompetitorFields) {
  const user = await getSessionUser();
  const parsed = CompetitorInput.safeParse(input);
  if (!parsed.success) return { error: "Give the competitor a name, and keep each point short." };
  await withTenant(user.orgId, () => confirmCompetitor(user, planId, id, parsed.data));
  revalidatePath(`/plans/${planId}/research`);
  return {};
}

export async function removeCompetitorAction(planId: string, id: string) {
  const user = await getSessionUser();
  await withTenant(user.orgId, () => removeCompetitor(user, planId, id));
  revalidatePath(`/plans/${planId}/research`);
}

export async function addCompetitorAction(planId: string, input: CompetitorFields) {
  const user = await getSessionUser();
  const parsed = CompetitorInput.safeParse(input);
  if (!parsed.success) return { error: "Give the competitor a name, and keep each point short." };
  await withTenant(user.orgId, () => addCompetitor(user, planId, parsed.data));
  revalidatePath(`/plans/${planId}/research`);
  return {};
}
