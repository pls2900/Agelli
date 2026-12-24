"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import turfArea from "@turf/area";
import { currentUser } from "@/lib/supabase/server";
import { FAMILIES } from "@/lib/rotation";
import { parseArea } from "@/lib/fields";

const str = (f: FormData, k: string, max = 500) => String(f.get(k) ?? "").trim().slice(0, max);

async function myFarm() {
  const me = await currentUser();
  if (!me) redirect("/login");
  const { data: farm } = await me.sb.from("farms").select("id").eq("owner_id", me.user.id).maybeSingle();
  if (!farm) redirect("/app");
  return { sb: me.sb, farmId: farm.id as string };
}

function back(path: string, msg?: string): never {
  redirect(msg ? `${path}?fejl=${encodeURIComponent(msg)}` : path);
}

/** Validates posted GeoJSON and returns it with its area. Only (Multi)Polygons in WGS84 range. */
function parseGeometry(raw: string): { geometry: any; area: number } | null {
  if (!raw) return null;
  if (raw.length > 200_000) throw new Error("Marken har for mange punkter");
  const g = JSON.parse(raw);
  if (!g || (g.type !== "Polygon" && g.type !== "MultiPolygon") || !Array.isArray(g.coordinates)) throw new Error("Ugyldig markgeometri");
  const pts: number[][] = g.type === "Polygon" ? g.coordinates.flat() : g.coordinates.flat(2);
  for (const p of pts) {
    if (!Array.isArray(p) || p.length < 2 || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) throw new Error("Ugyldige koordinater");
  }
  const area = Math.round(turfArea(g));
  return { geometry: { type: g.type, coordinates: g.coordinates }, area };
}

function areaFromForm(f: FormData, geomArea: number | null): number | null {
  return parseArea(str(f, "area"), str(f, "area_unit")) ?? geomArea;
}

const kindOf = (f: FormData) => (str(f, "kind") === "tunnel" ? "tunnel" : "normal");
const dupMsg = (e: { code?: string; message: string }, what = "mark") =>
  e.code === "23505" ? `Det ${what}-ID findes allerede` : e.message;

export async function createField(form: FormData) {
  const { sb, farmId } = await myFarm();
  let id: string;
  try {
    const geo = parseGeometry(str(form, "geometry", 200_000));
    const { data, error } = await sb
      .from("fields")
      .insert({
        farm_id: farmId,
        code: str(form, "code", 30) || null, // empty → auto "M<n>"
        name: str(form, "name", 120),
        soil: str(form, "soil", 120),
        notes: str(form, "notes", 2000),
        kind: kindOf(form),
        geometry: geo?.geometry ?? null,
        area_m2: areaFromForm(form, geo?.area ?? null),
      })
      .select("id")
      .single();
    if (error) throw new Error(error.code === "23505" ? "Det mark-ID findes allerede" : error.message);
    id = data.id;
  } catch (e) {
    back("/app/marker/ny", e instanceof Error ? e.message : "Kunne ikke oprette marken");
  }
  revalidatePath("/app/marker");
  redirect(`/app/marker/${id}`);
}

export async function updateField(form: FormData) {
  const { sb, farmId } = await myFarm();
  const id = str(form, "id");
  try {
    const geo = parseGeometry(str(form, "geometry", 200_000));
    const patch: Record<string, unknown> = {
      name: str(form, "name", 120),
      soil: str(form, "soil", 120),
      notes: str(form, "notes", 2000),
      kind: kindOf(form),
      geometry: geo?.geometry ?? null,
    };
    const area = areaFromForm(form, geo?.area ?? null);
    if (area) patch.area_m2 = area; // keep a typed area when the field has no drawing
    const code = str(form, "code", 30);
    if (code) patch.code = code;
    const { error } = await sb.from("fields").update(patch).eq("id", id).eq("farm_id", farmId);
    if (error) throw new Error(error.code === "23505" ? "Det mark-ID findes allerede" : error.message);
  } catch (e) {
    back(`/app/marker/${id}`, e instanceof Error ? e.message : "Kunne ikke gemme");
  }
  revalidatePath(`/app/marker/${id}`);
  revalidatePath("/app/marker");
  back(`/app/marker/${id}`);
}

export async function deleteField(form: FormData) {
  const { sb, farmId } = await myFarm();
  await sb.from("fields").delete().eq("id", str(form, "id")).eq("farm_id", farmId);
  revalidatePath("/app/marker");
  redirect("/app/marker");
}

export async function createPlanting(form: FormData) {
  const { sb, farmId } = await myFarm();
  const fieldId = str(form, "field_id");
  const family = str(form, "family");
  const year = Number(str(form, "season_year"));
  if (!FAMILIES.some((f) => f.key === family)) back(`/app/marker/${fieldId}`, "Vælg en plantefamilie");
  if (!(year >= 2000 && year <= 2100)) back(`/app/marker/${fieldId}`, "Ugyldigt år");
  const { error } = await sb.from("plantings").insert({
    farm_id: farmId,
    field_id: fieldId,
    block_id: str(form, "block_id") || null,
    crop: str(form, "crop", 80),
    family,
    season_year: year,
    sow_date: str(form, "sow_date") || null,
    harvest_start: str(form, "harvest_start") || null,
    harvest_end: str(form, "harvest_end") || null,
    notes: str(form, "notes", 1000),
  });
  if (error) back(`/app/marker/${fieldId}`, error.message);
  revalidatePath(`/app/marker/${fieldId}`);
  revalidatePath("/app/marker");
  back(`/app/marker/${fieldId}`);
}

