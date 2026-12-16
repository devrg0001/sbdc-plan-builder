"use server";

import { z } from "zod";
import { signIn } from "@/auth";

const Email = z.email().trim().toLowerCase();

export async function sendMagicLink(_prev: { error?: string } | undefined, formData: FormData) {
  const parsed = Email.safeParse(formData.get("email"));
  if (!parsed.success) return { error: "Please enter a valid email address." };
  // Throws a redirect to /signin/check-email on success (handled by Next).
  await signIn("email", { email: parsed.data, redirectTo: "/" });
  return {};
}

export async function signInWithGoogle() {
  await signIn("google", { redirectTo: "/" });
}
