// Crop families and rotation rules (sædskifte). Pure functions, shared by server and client.

export type FamilyKey =
  | "solanaceae" | "brassicaceae" | "alliaceae" | "fabaceae" | "apiaceae"
  | "cucurbitaceae" | "amaranthaceae" | "asteraceae" | "poaceae" | "greenmanure" | "perennial" | "other";

export type Family = { key: FamilyKey; name: string; latin: string; minGapYears: number; color: string; demand: "high" | "medium" | "low" | "builds" };

// minGapYears: years that should pass before the same family returns to the same field.
export const FAMILIES: Family[] = [
  { key: "solanaceae",    name: "Natskygge",   latin: "Solanaceae",    minGapYears: 4, color: "#c0504d", demand: "high" },
  { key: "brassicaceae",  name: "Korsblomst",  latin: "Brassicaceae",  minGapYears: 4, color: "#4f81bd", demand: "high" },
  { key: "cucurbitaceae", name: "Græskar",     latin: "Cucurbitaceae", minGapYears: 3, color: "#f79646", demand: "high" },
  { key: "alliaceae",     name: "Løg",         latin: "Alliaceae",     minGapYears: 4, color: "#8064a2", demand: "medium" },
  { key: "apiaceae",      name: "Skærm",       latin: "Apiaceae",      minGapYears: 3, color: "#e2a400", demand: "medium" },
  { key: "amaranthaceae", name: "Amarant/bede",latin: "Amaranthaceae", minGapYears: 3, color: "#a5345e", demand: "medium" },
  { key: "asteraceae",    name: "Kurvblomst",  latin: "Asteraceae",    minGapYears: 2, color: "#9bbb59", demand: "low" },
  { key: "poaceae",       name: "Græs/korn",   latin: "Poaceae",       minGapYears: 2, color: "#c9b458", demand: "medium" },
  { key: "fabaceae",      name: "Bælgplanter", latin: "Fabaceae",      minGapYears: 4, color: "#2f6b3a", demand: "builds" },
  { key: "greenmanure",   name: "Grøngødning", latin: "",              minGapYears: 0, color: "#6aa84f", demand: "builds" },
  { key: "perennial",     name: "Flerårig",    latin: "",              minGapYears: 0, color: "#7f7f7f", demand: "low" },
  { key: "other",         name: "Andet",       latin: "",              minGapYears: 0, color: "#b7b7b7", demand: "low" },
];

export const familyByKey = (k: string): Family => FAMILIES.find((f) => f.key === k) ?? FAMILIES[FAMILIES.length - 1];

/** Common Danish crops → family, used to pre-fill the family when the farmer types a crop. */
export const CROPS: Record<string, FamilyKey> = {
  kartoffel: "solanaceae", kartofler: "solanaceae", tomat: "solanaceae", tomater: "solanaceae", peberfrugt: "solanaceae", aubergine: "solanaceae", chili: "solanaceae",
  hvidkål: "brassicaceae", rødkål: "brassicaceae", grønkål: "brassicaceae", spidskål: "brassicaceae", blomkål: "brassicaceae", broccoli: "brassicaceae",
  rosenkål: "brassicaceae", savojkål: "brassicaceae", kålrabi: "brassicaceae", radise: "brassicaceae", radiser: "brassicaceae", majroe: "brassicaceae", kålroe: "brassicaceae", rucola: "brassicaceae", sennep: "brassicaceae",
  squash: "cucurbitaceae", græskar: "cucurbitaceae", agurk: "cucurbitaceae", hokkaido: "cucurbitaceae", melon: "cucurbitaceae",
  løg: "alliaceae", rødløg: "alliaceae", porre: "alliaceae", porrer: "alliaceae", hvidløg: "alliaceae", skalotteløg: "alliaceae", forårsløg: "alliaceae",
  gulerod: "apiaceae", gulerødder: "apiaceae", pastinak: "apiaceae", knoldselleri: "apiaceae", bladselleri: "apiaceae", persille: "apiaceae", fennikel: "apiaceae", dild: "apiaceae",
  rødbede: "amaranthaceae", rødbeder: "amaranthaceae", spinat: "amaranthaceae", mangold: "amaranthaceae", bede: "amaranthaceae",
  salat: "asteraceae", hjertesalat: "asteraceae", icebergsalat: "asteraceae", jordskok: "asteraceae", cikorie: "asteraceae", solsikke: "asteraceae",
  majs: "poaceae", hvede: "poaceae", rug: "poaceae", havre: "poaceae", byg: "poaceae", spelt: "poaceae",
  ærter: "fabaceae", ært: "fabaceae", bønner: "fabaceae", bønne: "fabaceae", hestebønner: "fabaceae", kløver: "fabaceae", lucerne: "fabaceae", vikke: "fabaceae",
  kløvergræs: "greenmanure", honningurt: "greenmanure", grøngødning: "greenmanure", efterafgrøde: "greenmanure",
  jordbær: "perennial", rabarber: "perennial", asparges: "perennial", hindbær: "perennial", solbær: "perennial",
};

