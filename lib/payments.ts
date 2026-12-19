// Stripe money flows for Agelli. Server-only.
//
// Model: Connect marketplace, Separate Charges and Transfers.
//  - Buyers pay the PLATFORM (Checkout for CSA, Invoicing for pooled orders).
//  - After payment (CSA) or confirmed delivery (orders) the platform transfers
//    each farm/carrier their share with `source_transaction`, keeping the
//    commission by transferring less.
//  - Farms and carriers are Accounts v2 with the `recipient` configuration and
//    `stripe_balance.stripe_transfers`, onboarded with embedded onboarding.
//
// Every Stripe write carries an idempotency key derived from our own ids, and
// every DB state change is compare-and-set, so retries and duplicate webhooks
// are safe.

import type Stripe from "stripe";
import { splitCsa, splitOrder } from "./money";
import type { Recipient, Repo } from "./repo";

export class PaymentError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

// ── Connected accounts ──────────────────────────────────────────────────────

export async function ensureConnectedAccount(
  stripe: Stripe,
  repo: Repo,
  kind: Recipient["kind"],
  id: string,
): Promise<string> {
  const r = await repo.getRecipient(kind, id);
  if (!r) throw new PaymentError("Recipient not found", "not_found");
  if (r.stripeAccountId) return r.stripeAccountId;

  const account = await stripe.v2.core.accounts.create(
    {
      display_name: r.name,
      contact_email: r.email,
      dashboard: "express",
      identity: { country: "dk" },
      defaults: {
        currency: "dkk",
        locales: ["da-DK"],
        responsibilities: { fees_collector: "application", losses_collector: "application" },
      },
      configuration: {
        recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } },
      },
      metadata: { agelli_kind: kind, agelli_id: id },
      include: ["configuration.recipient"],
    },
    { idempotencyKey: `acct_${kind}_${id}` },
  );
  await repo.setRecipientAccount(kind, id, account.id);
  return account.id;
}

/** Client secret for the embedded onboarding component. Never log or store it. */
export async function createOnboardingSession(stripe: Stripe, accountId: string): Promise<string> {
  const session = await stripe.accountSessions.create({
    account: accountId,
    components: { account_onboarding: { enabled: true } },
  });
  return session.client_secret;
}

/** Re-reads the account from Stripe and stores whether transfers are possible. */
export async function refreshPayoutStatus(stripe: Stripe, repo: Repo, accountId: string): Promise<boolean> {
  const account = await stripe.v2.core.accounts.retrieve(accountId, { include: ["configuration.recipient"] });
  const status = account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status;
  const ready = status === "active";
  await repo.setPayoutsReady(accountId, ready);
  return ready;
}

async function requireReadyAccount(stripe: Stripe, repo: Repo, r: Recipient): Promise<string> {
  if (!r.stripeAccountId) throw new PaymentError(`${r.name} has not set up payouts`, "recipient_not_onboarded");
  if (r.payoutsReady) return r.stripeAccountId;
  if (await refreshPayoutStatus(stripe, repo, r.stripeAccountId)) return r.stripeAccountId;
  throw new PaymentError(`${r.name} cannot receive transfers yet`, "recipient_not_ready");
}

