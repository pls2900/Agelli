import { NextResponse } from "next/server";
import { stripe } from "@/lib/stripe";
import { currentUser, supabaseAdmin } from "@/lib/supabase/server";
import { supabaseRepo } from "@/lib/repo-supabase";
import { createOnboardingSession, ensureConnectedAccount } from "@/lib/payments";
import { myRecipient } from "@/lib/recipient";

export const runtime = "nodejs";

// Returns a client secret for embedded onboarding, for the signed-in farm/carrier only.
export async function POST() {
  const me = await currentUser();
  if (!me?.profile) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const r = await myRecipient(me.sb, me.profile);
  if (!r) return NextResponse.json({ error: "create your farm or carrier profile first" }, { status: 400 });
  const accountId = await ensureConnectedAccount(stripe(), supabaseRepo(supabaseAdmin()), r.kind, r.id);
  const clientSecret = await createOnboardingSession(stripe(), accountId);
  return NextResponse.json({ clientSecret });
}
