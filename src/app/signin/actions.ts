"use server";

import { z } from "zod";
import { headers } from "next/headers";
import { signIn } from "@/auth";
import { clientIp, magicLinkAllowed } from "@/lib/rate-limit";

const Email = z.email().trim().toLowerCase();

export async function sendMagicLink(_prev: { error?: string } | undefined, formData: FormData) {
  const parsed = Email.safeParse(formData.get("email"));
  if (!parsed.success) return { error: "Please enter a valid email address." };
  const limit = await magicLinkAllowed(parsed.data, clientIp(await headers()));
  if (!limit.ok) return { error: `Too many sign-in links were requested. Try again in ${limit.retryMinutes} minute${limit.retryMinutes === 1 ? "" : "s"}, or use the most recent link we sent.` };
  // Throws a redirect to /signin/check-email on success (handled by Next).
  await signIn("email", { email: parsed.data, redirectTo: "/" });
  return {};
}

export async function signInWithGoogle() {
  await signIn("google", { redirectTo: "/" });
}
