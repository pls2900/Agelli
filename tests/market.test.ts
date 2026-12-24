import { describe, expect, it } from "vitest";
import { allocate, allocationTotalOre, opensForAllAt } from "@/lib/market";

const items = [
  { id: "carrots", product: "Gulerødder", quantity: 30, unit: "kg", maxUnitPriceOre: 2500 },
  { id: "kale", product: "Grønkål", quantity: 10, unit: "kg", maxUnitPriceOre: null },
];
const o = (id: string, itemId: string, farmId: string, quantity: number, unitPriceOre: number, createdAt = "2027-05-01T08:00:00Z") =>
  ({ id, itemId, farmId, quantity, unitPriceOre, createdAt });

describe("marketplace allocation", () => {
  it("favourites first even if they are more expensive, then cheapest", () => {
    const a = allocate(items, [o("1", "carrots", "cheap", 30, 1800), o("2", "carrots", "fav", 20, 2200)], new Set(["fav"]));
    expect(a[0].picks).toEqual([
      { offerId: "2", farmId: "fav", quantity: 20, unitPriceOre: 2200, favorite: true },
      { offerId: "1", farmId: "cheap", quantity: 10, unitPriceOre: 1800, favorite: false },
    ]);
    expect(a[0].missing).toBe(0);
  });
  it("skips offers above the max price and reports what is missing", () => {
    const a = allocate(items, [o("1", "carrots", "x", 10, 3000), o("2", "carrots", "y", 12.5, 2000)], new Set());
    expect(a[0].filled).toBe(12.5);
    expect(a[0].missing).toBe(17.5);
    expect(a[0].skipped).toEqual([{ offerId: "1", reason: "over_max_price" }]);
  });
  it("never allocates more than asked; extra offers are not needed", () => {
    const a = allocate(items, [o("1", "kale", "a", 8, 3000, "2027-05-01T07:00:00Z"), o("2", "kale", "b", 8, 3000, "2027-05-01T09:00:00Z"), o("3", "kale", "c", 5, 3500)], new Set());
    expect(a[1].picks.map((p) => [p.farmId, p.quantity])).toEqual([["a", 8], ["b", 2]]);
    expect(a[1].skipped).toEqual([{ offerId: "3", reason: "not_needed" }]);
  });
  it("totals the picked goods", () => {
    const a = allocate(items, [o("1", "carrots", "a", 30, 2000), o("2", "kale", "b", 10, 3000)], new Set());
    expect(allocationTotalOre(a)).toBe(30 * 2000 + 10 * 3000);
  });
  it("computes when the request opens for everyone", () => {
    expect(opensForAllAt("2027-05-01T08:00:00Z", 24).toISOString()).toBe("2027-05-02T08:00:00.000Z");
  });
});
