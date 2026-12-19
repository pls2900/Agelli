// Pure money logic. All amounts are integer øre (1 DKK = 100 øre).
// The platform keeps its commission by transferring LESS to recipients
// (separate charges and transfers) — never via application_fee_amount.

export type Line = { farmId: string; quantity: number; unitPriceOre: number };

export function lineTotalOre(l: Pick<Line, "quantity" | "unitPriceOre">): number {
  // quantity may have 2 decimals (e.g. 2.5 kg); round to whole øre.
  return Math.round(l.quantity * l.unitPriceOre);
}

/** Commission on an amount, rounded half-up, in basis points (1000 = 10 %). */
export function feeOre(amountOre: number, feeBps: number): number {
  if (!Number.isInteger(amountOre) || amountOre < 0) throw new Error("amount must be non-negative øre");
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 5000) throw new Error("feeBps out of range");
  return Math.floor((amountOre * feeBps + 5000) / 10000);
}

export type CsaSplit = { farmOre: number; platformOre: number };

export function splitCsa(amountOre: number, feeBps: number): CsaSplit {
  const platformOre = feeOre(amountOre, feeBps);
  return { farmOre: amountOre - platformOre, platformOre };
}

export type OrderSplit = {
  totalOre: number;                 // what the buyer pays (goods + delivery)
  farms: { farmId: string; grossOre: number; payoutOre: number }[];
  carrierOre: number;               // carrier gets their full bid
  platformOre: number;              // commission on goods only
};

/**
 * Pooled order: several farms + one carrier in one invoice.
 * Commission is taken from the farms' goods; the carrier is paid their bid in full.
 * Invariant: sum(payouts) + carrierOre + platformOre === totalOre.
 */
export function splitOrder(lines: Line[], carrierOre: number, feeBps: number): OrderSplit {
  if (lines.length === 0) throw new Error("order has no lines");
  if (!Number.isInteger(carrierOre) || carrierOre < 0) throw new Error("carrier price must be non-negative øre");
  const byFarm = new Map<string, number>();
  for (const l of lines) byFarm.set(l.farmId, (byFarm.get(l.farmId) ?? 0) + lineTotalOre(l));
  const farms = [...byFarm.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([farmId, grossOre]) => {
      const fee = feeOre(grossOre, feeBps);
      return { farmId, grossOre, payoutOre: grossOre - fee };
    });
  const goods = farms.reduce((s, f) => s + f.grossOre, 0);
  const platformOre = farms.reduce((s, f) => s + (f.grossOre - f.payoutOre), 0);
  return { totalOre: goods + carrierOre, farms, carrierOre, platformOre };
}

export function formatDkk(ore: number, locale = "da-DK"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency: "DKK" }).format(ore / 100);
}

/** Parses "1.234,50" / "1234.5" / "1234" kroner into øre. Returns null if invalid. */
export function parseDkkToOre(input: string): number | null {
  const s = input.trim().replace(/\s|kr\.?/gi, "");
  if (!s) return null;
  const normalized = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  return Math.round(parseFloat(normalized) * 100);
}