export function guessFamily(crop: string): FamilyKey | null {
  const c = crop.trim().toLowerCase();
  if (!c) return null;
  if (CROPS[c]) return CROPS[c];
  const hit = Object.keys(CROPS).find((k) => c.includes(k));
  return hit ? CROPS[hit] : null;
}

export type PlantingLite = { seasonYear: number; family: string; crop: string };

export type RotationCheck = {
  ok: boolean;
  level: "ok" | "warn";
  lastYear: number | null;
  minGapYears: number;
  message: string;
};

/** Is it OK to grow `family` in this field in `year`, given the field's history? */
export function checkRotation(history: PlantingLite[], year: number, family: string): RotationCheck {
  const fam = familyByKey(family);
  const minGap = fam.minGapYears;
  if (minGap === 0) return { ok: true, level: "ok", lastYear: null, minGapYears: 0, message: "Ingen sædskiftebegrænsning." };
  const same = history.filter((p) => p.family === fam.key && p.seasonYear !== year).map((p) => p.seasonYear);
  // Nearest same-family planting before or after (plans can be entered out of order).
  let nearest: number | null = null;
  for (const y of same) if (nearest === null || Math.abs(y - year) < Math.abs(nearest - year)) nearest = y;
  if (nearest === null || Math.abs(year - nearest) >= minGap) {
    return { ok: true, level: "ok", lastYear: nearest, minGapYears: minGap, message: `OK – ${fam.name} bør have ${minGap} års pause.` };
  }
  const gap = Math.abs(year - nearest);
  return {
    ok: false,
    level: "warn",
    lastYear: nearest,
    minGapYears: minGap,
    message: `${fam.name} stod her i ${nearest} (${gap} år ${nearest < year ? "siden" : "efter"}). Anbefalet pause er ${minGap} år – risiko for sygdom og skadedyr i jorden.`,
  };
}

/** Families that respect rotation in this field for `year`, best soil-builders first after heavy feeders. */
export function suggestFamilies(history: PlantingLite[], year: number): FamilyKey[] {
  const prev = history.filter((p) => p.seasonYear === year - 1).map((p) => familyByKey(p.family));
  const afterHeavy = prev.some((f) => f.demand === "high");
  const ok = FAMILIES.filter((f) => !["other", "perennial"].includes(f.key) && checkRotation(history, year, f.key).ok);
  const rank = (f: Family) => (afterHeavy ? { builds: 0, low: 1, medium: 2, high: 3 } : { high: 0, medium: 1, low: 2, builds: 3 })[f.demand];
  return ok.sort((a, b) => rank(a) - rank(b)).map((f) => f.key);
}

/** Rotation grid: for each field and year, which families were/are planned. */
export function rotationGrid(
  fields: { id: string }[],
  plantings: { fieldId: string; seasonYear: number; family: string; crop: string }[],
  years: number[],
) {
  const grid: Record<string, Record<number, { crop: string; family: string; warn: boolean }[]>> = {};
  for (const f of fields) {
    grid[f.id] = {};
    const hist = plantings.filter((p) => p.fieldId === f.id);
    for (const y of years) {
      grid[f.id][y] = hist
        .filter((p) => p.seasonYear === y)
        .map((p) => ({ crop: p.crop, family: p.family, warn: !checkRotation(hist.filter((h) => h !== p), y, p.family).ok }));
    }
  }
  return grid;
}

/**
 * Rotation history that applies to a planting target in a field:
 * - whole field (blockId null): every planting in the field (all blocks share the soil's history)
 * - a block: plantings in that block plus whole-field plantings
 */
export function targetHistory<T extends { fieldId: string; blockId: string | null }>(plantings: T[], fieldId: string, blockId: string | null): T[] {
  return plantings.filter((p) => p.fieldId === fieldId && (blockId === null || p.blockId === null || p.blockId === blockId));
}
