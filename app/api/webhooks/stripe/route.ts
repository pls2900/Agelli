import { NextResponse, type NextRequest } from "next/server";
import { stripe } from "@/lib/stripe";
import { env } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/server";
import { supabaseRepo } from "@/lib/repo-supabase";
import { handleStripeEvent } from "@/lib/payments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Stripe → Developers → Webhooks → endpoint https://<site>/api/webhooks/stripe
// Events: checkout.session.completed, checkout.session.async_payment_succeeded,
//         checkout.session.expired, invoice.paid
export async function POST(request: NextRequest) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "missing signature" }, { status: 400 });
  const body = await request.text(); // raw body is required for signature verification

  let event;
  try {
    event = stripe().webhooks.constructEvent(body, signature, env.stripeWebhookSecret());
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }

  try {
    const result = await handleStripeEvent(stripe(), supabaseRepo(supabaseAdmin()), event, env.feeBps());
    return NextResponse.json({ received: true, result });
  } catch (e) {
    console.error("webhook failed", event.id, event.type, e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "processing failed" }, { status: 500 }); // Stripe retries
  }
}
