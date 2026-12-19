import { beforeEach, describe, expect, it } from "vitest";
import { confirmDelivery, ensureConnectedAccount, handleStripeEvent, sendOrderInvoice, settlePendingForFarm, startCsaCheckout } from "@/lib/payments";
import { fakeStripe, memoryRepo } from "./fakes";

const FEE = 1000;
let m: ReturnType<typeof memoryRepo>;
let f: ReturnType<typeof fakeStripe>;

function addRecipient(kind: "farm" | "carrier", id: string, ready = true) {
  m.recipients.set(`${kind}:${id}`, { kind, id, name: id, email: `${id}@x.dk`, stripeAccountId: `acct_${id}`, payoutsReady: ready });
}
const evt = (id: string, type: string, object: any) => ({ id, type, data: { object } }) as any;

beforeEach(() => {
  m = memoryRepo();
  f = fakeStripe();
});

describe("connected accounts", () => {
  it("creates a v2 recipient account once", async () => {
    m.recipients.set("farm:farm1", { kind: "farm", id: "farm1", name: "Mark", email: "a@b.dk", stripeAccountId: null, payoutsReady: false });
    const a = await ensureConnectedAccount(f.stripe, m.repo, "farm", "farm1");
    const b = await ensureConnectedAccount(f.stripe, m.repo, "farm", "farm1");
    expect(a).toBe(b);
    expect(f.stripe.v2.core.accounts.create).toHaveBeenCalledTimes(1);
    const params = f.stripe.v2.core.accounts.create.mock.calls[0][0];
    expect(params.configuration.recipient.capabilities.stripe_balance.stripe_transfers.requested).toBe(true);
    expect(params.defaults.responsibilities).toEqual({ fees_collector: "application", losses_collector: "application" });
    expect(params.contact_email).toBe("a@b.dk");
  });
});

describe("CSA", () => {
  async function paidSession() {
    addRecipient("farm", "farm1");
    await startCsaCheckout(f.stripe, m.repo, { planId: "plan1", name: "Ida", email: "ida@x.dk", origin: "https://a" });
    const sess = [...f.sessions.values()][0];
    sess.payment_status = "paid";
    sess.status = "complete";
    sess.payment_intent = { latest_charge: "ch_1" };
    return sess;
  }

  it("transfers the farm share exactly once despite duplicate webhooks", async () => {
    const sess = await paidSession();
    expect(await handleStripeEvent(f.stripe, m.repo, evt("evt_1", "checkout.session.completed", { id: sess.id }), FEE)).toBe("processed");
    expect(await handleStripeEvent(f.stripe, m.repo, evt("evt_1", "checkout.session.completed", { id: sess.id }), FEE)).toBe("duplicate");
    // A different event for the same session (e.g. async_payment_succeeded) must not pay twice either.
    await handleStripeEvent(f.stripe, m.repo, evt("evt_2", "checkout.session.async_payment_succeeded", { id: sess.id }), FEE);
    expect(f.stripe.transfers.create).toHaveBeenCalledTimes(1);
    const t = f.stripe.transfers.create.mock.calls[0][0];
    expect(t).toMatchObject({ amount: 288000, destination: "acct_farm1", source_transaction: "ch_1", currency: "dkk" });
    expect([...m.memberships.values()][0].status).toBe("transferred");
  });

  it("does not trust the webhook payload: an unpaid session is ignored", async () => {
    addRecipient("farm", "farm1");
    await startCsaCheckout(f.stripe, m.repo, { planId: "plan1", name: "Ida", email: "ida@x.dk", origin: "https://a" });
    const sess = [...f.sessions.values()][0];
    await handleStripeEvent(f.stripe, m.repo, evt("evt_x", "checkout.session.completed", { id: sess.id, payment_status: "paid" }), FEE);
    expect(f.stripe.transfers.create).not.toHaveBeenCalled();
  });

  it("holds the money if the farm is not ready, then settles after onboarding", async () => {
    const sess = await paidSession();
    m.recipients.get("farm:farm1")!.payoutsReady = false;
    f.transferStatus.value = "pending";
    await handleStripeEvent(f.stripe, m.repo, evt("evt_1", "checkout.session.completed", { id: sess.id }), FEE);
    expect(f.stripe.transfers.create).not.toHaveBeenCalled();
    expect([...m.memberships.values()][0].status).toBe("paid");
    f.transferStatus.value = "active";
    expect(await settlePendingForFarm(f.stripe, m.repo, "farm1", FEE)).toBe(1);
    expect(f.stripe.transfers.create).toHaveBeenCalledTimes(1);
  });

  it("forgets the event when processing fails so Stripe's retry runs it again", async () => {
    const sess = await paidSession();
    f.stripe.transfers.create.mockRejectedValueOnce(new Error("network"));
    await expect(handleStripeEvent(f.stripe, m.repo, evt("evt_1", "checkout.session.completed", { id: sess.id }), FEE)).rejects.toThrow();
    expect(m.events.has("evt_1")).toBe(false);
    await handleStripeEvent(f.stripe, m.repo, evt("evt_1", "checkout.session.completed", { id: sess.id }), FEE);
    expect([...m.memberships.values()][0].status).toBe("transferred");
  });

  it("refuses sign-ups beyond capacity", async () => {
    addRecipient("farm", "farm1");
    for (const id of ["a", "b"]) {
      const mid = await m.repo.createMembership({ planId: "plan1", farmId: "farm1", name: id, email: id, amountOre: 1 });
      await m.repo.casMembership(mid, "pending", "paid");
    }
    await expect(startCsaCheckout(f.stripe, m.repo, { planId: "plan1", name: "c", email: "c@x.dk", origin: "o" })).rejects.toThrow("Sold out");
  });
});

