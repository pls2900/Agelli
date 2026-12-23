import { NextResponse } from "next/server";
import { stripe } from "@/lib/stripe";
import { currentUser, supabaseAdmin } from "@/lib/supabase/server";
import { supabaseRepo } from "@/lib/repo-supabase";
import { createOnboardingSession, ensureConnectedAccount } from "@/lib/payments";
import { myRecipient } from "@/lib/recipient";

export const runtime = "nodejs";

// Returns a client secret for embedded onboarding, for the signed-in farm/carrier only.
export async function POST() {
  let step = "login";
  try {
    const me = await currentUser();
    if (!me?.profile) return NextResponse.json({ error: "Du er ikke logget ind" }, { status: 401 });
    step = "gård/fragtprofil";
    const r = await myRecipient(me.sb, me.profile);
    if (!r) return NextResponse.json({ error: "Opret din gård eller fragtprofil først" }, { status: 400 });
    step = "Stripe-konto";
    const accountId = await ensureConnectedAccount(stripe(), supabaseRepo(supabaseAdmin()), r.kind, r.id);
    step = "Stripe onboarding-session";
    const clientSecret = await createOnboardingSession(stripe(), accountId);
    return NextResponse.json({ clientSecret });
  } catch (e) {
    // Error messages from Stripe/Supabase/env checks never contain key values.
    const message = e instanceof Error ? e.message : String(e);
    console.error("connect/session failed at", step, message);
    return NextResponse.json({ error: `Fejl ved ${step}: ${message}` }, { status: 500 });
  }
}
