// Marketplace allocation: which offers fill a kitchen's request. Pure, shared by server and UI.
//
// Per item: favourite farms first, then lowest price, then the earliest offer.
// Offers above the kitchen's max price are skipped. The last offer used may be
// taken partially, so the kitchen never gets more than it asked for.

export type ReqItem = { id: string; product: string; quantity: number; unit: string; maxUnitPriceOre: number | null };
export type Offer = { id: string; itemId: string; farmId: string; quantity: number; unitPriceOre: number; createdAt: string };

export type Allocation = {
  itemId: string;
  wanted: number;
  filled: number;
  missing: number;
  picks: { offerId: string; farmId: string; quantity: number; unitPriceOre: number; favorite: boolean }[];
  skipped: { offerId: string; reason: "over_max_price" | "not_needed" }[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function rankOffers(offers: Offer[], favorites: Set<string>): Offer[] {
  return [...offers].sort(
    (a, b) =>
      Number(favorites.has(b.farmId)) - Number(favorites.has(a.farmId)) ||
      a.unitPriceOre - b.unitPriceOre ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

export function allocate(items: ReqItem[], offers: Offer[], favorites: Set<string>): Allocation[] {
  return items.map((item) => {
    const mine = rankOffers(offers.filter((o) => o.itemId === item.id), favorites);
    let left = item.quantity;
    const picks: Allocation["picks"] = [];
    const skipped: Allocation["skipped"] = [];
    for (const o of mine) {
      if (item.maxUnitPriceOre != null && o.unitPriceOre > item.maxUnitPriceOre) {
        skipped.push({ offerId: o.id, reason: "over_max_price" });
        continue;
      }
      if (left <= 0) {
        skipped.push({ offerId: o.id, reason: "not_needed" });
        continue;
      }
      const q = round2(Math.min(left, o.quantity));
      picks.push({ offerId: o.id, farmId: o.farmId, quantity: q, unitPriceOre: o.unitPriceOre, favorite: favorites.has(o.farmId) });
      left = round2(left - q);
    }
    const filled = round2(item.quantity - left);
    return { itemId: item.id, wanted: item.quantity, filled, missing: round2(Math.max(0, left)), picks, skipped };
  });
}

/** Total in øre for the picked quantities (what the kitchen pays for goods). */
export function allocationTotalOre(a: Allocation[]): number {
  return a.reduce((s, x) => s + x.picks.reduce((t, p) => t + Math.round(p.quantity * p.unitPriceOre), 0), 0);
}

/** When non-favourite farms get to see the request. */
export function opensForAllAt(createdAt: string, favoritesFirstHours: number): Date {
  return new Date(new Date(createdAt).getTime() + favoritesFirstHours * 3600_000);
}
