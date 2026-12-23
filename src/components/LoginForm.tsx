"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { Button, Field, Input, Notice } from "./ui";

export default function LoginForm({ setup, tokenRequired }: { setup: boolean; tokenRequired: boolean }) {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true); setError("");
    try { await api(setup ? "/auth/setup" : "/auth/login", "POST", v); location.assign("/dashboard"); } catch (x) { setError((x as Error).message); setBusy(false); }
  }
  return (
    <main className="grid min-h-dvh place-items-center px-6 py-12">
      <form method="post" onSubmit={submit} className="page-in w-full max-w-sm space-y-5">
        <div><h1 className="font-serif text-4xl">{setup ? "Create your account" : "Sign in"}</h1><p className="mt-2 text-silver">{setup ? "This first account owns CCR Outreach and controls its connections." : "CCR Outreach"}</p></div>
        {error && <Notice tone="bad">{error}</Notice>}
        {setup && <Field label="Your name"><Input name="name" autoComplete="name" required /></Field>}
        <Field label="Email"><Input name="email" type="email" autoComplete="username" required /></Field>
        <Field label="Password" hint={setup ? "At least 12 characters." : undefined}><Input name="password" type="password" autoComplete={setup ? "new-password" : "current-password"} minLength={setup ? 12 : undefined} required /></Field>
        {setup && tokenRequired && <Field label="Setup token" hint="The SETUP_TOKEN value from your server settings."><Input name="setupToken" type="password" autoComplete="off" required /></Field>}
        <Button type="submit" variant="primary" busy={busy} className="w-full">{setup ? "Create account" : "Sign in"}</Button>
      </form>
    </main>
  );
}
