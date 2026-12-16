"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole, setUserRole } from "@/lib/dal";

const Input = z.object({ userId: z.string().min(1), role: z.enum(["OWNER", "COUNSELOR", "ADMIN"]) });

export async function changeRole(formData: FormData) {
  const admin = await requireRole("ADMIN");
  const { userId, role } = Input.parse({ userId: formData.get("userId"), role: formData.get("role") });
  await setUserRole(admin, userId, role);
  revalidatePath("/admin");
}