async function transferOnce(
  stripe: Stripe,
  repo: Repo,
  t: { key: string; source: "csa" | "order"; sourceId: string; destination: string; amountOre: number; chargeId: string; group: string },
): Promise<void> {
  if (t.amountOre <= 0) return;
  const row = await repo.upsertTransfer({
    idempotencyKey: t.key,
    source: t.source,
    sourceId: t.sourceId,
    destinationAccount: t.destination,
    amountOre: t.amountOre,
  });
  if (row.status === "created") return;
  try {
    const tr = await stripe.transfers.create(
      {
        amount: row.amountOre,
        currency: "dkk",
        destination: row.destinationAccount,
        source_transaction: t.chargeId,
        transfer_group: t.group,
        metadata: { agelli_source: t.source, agelli_source_id: t.sourceId },
      },
      { idempotencyKey: t.key },
    );
    await repo.markTransfer(t.key, { status: "created", stripeTransferId: tr.id });
  } catch (e) {
    await repo.markTransfer(t.key, { status: "failed", error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

// ── CSA ─────────────────────────────────────────────────────────────────────

export async function startCsaCheckout(
  stripe: Stripe,
  repo: Repo,
  input: { planId: string; name: string; email: string; origin: string },
): Promise<string> {
  const plan = await repo.getPlan(input.planId);
  if (!plan || !plan.active) throw new PaymentError("This CSA share is not available", "plan_unavailable");
  if ((await repo.countActiveMembers(plan.id)) >= plan.capacity) throw new PaymentError("Sold out", "sold_out");
  const farm = await repo.getRecipient("farm", plan.farmId);
  if (!farm?.stripeAccountId) throw new PaymentError("The farm has not set up payouts yet", "recipient_not_onboarded");

  const membershipId = await repo.createMembership({
    planId: plan.id,
    farmId: plan.farmId,
    name: input.name,
    email: input.email,
    amountOre: plan.priceOre,
  });

  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      currency: "dkk",
      customer_email: input.email,
      client_reference_id: membershipId,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "dkk",
            unit_amount: plan.priceOre,
            product_data: { name: `${plan.name} · ${plan.farmName}` },
          },
        },
      ],
      // Payment methods (card, MobilePay …) come from the Dashboard settings.
      payment_intent_data: {
        transfer_group: `csa_${membershipId}`,
        metadata: { agelli_kind: "csa", membership_id: membershipId },
      },
      metadata: { agelli_kind: "csa", membership_id: membershipId },
      success_url: `${input.origin}/g/${plan.farmSlug}?tak=1`,
      cancel_url: `${input.origin}/g/${plan.farmSlug}`,
    },
    { idempotencyKey: `csa_checkout_${membershipId}` },
  );
  await repo.setMembershipSession(membershipId, session.id);
  if (!session.url) throw new PaymentError("Checkout did not return a URL", "stripe_error");
  return session.url;
}

export async function settleCsa(stripe: Stripe, repo: Repo, membershipId: string, feeBps: number): Promise<void> {
  const m = await repo.getMembership(membershipId);
  if (!m || m.status !== "paid" || !m.chargeId) return;
  const farm = await repo.getRecipient("farm", m.farmId);
  if (!farm) throw new PaymentError("Farm not found", "not_found");
  const destination = await requireReadyAccount(stripe, repo, farm);
  const { farmOre } = splitCsa(m.amountOre, feeBps);
  await transferOnce(stripe, repo, {
    key: `tr_csa_${m.id}`,
    source: "csa",
    sourceId: m.id,
    destination,
    amountOre: farmOre,
    chargeId: m.chargeId,
    group: `csa_${m.id}`,
  });
  await repo.casMembership(m.id, "paid", "transferred");
}

// ── Pooled orders (restaurants / kitchens) ─────────────────────────────────

export async function acceptCarrierBid(repo: Repo, orderId: string, buyerId: string, carrierId: string, priceOre: number) {
  const order = await repo.getOrder(orderId);
  if (!order || order.buyerId !== buyerId) throw new PaymentError("Order not found", "not_found");
  if (order.status !== "open") throw new PaymentError("Order is no longer open", "bad_state");
  if (!(await repo.acceptBid(orderId, carrierId, priceOre))) throw new PaymentError("Could not accept bid", "bad_state");
}

