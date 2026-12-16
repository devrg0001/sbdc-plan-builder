"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/dal";
import { withTenant } from "@/lib/db";
import { removeLogo, requestExport } from "@/lib/exports";

export async function startExport(planId: string, group: string) {
  const user = await getSessionUser();
  await withTenant(user.orgId, () => requestExport(user, planId, group));
  revalidatePath(`/plans/${planId}/exports`);
}

export async function deleteLogo(planId: string) {
  const user = await getSessionUser();
  await withTenant(user.orgId, () => removeLogo(user, planId));
  revalidatePath(`/plans/${planId}/exports`);
}
