"use client";

import { useActionState } from "react";
import { sendMagicLink } from "./actions";
import { Button } from "@/components/ui";

export function SignInForm() {
  const [state, action, pending] = useActionState(sendMagicLink, undefined);
  return (
    <form action={action} className="space-y-3">
      <label htmlFor="email" className="block text-sm font-medium text-ink">Email address</label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoComplete="email"
        placeholder="you@yourbusiness.com"
        className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm outline-none placeholder:text-missing focus:border-ink focus:ring-2 focus:ring-ink/10"
      />
      {state?.error && <p className="text-sm text-warn">{state.error}</p>}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Sending link…" : "Email me a sign-in link"}
      </Button>
    </form>
  );
}