export async function sendOrderInvoice(
  stripe: Stripe,
  repo: Repo,
  orderId: string,
  buyerId: string,
  feeBps: number,
): Promise<string> {
  const order = await repo.getOrder(orderId);
  if (!order || order.buyerId !== buyerId) throw new PaymentError("Order not found", "not_found");
  if (order.status !== "open") throw new PaymentError("Order already invoiced", "bad_state");
  if (!order.carrierId || order.carrierPriceOre == null) throw new PaymentError("Choose a carrier first", "no_carrier");

  const split = splitOrder(order.lines, order.carrierPriceOre, feeBps);

  // Everyone must be able to receive money before we bill the buyer.
  for (const f of split.farms) {
    const farm = await repo.getRecipient("farm", f.farmId);
    if (!farm?.stripeAccountId) throw new PaymentError(`${farm?.name ?? "A farm"} has not set up payouts`, "recipient_not_onboarded");
  }
  const carrier = await repo.getRecipient("carrier", order.carrierId);
  if (!carrier?.stripeAccountId) throw new PaymentError("The carrier has not set up payouts", "recipient_not_onboarded");

  const buyer = await repo.getBuyer(buyerId);
  if (!buyer) throw new PaymentError("Buyer not found", "not_found");
  let customerId = buyer.stripeCustomerId;
  if (!customerId) {
    const c = await stripe.customers.create(
      { email: buyer.email, name: buyer.name, metadata: { agelli_profile_id: buyer.id } },
      { idempotencyKey: `cus_${buyer.id}` },
    );
    customerId = c.id;
    await repo.setBuyerCustomer(buyer.id, customerId);
  }

  let invoice = await stripe.invoices.create(
    {
      customer: customerId,
      currency: "dkk",
      collection_method: "send_invoice",
      days_until_due: 14,
      pending_invoice_items_behavior: "exclude",
      description: order.title,
      metadata: { agelli_kind: "order", order_id: order.id },
    },
    { idempotencyKey: `inv_${order.id}` },
  );

  if (invoice.status === "draft") {
    for (const [i, l] of order.lines.entries()) {
      await stripe.invoiceItems.create(
        {
          customer: customerId,
          invoice: invoice.id,
          currency: "dkk",
          amount: Math.round(l.quantity * l.unitPriceOre),
          description: `${l.description} — ${l.quantity} ${l.unit}`,
          metadata: { farm_id: l.farmId },
        },
        { idempotencyKey: `ii_${order.id}_${i}` },
      );
    }
    await stripe.invoiceItems.create(
      { customer: customerId, invoice: invoice.id, currency: "dkk", amount: split.carrierOre, description: `Levering · ${carrier.name}` },
      { idempotencyKey: `ii_${order.id}_carrier` },
    );
    invoice = await stripe.invoices.finalizeInvoice(invoice.id!, {}, { idempotencyKey: `inv_fin_${order.id}` });
  }

  if (invoice.amount_due !== split.totalOre) {
    throw new PaymentError(`Invoice total ${invoice.amount_due} ≠ order total ${split.totalOre}`, "amount_mismatch");
  }
  if (invoice.status === "open") {
    await stripe.invoices.sendInvoice(invoice.id!, {}, { idempotencyKey: `inv_send_${order.id}` });
  }
  await repo.casOrder(order.id, "open", "invoiced", {
    invoiceId: invoice.id!,
    hostedInvoiceUrl: invoice.hosted_invoice_url ?? undefined,
  });
  return invoice.hosted_invoice_url ?? "";
}

export async function confirmDelivery(stripe: Stripe, repo: Repo, orderId: string, buyerId: string, feeBps: number) {
  const order = await repo.getOrder(orderId);
  if (!order || order.buyerId !== buyerId) throw new PaymentError("Order not found", "not_found");
  if (order.status === "paid") await repo.casOrder(order.id, "paid", "delivered");
  else if (order.status !== "delivered") throw new PaymentError("The invoice must be paid first", "bad_state");
  await settleOrder(stripe, repo, orderId, feeBps);
}

export async function settleOrder(stripe: Stripe, repo: Repo, orderId: string, feeBps: number): Promise<void> {
  const order = await repo.getOrder(orderId);
  if (!order || order.status !== "delivered" || !order.chargeId || !order.carrierId || order.carrierPriceOre == null) return;
  const split = splitOrder(order.lines, order.carrierPriceOre, feeBps);

  const payouts: { kind: Recipient["kind"]; id: string; amountOre: number }[] = [
    ...split.farms.map((f) => ({ kind: "farm" as const, id: f.farmId, amountOre: f.payoutOre })),
    { kind: "carrier", id: order.carrierId, amountOre: split.carrierOre },
  ];
  for (const p of payouts) {
    const r = await repo.getRecipient(p.kind, p.id);
    if (!r) throw new PaymentError("Recipient not found", "not_found");
    const destination = await requireReadyAccount(stripe, repo, r);
    await transferOnce(stripe, repo, {
      key: `tr_order_${order.id}_${p.kind}_${p.id}`,
      source: "order",
      sourceId: order.id,
      destination,
      amountOre: p.amountOre,
      chargeId: order.chargeId,
      group: `order_${order.id}`,
    });
  }
  await repo.casOrder(order.id, "delivered", "settled");
}

