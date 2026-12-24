import type { Geometry } from "geojson";
import { familyByKey } from "./rotation";

export type FieldRow = {
  id: string; code: string; name: string; area_m2: number | null; soil: string; notes: string; geometry: Geometry | null;
};
export type PlantingRow = {
  id: string; field_id: string; crop: string; family: string; season_year: number; sow_date: string | null;
  harvest_start: string | null; harvest_end: string | null; status: "planned" | "sown" | "harvesting" | "done"; notes: string;
};

export const STATUS_DA: Record<PlantingRow["status"], string> = { planned: "Planlagt", sown: "Sået/plantet", harvesting: "Høstes", done: "Afsluttet" };

/** Color a field by what grows there this season (first planting), grey if empty. */
export function fieldColor(plantings: PlantingRow[], fieldId: string, year: number) {
  const p = plantings.find((x) => x.field_id === fieldId && x.season_year === year);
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
