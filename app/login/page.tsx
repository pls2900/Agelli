"use client";
import { useState } from "react";
import { createBrowserClient } from "@supabase/ssr";

export default function Login() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    const sb = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    const { error } = await sb.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) {
      setError(error.message);
      setState("error");
    } else setState("sent");
  }

  return (
    <div className="card" style={{ maxWidth: 440 }}>
      <h1>Log ind</h1>
      <p className="muted">Vi sender dig et login-link på mail. Ingen adgangskode.</p>
      {state === "sent" ? (
        <div className="ok">Tjek din mail, og klik på linket for at logge ind.</div>
      ) : (
        <form onSubmit={submit}>
          <label htmlFor="email">E-mail</label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <button disabled={state === "sending"}>{state === "sending" ? "Sender…" : "Send login-link"}</button>
          {state === "error" && <div className="notice">{error}</div>}
        </form>
      )}
    </div>
  );
}
