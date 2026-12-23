"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { Button, useAction } from "./ui";

export default function OptOut({ token, email }: { token: string; email: string | null }) {
  const [done, setDone] = useState(false);
  const { run, busy } = useAction();
  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center"><div className="max-w-md">
      <h1 className="font-serif text-3xl">{!email ? "This link is not valid" : done ? "You will not hear from us again" : "Stop emails from CCR?"}</h1>
      <p className="mt-4 text-silver">{!email ? "Reply to the email you received and ask to be removed." : done ? `${email} has been removed from all outreach.` : `We will no longer email ${email}.`}</p>
      {email && !done && <Button variant="primary" className="mt-8" busy={busy} onClick={async () => { if (await run(() => api(`/unsubscribe/${encodeURIComponent(token)}`, "POST"))) setDone(true); }}>Stop emails</Button>}
    </div></main>
  );
}
