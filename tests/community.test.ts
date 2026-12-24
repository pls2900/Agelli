import { describe, expect, it } from "vitest";
import { ago, copenhagenLocalToIso, likeTerm } from "@/lib/community";

describe("community helpers", () => {
  it("converts Danish wall time to UTC, winter and summer", () => {
    expect(copenhagenLocalToIso("2027-01-15T10:00")).toBe("2027-01-15T09:00:00.000Z");
    expect(copenhagenLocalToIso("2027-06-15T10:00")).toBe("2027-06-15T08:00:00.000Z");
    expect(copenhagenLocalToIso("nonsense")).toBeNull();
  });
  it("escapes search wildcards", () => {
    expect(likeTerm("50%_x")).toBe("%50\\%\\_x%");
  });
  it("formats relative time", () => {
    const now = new Date("2027-01-15T12:00:00Z");
    expect(ago("2027-01-15T11:58:00Z", now)).toBe("2 min. siden");
    expect(ago("2027-01-14T12:00:00Z", now)).toBe("1 d. siden");
  });
});
