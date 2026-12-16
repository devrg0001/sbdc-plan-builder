"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole, setUserRole } from "@/lib/dal";
import { withTenant } from "@/lib/db";
import { assignCounselor, setRetention } from "@/lib/review";

const Input = z.object({ userId: z.string().min(1), role: z.enum(["OWNER", "COUNSELOR", "ADMIN"]) });

export async function changeRole(formData: FormData) {
  const admin = await requireRole("ADMIN");
  const { userId, role } = Input.parse({ userId: formData.get("userId"), role: formData.get("role") });
  await setUserRole(admin, userId, role);
  revalidatePath("/admin");
}

const Assign = z.object({ businessId: z.string().min(1), counselorId: z.string().min(1), assigned: z.enum(["1", "0"]) });

export async function toggleAssignment(formData: FormData) {
  const admin = await requireRole("ADMIN");
  const { businessId, counselorId, assigned } = Assign.parse({ businessId: formData.get("businessId"), counselorId: formData.get("counselorId"), assigned: formData.get("assigned") });
  await withTenant(admin.orgId, () => assignCounselor(admin, businessId, counselorId, assigned === "1"));
  revalidatePath("/admin");
}

export async function saveRetention(_: { error?: string; ok?: boolean } | null, formData: FormData) {
  const admin = await requireRole("ADMIN");
  const mode = formData.get("mode");
  const raw = Number(formData.get("days"));
  const days = mode === "forever" ? null : raw;
  if (days !== null && (!Number.isInteger(days) || days < 30 || days > 3650)) return { error: "Choose between 30 and 3,650 days." };
  await withTenant(admin.orgId, () => setRetention(admin, days));
  revalidatePath("/admin");
  return { ok: true };
}
