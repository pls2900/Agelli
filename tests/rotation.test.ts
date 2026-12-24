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
