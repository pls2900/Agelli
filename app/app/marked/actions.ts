"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { currentUser, supabaseAdmin } from "@/lib/supabase/server";
import { parseDkkToOre } from "@/lib/money";
import { allocate } from "@/lib/market";

const str = (f: FormData, k: string, max = 500) => String(f.get(k) ?? "").trim().slice(0, max);
const num = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

async function me(role: "buyer" | "farm") {
  const u = await currentUser();
  if (!u?.profile) redirect("/login");
  if (u.profile.role !== role) redirect("/app/marked");
  return u;
}
function fail(path: string, msg: string): never {
  redirect(`${path}?fejl=${encodeURIComponent(msg)}`);
}

// ── Kitchen ────────────────────────────────────────────────────────────────

export async function toggleFavorite(form: FormData) {
  const { sb, user } = await me("buyer");
  const farmId = str(form, "farm_id");
  if (form.get("on") === "1") await sb.from("buyer_favorites").insert({ buyer_id: user.id, farm_id: farmId });
  else await sb.from("buyer_favorites").delete().eq("buyer_id", user.id).eq("farm_id", farmId);
  revalidatePath("/app/marked");
}

export async function createRequest(form: FormData) {
  const { sb, user, profile } = await me("buyer");
  const items: { product: string; quantity: number; unit: string; max_unit_price_ore: number | null; position: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const product = str(form, `product_${i}`, 120);
    if (!product) continue;
    const quantity = num(str(form, `qty_${i}`));
    if (!(quantity > 0)) fail("/app/marked", `Linje ${i + 1}: angiv mængde`);
    const maxRaw = str(form, `max_${i}`);
    const max = maxRaw ? parseDkkToOre(maxRaw) : null;
    if (maxRaw && !max) fail("/app/marked", `Linje ${i + 1}: ugyldig maks-pris`);
    items.push({ product, quantity, unit: str(form, `unit_${i}`, 20) || "kg", max_unit_price_ore: max, position: i });
  }
  if (!items.length) fail("/app/marked", "Tilføj mindst én vare");
  const hours = Math.max(0, Math.min(168, Number(str(form, "favorites_first_hours")) || 0));
  const { data: req, error } = await sb
    .from("requests")
    .insert({
      buyer_id: user.id,
      buyer_name: profile!.display_name || "",
      title: str(form, "title", 200) || "Ønske",
      needed_by: str(form, "needed_by") || null,
      note: str(form, "note", 1000),
      favorites_first_hours: hours,
    })
    .select("id")
    .single();
  if (error || !req) fail("/app/marked", error?.message ?? "Kunne ikke oprette ønsket");
  const { error: e2 } = await sb.from("request_items").insert(items.map((it) => ({ ...it, request_id: req.id })));
  if (e2) fail("/app/marked", e2.message);
  redirect(`/app/marked/${req.id}`);
}

export async function cancelRequest(form: FormData) {
  const { user } = await me("buyer");
  const id = str(form, "request_id");
  // status is server-managed, so use the admin client after checking ownership in the filter.
  await supabaseAdmin().from("requests").update({ status: "cancelled" }).eq("id", id).eq("buyer_id", user.id).eq("status", "open");
  revalidatePath("/app/marked");
  redirect(`/app/marked/${id}`);
}

/**
 * Turns the request into a pooled order: picks offers (favourites first, then price),
 * creates the order + lines for the kitchen, marks offers accepted/declined.
 * The order then continues in the normal flow: carrier bids → invoice → delivery → payouts.
 */
