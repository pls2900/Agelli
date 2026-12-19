import { NextResponse } from "next/server";
import { stripe } from "@/lib/stripe";
import { env } from "@/lib/env";
import { currentUser, supabaseAdmin } from "@/lib/supabase/server";
import { supabaseRepo } from "@/lib/repo-supabase";
import { refreshPayoutStatus, settlePendingForFarm } from "@/lib/payments";
import { myRecipient } from "@/lib/recipient";

export const runtime = "nodejs";

// Called when the user leaves the onboarding component.
export async function POST() {
  const me = await currentUser();
  if (!me?.profile) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const r = await myRecipient(me.sb, me.profile);
  if (!r?.stripeAccountId) return NextResponse.json({ ready: false });
  const repo = supabaseRepo(supabaseAdmin());
  const ready = await refreshPayoutStatus(stripe(), repo, r.stripeAccountId);
  let settled = 0;
  if (ready && r.kind === "farm") settled = await settlePendingForFarm(stripe(), repo, r.id, env.feeBps());
  return NextResponse.json({ ready, settled });
}
