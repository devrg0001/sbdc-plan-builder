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
        className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-[15px] shadow-[0_1px_2px_rgba(19,35,58,0.04)] placeholder:text-missing"
      />
      {state?.error && <p className="text-sm text-warn">{state.error}</p>}
      <Button type="submit" disabled={pending} className="h-12 w-full rounded-xl text-[15px]">
        {pending ? "Sending link…" : "Email me a sign-in link"}
      </Button>
    </form>
  );
}
