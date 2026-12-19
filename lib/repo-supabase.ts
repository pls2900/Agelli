import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Buyer, CsaPlan, Membership, Order, Recipient, Repo, TransferRow } from "./repo";

// Repo backed by Supabase with the SERVICE ROLE client (bypasses RLS).
// Callers must already have checked that the signed-in user may do the action.

function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export function supabaseRepo(db: SupabaseClient): Repo {
  const table = (kind: Recipient["kind"]) => (kind === "farm" ? "farms" : "carriers");

  const mapOrder = (o: any): Order => ({
    id: o.id,
    buyerId: o.buyer_id,
    title: o.title,
    status: o.status,
    carrierId: o.carrier_id,
    carrierPriceOre: o.carrier_price_ore,
    invoiceId: o.invoice_id,
    chargeId: o.charge_id,
    lines: (o.order_lines ?? []).map((l: any) => ({
      farmId: l.farm_id,
      description: l.description,
      quantity: Number(l.quantity),
      unit: l.unit,
      unitPriceOre: l.unit_price_ore,
    })),
  });

  return {
    async getRecipient(kind, id) {
      const row = must(
        await db.from(table(kind)).select("id,name,stripe_account_id,payouts_ready,owner:profiles(email)").eq("id", id).maybeSingle(),
      ) as any;
      if (!row) return null;
      return {
        kind,
        id: row.id,
        name: row.name,
        email: row.owner?.email ?? "",
        stripeAccountId: row.stripe_account_id,
        payoutsReady: row.payouts_ready,
      };
    },
    async setRecipientAccount(kind, id, accountId) {
      must(await db.from(table(kind)).update({ stripe_account_id: accountId }).eq("id", id).is("stripe_account_id", null));
    },
    async setPayoutsReady(accountId, ready) {
      must(await db.from("farms").update({ payouts_ready: ready }).eq("stripe_account_id", accountId));
      must(await db.from("carriers").update({ payouts_ready: ready }).eq("stripe_account_id", accountId));
    },

    async getPlan(planId) {
      const p = must(await db.from("csa_plans").select("*, farm:farms(name,slug)").eq("id", planId).maybeSingle()) as any;
      if (!p) return null;
      const plan: CsaPlan = {
        id: p.id,
        farmId: p.farm_id,
        farmName: p.farm.name,
        farmSlug: p.farm.slug,
        name: p.name,
        priceOre: p.price_ore,
        capacity: p.capacity,
        active: p.active,
      };
      return plan;
    },
    async countActiveMembers(planId) {
      const { count, error } = await db
        .from("csa_memberships")
        .select("id", { count: "exact", head: true })
        .eq("plan_id", planId)
        .in("status", ["paid", "transferred"]);
      if (error) throw new Error(error.message);
      return count ?? 0;
    },
    async createMembership(m) {
      const row = must(
        await db
          .from("csa_memberships")
          .insert({ plan_id: m.planId, farm_id: m.farmId, member_name: m.name, member_email: m.email, amount_ore: m.amountOre })
          .select("id")
          .single(),
      ) as any;
      return row.id;
    },
    async setMembershipSession(id, sessionId) {
      must(await db.from("csa_memberships").update({ checkout_session_id: sessionId }).eq("id", id));
    },
    async getMembership(id) {
      const m = must(await db.from("csa_memberships").select("*").eq("id", id).maybeSingle()) as any;
      if (!m) return null;
      const out: Membership = {
        id: m.id,
        planId: m.plan_id,
        farmId: m.farm_id,
        amountOre: m.amount_ore,
        status: m.status,
        checkoutSessionId: m.checkout_session_id,
        chargeId: m.charge_id,
      };
      return out;
    },
    async listUnsettledMemberships(farmId) {
      const rows = must(await db.from("csa_memberships").select("id").eq("farm_id", farmId).eq("status", "paid")) as any[];
      return rows.map((r) => r.id);
    },
    async casMembership(id, from, to, patch) {
      const rows = must(
        await db
          .from("csa_memberships")
          .update({ status: to, ...(patch?.chargeId ? { charge_id: patch.chargeId } : {}) })
          .eq("id", id)
          .eq("status", from)
          .select("id"),
      ) as any[];
      return rows.length === 1;
    },

    async getOrder(id) {
      const o = must(await db.from("orders").select("*, order_lines(*)").eq("id", id).maybeSingle());
      return o ? mapOrder(o) : null;
    },
    async findOrderByInvoice(invoiceId) {
      const o = must(await db.from("orders").select("*, order_lines(*)").eq("invoice_id", invoiceId).maybeSingle());
      return o ? mapOrder(o) : null;
    },
    async getBuyer(id) {
      const p = must(await db.from("profiles").select("*").eq("id", id).maybeSingle()) as any;
      if (!p) return null;
      const b: Buyer = { id: p.id, email: p.email, name: p.display_name || p.email, stripeCustomerId: p.stripe_customer_id };
      return b;
    },
    async setBuyerCustomer(id, customerId) {
      must(await db.from("profiles").update({ stripe_customer_id: customerId }).eq("id", id).is("stripe_customer_id", null));
    },
    async acceptBid(orderId, carrierId, priceOre) {
      const rows = must(
        await db
          .from("orders")
          .update({ carrier_id: carrierId, carrier_price_ore: priceOre })
          .eq("id", orderId)
          .eq("status", "open")
          .select("id"),
      ) as any[];
      return rows.length === 1;
    },
    async casOrder(id, from, to, patch) {
      const update: Record<string, unknown> = { status: to };
      if (patch?.invoiceId) update.invoice_id = patch.invoiceId;
      if (patch?.hostedInvoiceUrl) update.hosted_invoice_url = patch.hostedInvoiceUrl;
      if (patch?.chargeId) update.charge_id = patch.chargeId;
      const rows = must(await db.from("orders").update(update).eq("id", id).eq("status", from).select("id")) as any[];
      return rows.length === 1;
    },

    async upsertTransfer(t) {
      const existing = must(await db.from("transfers").select("*").eq("idempotency_key", t.idempotencyKey).maybeSingle()) as any;
      const toRow = (r: any): TransferRow => ({
        idempotencyKey: r.idempotency_key,
        source: r.source,
        sourceId: r.source_id,
        destinationAccount: r.destination_account,
        amountOre: r.amount_ore,
        stripeTransferId: r.stripe_transfer_id,
        status: r.status,
      });
      if (existing) return toRow(existing);
      const { data, error } = await db
        .from("transfers")
        .insert({
          idempotency_key: t.idempotencyKey,
          source: t.source,
          source_id: t.sourceId,
          destination_account: t.destinationAccount,
          amount_ore: t.amountOre,
        })
        .select("*")
        .single();
      if (error) {
        // Lost a race with a concurrent insert: return the winner.
        const again = must(await db.from("transfers").select("*").eq("idempotency_key", t.idempotencyKey).single());
        return toRow(again);
      }
      return toRow(data);
    },
    async markTransfer(key, patch) {
      must(
        await db
          .from("transfers")
          .update({ status: patch.status, stripe_transfer_id: patch.stripeTransferId ?? null, error: patch.error ?? null })
          .eq("idempotency_key", key)
          .neq("status", "created"),
      );
    },

    async recordEvent(id, type) {
      const { error } = await db.from("stripe_events").insert({ id, type });
      if (!error) return true;
      if (error.code === "23505") return false; // unique violation → duplicate delivery
      throw new Error(error.message);
    },
    async markEventProcessed(id) {
      must(await db.from("stripe_events").update({ processed_at: new Date().toISOString() }).eq("id", id));
    },
    async forgetEvent(id) {
      must(await db.from("stripe_events").delete().eq("id", id));
    },
  };
}
