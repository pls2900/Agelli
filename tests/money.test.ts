import { describe, expect, it } from "vitest";
import { feeOre, parseDkkToOre, splitCsa, splitOrder } from "@/lib/money";

describe("money", () => {
  it("takes commission half-up in øre", () => {
    expect(feeOre(320000, 1000)).toBe(32000);
    expect(feeOre(5, 1000)).toBe(1); // 0.5 → 1
    expect(feeOre(4, 1000)).toBe(0);
  });
  it("splits CSA so nothing is lost", () => {
    const s = splitCsa(319999, 1000);
    expect(s.farmOre + s.platformOre).toBe(319999);
  });
  it("splits pooled orders per farm, carrier gets full bid", () => {
    const s = splitOrder(
      [
        { farmId: "b", quantity: 2.5, unitPriceOre: 4000 },
        { farmId: "a", quantity: 3, unitPriceOre: 3333 },
        { farmId: "b", quantity: 1, unitPriceOre: 1000 },
      ],
      25000,
      1000,
    );
    expect(s.farms.map((f) => f.farmId)).toEqual(["a", "b"]);
    expect(s.farms[1].grossOre).toBe(11000);
    expect(s.carrierOre).toBe(25000);
    const paid = s.farms.reduce((x, f) => x + f.payoutOre, 0) + s.carrierOre + s.platformOre;
    expect(paid).toBe(s.totalOre);
  });
  it("parses Danish kroner", () => {
    expect(parseDkkToOre("1.234,50")).toBe(123450);
    expect(parseDkkToOre("3200")).toBe(320000);
    expect(parseDkkToOre("12.5")).toBe(1250);
    expect(parseDkkToOre("abc")).toBeNull();
  });
});