export async function convertRequest(form: FormData) {
  const { sb, user } = await me("buyer");
  const id = str(form, "request_id");
  const path = `/app/marked/${id}`;
  const admin = supabaseAdmin();

  const { data: req } = await sb.from("requests").select("*").eq("id", id).eq("buyer_id", user.id).maybeSingle();
  if (!req || req.status !== "open") fail(path, "Ønsket er ikke åbent");
  const [{ data: items }, { data: offers }, { data: favs }] = await Promise.all([
    sb.from("request_items").select("*").eq("request_id", id).order("position"),
    sb.from("offers").select("*").eq("request_id", id),
    sb.from("buyer_favorites").select("farm_id").eq("buyer_id", user.id),
  ]);
  const alloc = allocate(
    (items ?? []).map((i: any) => ({ id: i.id, product: i.product, quantity: Number(i.quantity), unit: i.unit, maxUnitPriceOre: i.max_unit_price_ore })),
    (offers ?? []).map((o: any) => ({ id: o.id, itemId: o.item_id, farmId: o.farm_id, quantity: Number(o.quantity), unitPriceOre: o.unit_price_ore, createdAt: o.created_at })),
    new Set((favs ?? []).map((f: any) => f.farm_id)),
  );
  const picks = alloc.flatMap((a) => a.picks.map((p) => ({ ...p, item: (items ?? []).find((i: any) => i.id === a.itemId) })));
  if (!picks.length) fail(path, "Der er ingen tilbud, der kan bruges endnu");

  // Claim the request first so a double click can't create two orders.
  const { data: claimed } = await admin.from("requests").update({ status: "converted" }).eq("id", id).eq("status", "open").select("id");
  if (!claimed?.length) fail(path, "Ønsket er allerede omdannet til en ordre");

  let orderId: string;
  try {
    const { data: order, error } = await sb
      .from("orders")
      .insert({ buyer_id: user.id, title: req.title, delivery_date: req.needed_by })
      .select("id")
      .single();
    if (error || !order) throw new Error(error?.message ?? "Kunne ikke oprette ordren");
    orderId = order.id;
    const { error: e2 } = await sb.from("order_lines").insert(
      picks.map((p) => ({
        order_id: order.id,
        farm_id: p.farmId,
        description: p.item.product,
        quantity: p.quantity,
        unit: p.item.unit,
        unit_price_ore: p.unitPriceOre,
      })),
    );
    if (e2) throw new Error(e2.message);
  } catch (e) {
    await admin.from("requests").update({ status: "open" }).eq("id", id); // release the claim
    fail(path, e instanceof Error ? e.message : "Kunne ikke oprette ordren");
  }

  await admin.from("requests").update({ order_id: orderId }).eq("id", id);
  for (const p of picks) await admin.from("offers").update({ status: "accepted", accepted_quantity: p.quantity }).eq("id", p.offerId);
  const used = new Set(picks.map((p) => p.offerId));
  const unused = (offers ?? []).filter((o: any) => !used.has(o.id)).map((o: any) => o.id);
  if (unused.length) await admin.from("offers").update({ status: "declined" }).in("id", unused);

  revalidatePath("/app/marked");
  redirect(`/app/orders/${orderId}`);
}

// ── Farm ───────────────────────────────────────────────────────────────────

export async function saveOffer(form: FormData) {
  const { sb, user } = await me("farm");
  const requestId = str(form, "request_id");
  const itemId = str(form, "item_id");
  const path = `/app/marked/${requestId}`;
  const { data: farm } = await sb.from("farms").select("id").eq("owner_id", user.id).single();
  if (!farm) fail(path, "Opret din gård først");
  const quantity = num(str(form, "quantity"));
  const price = parseDkkToOre(str(form, "price"));
  if (!(quantity > 0) || !price) fail(path, "Angiv mængde og pris pr. enhed");
  const note = str(form, "note", 300);
  const { data: existing } = await sb.from("offers").select("id").eq("item_id", itemId).eq("farm_id", farm.id).maybeSingle();
  const { error } = existing
    ? await sb.from("offers").update({ quantity, unit_price_ore: price, note }).eq("id", existing.id)
    : await sb.from("offers").insert({ request_id: requestId, item_id: itemId, farm_id: farm.id, quantity, unit_price_ore: price, note });
  if (error) fail(path, error.message.includes("row-level security") ? "Ønsket er lukket eller ikke åbent for dig endnu" : error.message);
  revalidatePath(path);
  redirect(path);
}

export async function withdrawOffer(form: FormData) {
  const { sb } = await me("farm");
  const requestId = str(form, "request_id");
  await sb.from("offers").delete().eq("id", str(form, "offer_id"));
  revalidatePath(`/app/marked/${requestId}`);
  redirect(`/app/marked/${requestId}`);
}
