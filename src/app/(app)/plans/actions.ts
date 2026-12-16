"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { signOut } from "@/auth";
import { audit, getSessionUser } from "@/lib/dal";
import { prisma, withTenant } from "@/lib/db";
import { deleteBusinessData } from "@/lib/deletion";

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** Owner deletes a business and everything in it. They must type its name to confirm. */
export async function deleteBusinessAction(businessId: string, typedName: string) {
  const user = await getSessionUser();
  if (user.role !== "OWNER") return { error: "Only the business owner can delete its data." };
  z.string().min(1).parse(businessId);
  const r = await withTenant(user.orgId, async () => {
    const biz = await prisma.business.findFirst({ where: { id: businessId, orgId: user.orgId, members: { some: { userId: user.id } } }, select: { id: true, name: true } });
    if (!biz) return { error: "That business wasn't found." };
    if (norm(typedName) !== norm(biz.name)) return { error: `Type the business name exactly (“${biz.name}”) to confirm.` };
    const res = await deleteBusinessData(biz.id);
    await audit(user, "business.delete", "Business", biz.id, { by: "owner", ...res });
    return {};
  });
  if (r.error) return r;
  revalidatePath("/plans");
  redirect("/plans");
}

/**
 * Owner deletes their account: every business they alone own, their comments elsewhere, and the
 * user record (sessions go with it). Businesses with another owner are kept for that owner.
 */
export async function deleteAccountAction(typedEmail: string) {
  const user = await getSessionUser();
  if (user.role !== "OWNER") return { error: "Counselor and admin accounts are removed by an administrator." };
  const r = await withTenant(user.orgId, async () => {
    const me = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { email: true } });
    if (norm(typedEmail) !== norm(me.email)) return { error: "Type your email address exactly to confirm." };
    const owned = await prisma.business.findMany({ where: { orgId: user.orgId, members: { some: { userId: user.id } } }, select: { id: true, _count: { select: { members: true } } } });
    let businesses = 0;
    for (const b of owned) {
      if (b._count.members > 1) continue;
      await deleteBusinessData(b.id);
      businesses++;
    }
    await prisma.comment.deleteMany({ where: { authorId: user.id } });
    await audit(user, "account.delete", "User", user.id, { businesses });
    await prisma.user.delete({ where: { id: user.id } });
    return {};
  });
  if (r.error) return r;
  await signOut({ redirectTo: "/" });
}