export async function setPlantingStatus(form: FormData) {
  const { sb, farmId } = await myFarm();
  const status = str(form, "status");
  if (!["planned", "sown", "harvesting", "done"].includes(status)) return;
  await sb.from("plantings").update({ status }).eq("id", str(form, "planting_id")).eq("farm_id", farmId);
  revalidatePath(`/app/marker/${str(form, "field_id")}`);
}

export async function deletePlanting(form: FormData) {
  const { sb, farmId } = await myFarm();
  await sb.from("plantings").delete().eq("id", str(form, "planting_id")).eq("farm_id", farmId);
  revalidatePath(`/app/marker/${str(form, "field_id")}`);
  revalidatePath("/app/marker");
}

export async function addHarvest(form: FormData) {
  const { sb, farmId } = await myFarm();
  const fieldId = str(form, "field_id");
  const kg = Number(str(form, "kg").replace(",", "."));
  if (!(kg > 0)) back(`/app/marker/${fieldId}`, "Angiv kg");
  const { error } = await sb.from("harvests").insert({
    farm_id: farmId,
    planting_id: str(form, "planting_id"),
    harvested_on: str(form, "harvested_on") || new Date().toISOString().slice(0, 10),
    kg,
    notes: str(form, "notes", 500),
  });
  if (error) back(`/app/marker/${fieldId}`, error.message);
  await sb.from("plantings").update({ status: "harvesting" }).eq("id", str(form, "planting_id")).eq("farm_id", farmId).in("status", ["planned", "sown"]);
  revalidatePath(`/app/marker/${fieldId}`);
  back(`/app/marker/${fieldId}`);
}

// ── Table editing (marker uden kort, og blokke) ────────────────────────────

/** Create or update a field from a table row. Does not touch the map outline. */
export async function saveFieldRow(form: FormData) {
  const { sb, farmId } = await myFarm();
  const id = str(form, "id");
  const back = str(form, "back") || "/app/marker";
  try {
    const area = parseArea(str(form, "area"), str(form, "area_unit"));
    // An empty area keeps the current one (e.g. measured from the map outline).
    const row: Record<string, unknown> = { name: str(form, "name", 120), kind: kindOf(form), ...(area ? { area_m2: area } : {}) };
    const code = str(form, "code", 30);
    const { error } = id
      ? await sb.from("fields").update({ ...row, ...(code ? { code } : {}) }).eq("id", id).eq("farm_id", farmId)
      : await sb.from("fields").insert({ ...row, farm_id: farmId, code: code || null });
    if (error) throw new Error(dupMsg(error));
  } catch (e) {
    redirect(`${back}?fejl=${encodeURIComponent(e instanceof Error ? e.message : "Kunne ikke gemme")}`);
  }
  revalidatePath("/app/marker");
  redirect(back);
}

export async function deleteFieldRow(form: FormData) {
  const { sb, farmId } = await myFarm();
  await sb.from("fields").delete().eq("id", str(form, "id")).eq("farm_id", farmId);
  revalidatePath("/app/marker");
  redirect(str(form, "back") || "/app/marker");
}

export async function saveBlockRow(form: FormData) {
  const { sb, farmId } = await myFarm();
  const id = str(form, "id");
  const fieldId = str(form, "field_id");
  const back = str(form, "back") || `/app/marker/${fieldId}`;
  try {
    const row = {
      name: str(form, "name", 120),
      kind: kindOf(form),
      area_m2: parseArea(str(form, "area"), str(form, "area_unit")),
    };
    const code = str(form, "code", 30);
    const { error } = id
      ? await sb.from("blocks").update({ ...row, ...(code ? { code } : {}) }).eq("id", id).eq("farm_id", farmId)
      : await sb.from("blocks").insert({ ...row, farm_id: farmId, field_id: fieldId, code: code || null });
    if (error) throw new Error(dupMsg(error, "blok"));
  } catch (e) {
    redirect(`${back}?fejl=${encodeURIComponent(e instanceof Error ? e.message : "Kunne ikke gemme")}`);
  }
  revalidatePath("/app/marker");
  revalidatePath(`/app/marker/${fieldId}`);
  redirect(back);
}

export async function deleteBlockRow(form: FormData) {
  const { sb, farmId } = await myFarm();
  const fieldId = str(form, "field_id");
  await sb.from("blocks").delete().eq("id", str(form, "id")).eq("farm_id", farmId);
  revalidatePath("/app/marker");
  revalidatePath(`/app/marker/${fieldId}`);
  redirect(str(form, "back") || `/app/marker/${fieldId}`);
}
