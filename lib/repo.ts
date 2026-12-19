// Data access used by the payment logic. The Supabase implementation lives in
// lib/repo-supabase.ts; tests use an in-memory implementation. Every state
// change that matters for money is a compare-and-set (expected status → new
// status) so duplicate or out-of-order webhooks can't double-process.

export type Recipient = {
  kind: "farm" | "carrier";
  id: string;
  name: string;
  email: string;
  stripeAccountId: string | null;
  payoutsReady: boolean;
};

export type CsaPlan = {
  id: string;
  farmId: string;
  farmName: string;
  farmSlug: string;
  name: string;
  priceOre: number;
  capacity: number;
  active: boolean;
};

export type Membership = {
  id: string;
  planId: string;
  farmId: string;
  amountOre: number;
  status: "pending" | "paid" | "transferred" | "refunded" | "expired";
  checkoutSessionId: string | null;
  chargeId: string | null;
};

export type OrderStatus = "open" | "invoiced" | "paid" | "delivered" | "settled" | "cancelled";

export type Order = {
  id: string;
  buyerId: string;
  title: string;
  status: OrderStatus;
  carrierId: string | null;
  carrierPriceOre: number | null;
  invoiceId: string | null;
  chargeId: string | null;
  lines: { farmId: string; description: string; quantity: number; unit: string; unitPriceOre: number }[];
};

export type Buyer = { id: string; email: string; name: string; stripeCustomerId: string | null };

export type TransferRow = {
  idempotencyKey: string;
  source: "csa" | "order";
  sourceId: string;
  destinationAccount: string;
  amountOre: number;
  stripeTransferId: string | null;
  status: "pending" | "created" | "failed";
};

export interface Repo {
  getRecipient(kind: Recipient["kind"], id: string): Promise<Recipient | null>;
  setRecipientAccount(kind: Recipient["kind"], id: string, accountId: string): Promise<void>;
  setPayoutsReady(accountId: string, ready: boolean): Promise<void>;

  getPlan(planId: string): Promise<CsaPlan | null>;
  countActiveMembers(planId: string): Promise<number>;
  createMembership(m: { planId: string; farmId: string; name: string; email: string; amountOre: number }): Promise<string>;
  setMembershipSession(membershipId: string, sessionId: string): Promise<void>;
  getMembership(id: string): Promise<Membership | null>;
  listUnsettledMemberships(farmId: string): Promise<string[]>;
  /** Returns true if the row was in `from` and is now `to`. */
  casMembership(id: string, from: Membership["status"], to: Membership["status"], patch?: { chargeId?: string }): Promise<boolean>;

  getOrder(id: string): Promise<Order | null>;
  getBuyer(id: string): Promise<Buyer | null>;
  setBuyerCustomer(id: string, customerId: string): Promise<void>;
  acceptBid(orderId: string, carrierId: string, priceOre: number): Promise<boolean>;
  casOrder(id: string, from: OrderStatus, to: OrderStatus, patch?: { invoiceId?: string; hostedInvoiceUrl?: string; chargeId?: string }): Promise<boolean>;
  findOrderByInvoice(invoiceId: string): Promise<Order | null>;

  /** Inserts if the key is new; returns the existing row otherwise. */
  upsertTransfer(t: Omit<TransferRow, "stripeTransferId" | "status">): Promise<TransferRow>;
  markTransfer(key: string, patch: { status: TransferRow["status"]; stripeTransferId?: string; error?: string }): Promise<void>;

  /** Returns false if this event id was already recorded (duplicate delivery). */
  recordEvent(id: string, type: string): Promise<boolean>;
  markEventProcessed(id: string): Promise<void>;
  forgetEvent(id: string): Promise<void>;
}
