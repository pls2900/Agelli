import type { Geometry } from "geojson";
import { familyByKey } from "./rotation";

export type Kind = "normal" | "tunnel";
export const KIND_DA: Record<Kind, string> = { normal: "Normal", tunnel: "Tunnel" };

export type FieldRow = {
  id: string; code: string; name: string; area_m2: number | null; soil: string; notes: string; geometry: Geometry | null; kind: Kind;
};
export type BlockRow = { id: string; field_id: string; code: string; name: string; area_m2: number | null; kind: Kind; notes: string };
export type PlantingRow = {
  id: string; field_id: string; block_id: string | null; crop: string; family: string; season_year: number; sow_date: string | null;
  harvest_start: string | null; harvest_end: string | null; status: "planned" | "sown" | "harvesting" | "done"; notes: string;
};

export const STATUS_DA: Record<PlantingRow["status"], string> = { planned: "Planlagt", sown: "Sået/plantet", harvesting: "Høstes", done: "Afsluttet" };

/** Color a field by what grows there this season (first planting), grey if empty. */
export function fieldColor(plantings: PlantingRow[], fieldId: string, year: number) {
  const inYear = plantings.filter((x) => x.field_id === fieldId && x.season_year === year);
  const p = inYear.find((x) => !x.block_id) ?? inYear[0];
  return p ? familyByKey(p.family).color : "#9aa39a";
}

export function fieldLabel(plantings: PlantingRow[], fieldId: string, year: number) {
  return plantings.filter((x) => x.field_id === fieldId && x.season_year === year).map((x) => x.crop).join(", ");
}

/** Natural sort so M2 comes before M10. */
export const byCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code, "da", { numeric: true });

export function formatArea(m2: number) {
  return m2 >= 10000 ? `${(m2 / 10000).toLocaleString("da-DK", { maximumFractionDigits: 2 })} ha` : `${m2.toLocaleString("da-DK")} m²`;
}

/** Area shown in an input: whole hectares as ha, otherwise m². */
export function areaInput(m2: number | null): { value: string; unit: "m2" | "ha" } {
  if (!m2) return { value: "", unit: "m2" };
  if (m2 >= 10000) return { value: String(Math.round((m2 / 10000) * 100) / 100).replace(".", ","), unit: "ha" };
  return { value: String(m2), unit: "m2" };
}

/** Parses a typed area ("1,5" ha, "4200" m²) into whole m². null when empty, throws when invalid. */
export function parseArea(raw: string, unit: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const n = Number(t.replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  if (!(n > 0) || !Number.isFinite(n)) throw new Error("Areal skal være et positivt tal");
  return Math.round(unit === "ha" ? n * 10000 : n);
}
