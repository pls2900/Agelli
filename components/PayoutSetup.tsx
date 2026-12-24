"use client";
import { useEffect, useRef, useState } from "react";
import { loadConnectAndInitialize } from "@stripe/connect-js";

// Embedded Stripe onboarding for farms and carriers. The client secret is fetched
// from our server for the signed-in user only and never stored.
export default function PayoutSetup({ ready }: { ready: boolean }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !host.current) return;
    const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
    if (!key) {
      setMsg("Stripe-nøgle mangler i opsætningen.");
      return;
    }
    const connect = loadConnectAndInitialize({
      publishableKey: key,
      locale: "da-DK",
      fetchClientSecret: async () => {
        const res = await fetch("/api/connect/session", { method: "POST" });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          const m = body.error ?? `Kunne ikke starte opsætning (HTTP ${res.status})`;
          setMsg(m);
          throw new Error(m);
        }
        return body.clientSecret as string;
      },
      appearance: { variables: { colorPrimary: "#2f6b3a", fontFamily: "system-ui, sans-serif" } },
    });
    const el = connect.create("account-onboarding");
    el.setOnExit(async () => {
      const res = await fetch("/api/connect/refresh", { method: "POST" });
      const body = await res.json();
      setMsg(body.ready ? "Udbetalinger er klar." : "Stripe mangler stadig oplysninger. Du kan fortsætte senere.");
      setOpen(false);
      window.location.reload();
    });
    host.current.replaceChildren(el);
  }, [open]);

  if (ready) return <span className="pill">Udbetalinger klar</span>;
  return (
    <div>
      <span className="pill warn">Udbetalinger ikke sat op</span>
      <p className="muted">Stripe skal bekræfte hvem du er og din bankkonto, før du kan modtage penge.</p>
      {!open && <button onClick={() => setOpen(true)}>Opsæt udbetalinger</button>}
      {msg && <div className={msg.startsWith("Udbetalinger er klar") ? "ok" : "notice"}>{msg}</div>}
      <div ref={host} />
    </div>
  );
}