// ── Webhooks ────────────────────────────────────────────────────────────────

async function chargeIdForInvoice(stripe: Stripe, invoiceId: string): Promise<string | null> {
  const payments = await stripe.invoicePayments.list({ invoice: invoiceId, expand: ["data.payment.payment_intent"] });
  for (const p of payments.data) {
    if (p.status !== "paid") continue;
    const pi = p.payment.payment_intent;
    if (pi && typeof pi !== "string") {
      const ch = pi.latest_charge;
      if (ch) return typeof ch === "string" ? ch : ch.id;
    }
  }
  return null;
}

export type WebhookResult = "processed" | "duplicate" | "ignored";

/**
 * The event payload is only a hint: we always re-fetch the object from Stripe
 * and move our own state with compare-and-set. If processing throws, the event
 * is forgotten so Stripe's retry processes it again.
 */
export async function handleStripeEvent(stripe: Stripe, repo: Repo, event: Stripe.Event, feeBps: number): Promise<WebhookResult> {
  const handled = [
    "checkout.session.completed",
    "checkout.session.async_payment_succeeded",
    "checkout.session.expired",
    "invoice.paid",
  ];
  if (!handled.includes(event.type)) return "ignored";
  if (!(await repo.recordEvent(event.id, event.type))) return "duplicate";

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const hint = event.data.object as Stripe.Checkout.Session;
        const session = await stripe.checkout.sessions.retrieve(hint.id, { expand: ["payment_intent.latest_charge"] });
        const membershipId = session.metadata?.membership_id;
        if (session.metadata?.agelli_kind !== "csa" || !membershipId) break;
        if (session.payment_status !== "paid") break; // async methods: wait for async_payment_succeeded
        const pi = session.payment_intent as Stripe.PaymentIntent | null;
        const ch = pi?.latest_charge;
        const chargeId = ch ? (typeof ch === "string" ? ch : ch.id) : null;
        if (!chargeId) throw new Error("Paid session without charge");
        await repo.casMembership(membershipId, "pending", "paid", { chargeId });
        // Also covers a previous attempt that was paid but failed to transfer.
        try {
          await settleCsa(stripe, repo, membershipId, feeBps);
        } catch (e) {
          // Farm not onboarded yet: the money stays on the platform and the
          // membership stays "paid"; it is settled when the farm finishes onboarding.
          if (!(e instanceof PaymentError && e.code.startsWith("recipient_"))) throw e;
        }
        break;
      }
      case "checkout.session.expired": {
        const hint = event.data.object as Stripe.Checkout.Session;
        const session = await stripe.checkout.sessions.retrieve(hint.id);
        const membershipId = session.metadata?.membership_id;
        if (membershipId && session.status === "expired") await repo.casMembership(membershipId, "pending", "expired");
        break;
      }
      case "invoice.paid": {
        const hint = event.data.object as Stripe.Invoice;
        const invoice = await stripe.invoices.retrieve(hint.id!);
        if (invoice.status !== "paid") break;
        const order = await repo.findOrderByInvoice(invoice.id!);
        if (!order) break;
        const chargeId = await chargeIdForInvoice(stripe, invoice.id!);
        if (!chargeId) throw new Error("Paid invoice without charge");
        await repo.casOrder(order.id, "invoiced", "paid", { chargeId });
        break;
      }
    }
    await repo.markEventProcessed(event.id);
    return "processed";
  } catch (e) {
    await repo.forgetEvent(event.id);
    throw e;
  }
}

/** Called when a farm returns from onboarding: settle CSA payments that waited for it. */
export async function settlePendingForFarm(stripe: Stripe, repo: Repo, farmId: string, feeBps: number): Promise<number> {
  let n = 0;
  for (const id of await repo.listUnsettledMemberships(farmId)) {
    await settleCsa(stripe, repo, id, feeBps);
    n++;
  }
  return n;
}