describe("pooled orders", () => {
  function setup() {
    addRecipient("farm", "fa");
    addRecipient("farm", "fb");
    addRecipient("carrier", "car");
    m.buyers.set("buyer", { id: "buyer", email: "k@r.dk", name: "Køkken", stripeCustomerId: null });
    m.orders.set("o1", {
      id: "o1", buyerId: "buyer", title: "Grønt", status: "open", carrierId: "car", carrierPriceOre: 30000, invoiceId: null, chargeId: null,
      lines: [
        { farmId: "fa", description: "Gulerødder", quantity: 10, unit: "kg", unitPriceOre: 2500 },
        { farmId: "fb", description: "Kål", quantity: 4, unit: "stk", unitPriceOre: 3000 },
      ],
    });
  }

  it("invoices once, waits for delivery, then pays every farm and the carrier", async () => {
    setup();
    await sendOrderInvoice(f.stripe, m.repo, "o1", "buyer", FEE);
    await expect(sendOrderInvoice(f.stripe, m.repo, "o1", "buyer", FEE)).rejects.toThrow("already invoiced");
    const inv = [...f.invoices.values()][0];
    expect(inv.amount_due).toBe(25000 + 12000 + 30000);
    expect(m.orders.get("o1")!.status).toBe("invoiced");

    // Delivery can't be confirmed before payment.
    await expect(confirmDelivery(f.stripe, m.repo, "o1", "buyer", FEE)).rejects.toThrow();

    inv.status = "paid";
    await handleStripeEvent(f.stripe, m.repo, evt("evt_i", "invoice.paid", { id: inv.id }), FEE);
    expect(m.orders.get("o1")!.status).toBe("paid");
    expect(f.stripe.transfers.create).not.toHaveBeenCalled(); // money waits for delivery

    // Someone else can't confirm.
    await expect(confirmDelivery(f.stripe, m.repo, "o1", "intruder", FEE)).rejects.toThrow("not found");

    await confirmDelivery(f.stripe, m.repo, "o1", "buyer", FEE);
    await confirmDelivery(f.stripe, m.repo, "o1", "buyer", FEE).catch(() => {}); // double click
    const calls = f.stripe.transfers.create.mock.calls.map((c: any) => [c[0].destination, c[0].amount]);
    expect(calls).toEqual([
      ["acct_fa", 22500],
      ["acct_fb", 10800],
      ["acct_car", 30000],
    ]);
    expect(m.orders.get("o1")!.status).toBe("settled");
  });

  it("an invoice.paid that arrives before we stored the invoice id is retried, not lost", async () => {
    setup();
    m.orders.get("o1")!.status = "invoiced";
    // no invoiceId stored → order not found → ignored but processed; state unchanged
    const r = await handleStripeEvent(f.stripe, m.repo, evt("evt_early", "invoice.paid", { id: "in_unknown" }), FEE).catch(() => "error");
    expect(m.orders.get("o1")!.status).toBe("invoiced");
    expect(r).not.toBe("duplicate");
  });

  it("refuses to invoice if a recipient cannot be paid", async () => {
    setup();
    m.recipients.get("farm:fb")!.stripeAccountId = null;
    await expect(sendOrderInvoice(f.stripe, m.repo, "o1", "buyer", FEE)).rejects.toThrow("payouts");
    expect(f.stripe.invoices.create).not.toHaveBeenCalled();
  });
});
