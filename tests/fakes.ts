import { vi } from "vitest";
import type { Membership, Order, Recipient, Repo, TransferRow } from "@/lib/repo";

export function memoryRepo() {
  const recipients = new Map<string, Recipient>();
  const memberships = new Map<string, Membership & { name: string; email: string }>();
  const orders = new Map<string, Order>();
  const transfers = new Map<string, TransferRow>();
  const events = new Set<string>();
  const buyers = new Map<string, { id: string; email: string; name: string; stripeCustomerId: string | null }>();
  let n = 0;
  const plan = { id: "plan1", farmId: "farm1", farmName: "Mark", farmSlug: "mark", name: "Kasse", priceOre: 320000, capacity: 2, active: true };

  const repo: Repo = {
    getRecipient: async (kind, id) => recipients.get(`${kind}:${id}`) ?? null,
    setRecipientAccount: async (kind, id, acct) => {
      const r = recipients.get(`${kind}:${id}`)!;
      if (!r.stripeAccountId) r.stripeAccountId = acct;
    },
    setPayoutsReady: async (acct, ready) => {
      for (const r of recipients.values()) if (r.stripeAccountId === acct) r.payoutsReady = ready;
    },
    getPlan: async (id) => (id === plan.id ? plan : null),
    countActiveMembers: async () => [...memberships.values()].filter((m) => m.status === "paid" || m.status === "transferred").length,
    createMembership: async (m) => {
      const id = `mem${++n}`;
      memberships.set(id, { id, planId: m.planId, farmId: m.farmId, amountOre: m.amountOre, status: "pending", checkoutSessionId: null, chargeId: null, name: m.name, email: m.email });
      return id;
    },
    setMembershipSession: async (id, s) => void (memberships.get(id)!.checkoutSessionId = s),
    getMembership: async (id) => memberships.get(id) ?? null,
    listUnsettledMemberships: async (farmId) => [...memberships.values()].filter((m) => m.farmId === farmId && m.status === "paid").map((m) => m.id),
    casMembership: async (id, from, to, patch) => {
      const m = memberships.get(id);
      if (!m || m.status !== from) return false;
      m.status = to;
      if (patch?.chargeId) m.chargeId = patch.chargeId;
      return true;
    },
    getOrder: async (id) => orders.get(id) ?? null,
    findOrderByInvoice: async (inv) => [...orders.values()].find((o) => o.invoiceId === inv) ?? null,
    getBuyer: async (id) => buyers.get(id) ?? null,
    setBuyerCustomer: async (id, c) => void (buyers.get(id)!.stripeCustomerId = c),
    acceptBid: async (orderId, carrierId, price) => {
      const o = orders.get(orderId);
      if (!o || o.status !== "open") return false;
      o.carrierId = carrierId;
      o.carrierPriceOre = price;
      return true;
    },
    casOrder: async (id, from, to, patch) => {
      const o = orders.get(id);
      if (!o || o.status !== from) return false;
      o.status = to;
      if (patch?.invoiceId) o.invoiceId = patch.invoiceId;
      if (patch?.chargeId) o.chargeId = patch.chargeId;
      return true;
    },
    upsertTransfer: async (t) => {
      const ex = transfers.get(t.idempotencyKey);
      if (ex) return ex;
      const row: TransferRow = { ...t, stripeTransferId: null, status: "pending" };
      transfers.set(t.idempotencyKey, row);
      return row;
    },
    markTransfer: async (key, p) => {
      const t = transfers.get(key)!;
      if (t.status === "created") return;
      t.status = p.status;
      if (p.stripeTransferId) t.stripeTransferId = p.stripeTransferId;
    },
    recordEvent: async (id) => (events.has(id) ? false : (events.add(id), true)),
    markEventProcessed: async () => {},
    forgetEvent: async (id) => void events.delete(id),
  };
  return { repo, recipients, memberships, orders, transfers, events, buyers, plan };
}

/** Stripe double: honours idempotency keys like the real API. */
export function fakeStripe() {
  const byKey = new Map<string, unknown>();
  let n = 0;
  const idem = <T>(opts: { idempotencyKey?: string } | undefined, make: () => T): T => {
    const k = opts?.idempotencyKey;
    if (k && byKey.has(k)) return byKey.get(k) as T;
    const v = make();
    if (k) byKey.set(k, v);
    return v;
  };
  const sessions = new Map<string, any>();
  const invoices = new Map<string, any>();
  const transferStatus = { value: "active" as string };
  const s = {
    v2: {
      core: {
        accounts: {
          create: vi.fn(async (_p: any, o?: any) => idem(o, () => ({ id: `acct_${++n}` }))),
          retrieve: vi.fn(async () => ({ configuration: { recipient: { capabilities: { stripe_balance: { stripe_transfers: { status: transferStatus.value } } } } } })),
        },
      },
    },
    accountSessions: { create: vi.fn(async () => ({ client_secret: "secret" })) },
    checkout: {
      sessions: {
        create: vi.fn(async (p: any, o?: any) =>
          idem(o, () => {
            const sess = { id: `cs_${++n}`, url: "https://checkout.test", metadata: p.metadata, payment_status: "unpaid", status: "open", payment_intent: null as any };
            sessions.set(sess.id, sess);
            return sess;
          }),
        ),
        retrieve: vi.fn(async (id: string) => sessions.get(id)),
      },
    },
    transfers: { create: vi.fn(async (p: any, o?: any) => idem(o, () => ({ id: `tr_${++n}`, ...p }))) },
    customers: { create: vi.fn(async (_p: any, o?: any) => idem(o, () => ({ id: `cus_${++n}` }))) },
    invoiceItems: {
      create: vi.fn(async (p: any, o?: any) =>
        idem(o, () => {
          invoices.get(p.invoice).items.push(p.amount);
          return { id: `ii_${++n}` };
        }),
      ),
    },
    invoices: {
      create: vi.fn(async (p: any, o?: any) =>
        idem(o, () => {
          const inv = { id: `in_${++n}`, status: "draft", items: [] as number[], amount_due: 0, hosted_invoice_url: "https://invoice.test", metadata: p.metadata };
          invoices.set(inv.id, inv);
          return inv;
        }),
      ),
      finalizeInvoice: vi.fn(async (id: string) => {
        const inv = invoices.get(id);
        inv.status = "open";
        inv.amount_due = inv.items.reduce((a: number, b: number) => a + b, 0);
        return inv;
      }),
      sendInvoice: vi.fn(async (id: string) => invoices.get(id)),
      retrieve: vi.fn(async (id: string) => invoices.get(id)),
    },
    invoicePayments: {
      list: vi.fn(async () => ({ data: [{ status: "paid", payment: { payment_intent: { latest_charge: "ch_inv" } } }] })),
    },
  };
  return { stripe: s as any, sessions, invoices, transferStatus };
}
