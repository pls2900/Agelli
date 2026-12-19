import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "./supabase/server";

/** The signed-in user's farm or carrier row (read through RLS). */
export async function myRecipient(sb: SupabaseClient, profile: Profile) {
  if (profile.role === "buyer") return null;
  const t = profile.role === "farm" ? "farms" : "carriers";
  const { data } = await sb.from(t).select("id,name,stripe_account_id,payouts_ready").eq("owner_id", profile.id).maybeSingle();
  if (!data) return null;
  return {
    kind: profile.role,
    id: data.id as string,
    name: data.name as string,
    stripeAccountId: data.stripe_account_id as string | null,
    payoutsReady: data.payouts_ready as boolean,
  };
}
