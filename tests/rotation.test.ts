import { describe, expect, it } from "vitest";
import { checkRotation, guessFamily, rotationGrid, suggestFamilies } from "@/lib/rotation";

const hist = [
  { seasonYear: 2024, family: "solanaceae", crop: "Kartofler" },
  { seasonYear: 2025, family: "fabaceae", crop: "Ærter" },
  { seasonYear: 2026, family: "brassicaceae", crop: "Hvidkål" },
];

describe("rotation", () => {
  it("guesses families from Danish crop names", () => {
    expect(guessFamily("Gulerødder")).toBe("apiaceae");
    expect(guessFamily("tidlige kartofler")).toBe("solanaceae");
    expect(guessFamily("Kløvergræs")).toBe("greenmanure");
    expect(guessFamily("noget helt andet")).toBeNull();
  });
  it("warns when a family returns too early", () => {
    const r = checkRotation(hist, 2027, "solanaceae");
    expect(r.ok).toBe(false);
    expect(r.lastYear).toBe(2024);
    expect(checkRotation(hist, 2028, "solanaceae").ok).toBe(true);
  });
  it("also checks plans entered out of order (future plantings)", () => {
    expect(checkRotation(hist, 2023, "solanaceae").ok).toBe(false);
  });
  it("green manure has no restriction", () => {
    expect(checkRotation(hist, 2027, "greenmanure").ok).toBe(true);
  });
  it("suggests soil builders after a heavy feeder", () => {
    const s = suggestFamilies(hist, 2027);
    expect(s).not.toContain("brassicaceae");
    expect(s).not.toContain("solanaceae");
    expect(s[0]).toBe("greenmanure"); // fabaceae was 2025, so legumes must wait
  });
  it("builds a grid with warnings", () => {
    const g = rotationGrid(
      [{ id: "m1" }],
      [
        { fieldId: "m1", seasonYear: 2025, family: "brassicaceae", crop: "Grønkål" },
        { fieldId: "m1", seasonYear: 2026, family: "brassicaceae", crop: "Hvidkål" },
      ],
      [2025, 2026],
    );
    expect(g.m1[2026][0].warn).toBe(true);
    expect(g.m1[2025][0].warn).toBe(true);
  });
});

import { targetHistory } from "@/lib/rotation";
describe("blocks", () => {
  const ps = [
    { fieldId: "m1", blockId: null, seasonYear: 2025, family: "brassicaceae", crop: "Kål" },
    { fieldId: "m1", blockId: "b1", seasonYear: 2026, family: "solanaceae", crop: "Kartofler" },
    { fieldId: "m1", blockId: "b2", seasonYear: 2026, family: "apiaceae", crop: "Gulerødder" },
    { fieldId: "m2", blockId: null, seasonYear: 2026, family: "solanaceae", crop: "Kartofler" },
  ];
  it("a block sees its own and whole-field plantings, not sibling blocks", () => {
    expect(targetHistory(ps, "m1", "b2").map((p) => p.crop)).toEqual(["Kål", "Gulerødder"]);
  });
  it("the whole field sees all its blocks", () => {
    expect(targetHistory(ps, "m1", null)).toHaveLength(3);
  });
  it("rotation is checked per block", () => {
    expect(checkRotation(targetHistory(ps, "m1", "b1"), 2027, "solanaceae").ok).toBe(false);
    expect(checkRotation(targetHistory(ps, "m1", "b2"), 2027, "solanaceae").ok).toBe(true);
  });
});

import { areaInput, parseArea } from "@/lib/fields";
describe("area input", () => {
  it("parses m² and ha in Danish notation", () => {
    expect(parseArea("4200", "m2")).toBe(4200);
    expect(parseArea("4.200", "m2")).toBe(4200);
    expect(parseArea("1,5", "ha")).toBe(15000);
    expect(parseArea("0,25", "ha")).toBe(2500);
    expect(parseArea("", "m2")).toBeNull();
    expect(() => parseArea("-3", "m2")).toThrow();
  });
  it("shows big areas in ha", () => {
    expect(areaInput(15000)).toEqual({ value: "1,5", unit: "ha" });
    expect(areaInput(420)).toEqual({ value: "420", unit: "m2" });
  });
});
