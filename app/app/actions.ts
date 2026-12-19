"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { currentUser, supabaseAdmin } from "@/lib/supabase/server";
import { supabaseRepo } from "@/lib/repo-supabase";
import { stripe } from "@/lib/stripe";
import { env } from "@/lib/env";
import { parseDkkToOre } from "@/lib/money";
import { acceptCarrierBid, confirmDelivery, PaymentError, sendOrderInvoice } from "@/lib/payments";

const str = (f: FormData, k: string, max = 500) => String(f.get(k) ?? "").trim().slice(0, max);

async function me() {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}

function fail(path: string, e: unknown): never {
  const msg = e instanceof PaymentError ? e.message : e instanceof Error ? e.message : "Noget gik galt";
  redirect(`${path}?fejl=${encodeURIComponent(msg)}`);
}

export async function chooseRole(form: FormData) {
  const { user, sb } = await me();
  const role = str(form, "role");
  if (!["farm", "buyer", "carrier"].includes(role)) return;
  const { error } = await sb.from("profiles").insert({
    id: user.id,
    email: user.email ?? "",
    display_name: str(form, "display_name", 120),
    role,
  });
  if (error) fail("/app", error);
  revalidatePath("/app");
}

export async function createFarm(form: FormData) {
  const { user, sb } = await me();
  const slug = str(form, "slug", 60).toLowerCase().replace(/[^a-z0-9-]/g, "-");
  const { error } = await sb.from("farms").insert({
    owner_id: user.id,
    name: str(form, "name", 120),
    slug,
    location: str(form, "location", 120),
    description: str(form, "description", 2000),
  });
  if (error) fail("/app", error.code === "23505" ? new Error("Den webadresse er taget – vælg en anden") : error);
  revalidatePath("/app");
}

export async function setCsaEnabled(form: FormData) {
  const { user, sb } = await me();
  await sb.from("farms").update({ csa_enabled: form.get("enabled") === "1" }).eq("owner_id", user.id);
  revalidatePath("/app");
}

export async function createPlan(form: FormData) {
  const { user, sb } = await me();
  const { data: farm } = await sb.from("farms").select("id").eq("owner_id", user.id).single();
  const price = parseDkkToOre(str(form, "price"));
  if (!farm || !price) fail("/app", new Error("Angiv en gyldig pris"));
  const { error } = await sb.from("csa_plans").insert({
    farm_id: farm.id,
    name: str(form, "name", 120),
    season: str(form, "season", 120),
    description: str(form, "description", 2000),
    price_ore: price,
    capacity: Math.max(1, Number(str(form, "capacity")) || 50),
  });
  if (error) fail("/app", error);
  revalidatePath("/app");
}

export async function togglePlan(form: FormData) {
  const { sb } = await me();
  await sb.from("csa_plans").update({ active: form.get("active") === "1" }).eq("id", str(form, "plan_id"));
  revalidatePath("/app");
}

export async function createCarrier(form: FormData) {
  const { user, sb } = await me();
  const { error } = await sb.from("carriers").insert({ owner_id: user.id, name: str(form, "name", 120) });
  if (error) fail("/app", error);
  revalidatePath("/app");
}

export async function createOrder(form: FormData) {
  const { user, sb } = await me();
  const lines: { farm_id: string; description: string; quantity: number; unit: string; unit_price_ore: number }[] = [];
  for (let i = 0; i < 5; i++) {
    const farm = str(form, `farm_${i}`);
    const desc = str(form, `desc_${i}`, 200);
    if (!farm || !desc) continue;
    const qty = Number(str(form, `qty_${i}`).replace(",", "."));
    const price = parseDkkToOre(str(form, `price_${i}`));
    if (!(qty > 0) || !price) fail("/app", new Error(`Linje ${i + 1}: angiv mængde og pris`));
    lines.push({ farm_id: farm, description: desc, quantity: qty, unit: str(form, `unit_${i}`, 20) || "kg", unit_price_ore: price });
  }
  if (lines.length === 0) fail("/app", new Error("Tilføj mindst én varelinje"));
  const { data: order, error } = await sb
    .from("orders")
    .insert({ buyer_id: user.id, title: str(form, "title", 200), delivery_date: str(form, "delivery_date") || null })
    .select("id")
    .single();
  if (error || !order) fail("/app", error);
  const { error: e2 } = await sb.from("order_lines").insert(lines.map((l) => ({ ...l, order_id: order.id })));
  if (e2) fail("/app", e2);
  redirect(`/app/orders/${order.id}`);
}

export async function placeBid(form: FormData) {
  const { user, sb } = await me();
  const orderId = str(form, "order_id");
  const price = parseDkkToOre(str(form, "price"));
  const { data: carrier } = await sb.from("carriers").select("id").eq("owner_id", user.id).single();
  if (!carrier || !price) fail(`/app/orders/${orderId}`, new Error("Angiv en gyldig pris"));
  const { error } = await sb
    .from("carrier_bids")
    .upsert({ order_id: orderId, carrier_id: carrier.id, price_ore: price, note: str(form, "note", 300) }, { onConflict: "order_id,carrier_id" });
  if (error) fail(`/app/orders/${orderId}`, error);
  revalidatePath(`/app/orders/${orderId}`);
}

export async function acceptBid(form: FormData) {
  const { user, sb } = await me();
  const orderId = str(form, "order_id");
  // Read the bid through RLS (only the order's buyer can see it) so the price can't be forged.
  const { data: bid } = await sb.from("carrier_bids").select("carrier_id,price_ore").eq("id", str(form, "bid_id")).eq("order_id", orderId).single();
  if (!bid) fail(`/app/orders/${orderId}`, new Error("Bud ikke fundet"));
  try {
    await acceptCarrierBid(supabaseRepo(supabaseAdmin()), orderId, user.id, bid.carrier_id, bid.price_ore);
  } catch (e) {
    fail(`/app/orders/${orderId}`, e);
  }
  revalidatePath(`/app/orders/${orderId}`);
}

export async function sendInvoice(form: FormData) {
  const { user } = await me();
  const orderId = str(form, "order_id");
  try {
    await sendOrderInvoice(stripe(), supabaseRepo(supabaseAdmin()), orderId, user.id, env.feeBps());
  } catch (e) {
    fail(`/app/orders/${orderId}`, e);
  }
  revalidatePath(`/app/orders/${orderId}`);
}

export async function confirmDelivered(form: FormData) {
  const { user } = await me();
  const orderId = str(form, "order_id");
  try {
    await confirmDelivery(stripe(), supabaseRepo(supabaseAdmin()), orderId, user.id, env.feeBps());
  } catch (e) {
    fail(`/app/orders/${orderId}`, e);
  }
  revalidatePath(`/app/orders/${orderId}`);
}
