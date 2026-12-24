import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";
import { checkRotation, familyByKey, targetHistory } from "@/lib/rotation";
import { KIND_DA, STATUS_DA, byCode, formatArea, type BlockRow, type FieldRow, type PlantingRow } from "@/lib/fields";
import { BlockRows } from "@/components/FieldTable";
import { FieldGeometryInput } from "@/components/FieldMapClient";
import PlantingForm from "@/components/PlantingForm";
import { addHarvest, createPlanting, deleteField, deletePlanting, setPlantingStatus, updateField } from "../actions";

export const dynamic = "force-dynamic";

export default async function FieldPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ fejl?: string }> }) {
  const me = await currentUser();
  if (!me?.profile || me.profile.role !== "farm") redirect("/app");
  const { id } = await params;
  const { fejl } = await searchParams;

  const { data: field } = await me.sb.from("fields").select("*").eq("id", id).maybeSingle();
  if (!field) notFound();
  const f = field as FieldRow & { farm_id: string };
  const [{ data: all }, { data: bl }, { data: p }, { data: h }] = await Promise.all([
    me.sb.from("fields").select("id,code,name,geometry").eq("farm_id", f.farm_id),
    me.sb.from("blocks").select("*").eq("field_id", id),
    me.sb.from("plantings").select("*").eq("field_id", id).order("season_year", { ascending: false }).order("sow_date"),
    me.sb.from("harvests").select("*, planting:plantings!inner(field_id)").eq("planting.field_id", id).order("harvested_on", { ascending: false }),
  ]);
  const plantings = (p ?? []) as PlantingRow[];
  const harvests = (h ?? []) as { id: string; planting_id: string; harvested_on: string; kg: number; notes: string }[];
  const blocks = ((bl ?? []) as BlockRow[]).sort(byCode);
  const blockCode = (bid: string | null) => (bid ? blocks.find((b) => b.id === bid)?.code ?? "?" : "Hele marken");
  const lite = plantings.map((x) => ({ id: x.id, fieldId: x.field_id, blockId: x.block_id, seasonYear: x.season_year, family: x.family, crop: x.crop }));
  const kgByPlanting = (pid: string) => harvests.filter((x) => x.planting_id === pid).reduce((s, x) => s + Number(x.kg), 0);
  const thisYear = new Date().getFullYear();
  const others = ((all ?? []) as FieldRow[]).sort(byCode);

  return (
    <>
      <nav className="sub"><Link href="/app/marker">← Marker</Link></nav>
      <h1>{f.code}{f.name ? ` · ${f.name}` : ""}</h1>
      <p className="muted">
        {[KIND_DA[f.kind ?? "normal"], f.area_m2 ? formatArea(f.area_m2) : null, f.soil, blocks.length ? `${blocks.length} blokke` : null].filter(Boolean).join(" · ")}
      </p>
      {fejl && <div className="notice">{fejl}</div>}

      <div className="card">
        <h2>Dyrkningsplan</h2>
        {plantings.length === 0 ? <p className="muted">Intet planlagt endnu.</p> : (
          <table>
            <thead><tr><th>Sæson</th>{blocks.length > 0 && <th>Blok</th>}<th>Afgrøde</th><th>Familie</th><th>Sået</th><th>Høst</th><th className="num">Høstet</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {plantings.map((x) => {
                const fam = familyByKey(x.family);
                const rc = checkRotation(targetHistory(lite, f.id, x.block_id).filter((hh) => hh.id !== x.id), x.season_year, x.family);
                return (
                  <tr key={x.id}>
                    <td>{x.season_year}</td>
                    {blocks.length > 0 && <td>{blockCode(x.block_id)}</td>}
                    <td>{x.crop}{!rc.ok && <span title={rc.message}> ⚠</span>}</td>
                    <td><span className="pill" style={{ background: fam.color, color: "#fff" }}>{fam.name}</span></td>
                    <td>{x.sow_date ?? "–"}</td>
                    <td>{x.harvest_start ? `${x.harvest_start}${x.harvest_end ? " – " + x.harvest_end : ""}` : "–"}</td>
                    <td className="num">{kgByPlanting(x.id) ? `${kgByPlanting(x.id).toLocaleString("da-DK")} kg` : "–"}</td>
                    <td>
                      <form action={setPlantingStatus} style={{ display: "flex", gap: 6 }}>
                        <input type="hidden" name="planting_id" value={x.id} />
                        <input type="hidden" name="field_id" value={f.id} />
                        <select name="status" defaultValue={x.status} style={{ padding: "4px 6px" }}>
                          {Object.entries(STATUS_DA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                        <button className="secondary" style={{ marginTop: 0, padding: "4px 10px" }}>Gem</button>
                      </form>
                    </td>
                    <td>
                      <form action={deletePlanting}>
                        <input type="hidden" name="planting_id" value={x.id} />
                        <input type="hidden" name="field_id" value={f.id} />
                        <button className="secondary" style={{ marginTop: 0, padding: "4px 10px" }} title="Slet">✕</button>
                      </form>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <h3>Tilføj afgrøde</h3>
        <PlantingForm
          action={createPlanting}
          fieldId={f.id}
          plantings={lite}
          blocks={blocks.map((b) => ({ id: b.id, code: b.code, name: b.name, kind: b.kind }))}
          defaultYear={thisYear}
        />
      </div>

      {plantings.length > 0 && (
        <div className="card">
          <h2>Registrér høst</h2>
          <form action={addHarvest}>
            <input type="hidden" name="field_id" value={f.id} />
            <div className="row">
              <div>
                <label htmlFor="planting_id">Afgrøde</label>
                <select id="planting_id" name="planting_id" required>
                  {plantings.filter((x) => x.status !== "done").map((x) => <option key={x.id} value={x.id}>{x.crop} ({x.season_year}{x.block_id ? ` · blok ${blockCode(x.block_id)}` : ""})</option>)}
                </select>
              </div>
              <div><label htmlFor="kg">Kg</label><input id="kg" name="kg" inputMode="decimal" required /></div>
              <div><label htmlFor="harvested_on">Dato</label><input id="harvested_on" name="harvested_on" type="date" defaultValue={new Date().toISOString().slice(0, 10)} /></div>
            </div>
            <label htmlFor="hnotes">Note</label>
            <input id="hnotes" name="notes" placeholder="Kvalitet, sortering …" />
            <button>Gem høst</button>
          </form>
          {harvests.length > 0 && (
            <table style={{ marginTop: 16 }}>
              <thead><tr><th>Dato</th><th>Afgrøde</th><th className="num">Kg</th><th>Note</th></tr></thead>
              <tbody>
                {harvests.slice(0, 20).map((x) => (
                  <tr key={x.id}>
                    <td>{x.harvested_on}</td>
                    <td>{plantings.find((pp) => pp.id === x.planting_id)?.crop}</td>
                    <td className="num">{Number(x.kg).toLocaleString("da-DK")}</td>
                    <td>{x.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <div className="card">
        <h2>Blokke</h2>
        <p className="muted">Del marken op i blokke, fx bede eller et tunnelhus. Blokke tegnes ikke på kortet – angiv blot størrelsen. Tomt ID = automatisk (B1, B2 …).</p>
        <div style={{ overflowX: "auto" }}>
          <table className="edit-table">
            <thead><tr><th>ID</th><th>Navn</th><th>Type</th><th>Areal</th><th></th></tr></thead>
            <tbody><BlockRows field={f} blocks={blocks} back={`/app/marker/${f.id}`} /></tbody>
          </table>
        </div>
      </div>

      <form action={updateField} className="card">
        <h2>Markens oplysninger og omrids</h2>
        <input type="hidden" name="id" value={f.id} />
        <div className="row">
          <div><label htmlFor="code">Mark-ID</label><input id="code" name="code" defaultValue={f.code} maxLength={30} /></div>
          <div><label htmlFor="name">Navn</label><input id="name" name="name" defaultValue={f.name} /></div>
          <div><label htmlFor="soil">Jordtype</label><input id="soil" name="soil" defaultValue={f.soil} /></div>
          <div style={{ flex: "0 0 140px" }}>
            <label htmlFor="kind">Type</label>
            <select id="kind" name="kind" defaultValue={f.kind ?? "normal"}><option value="normal">Normal</option><option value="tunnel">Tunnel</option></select>
          </div>
        </div>
        <div className="row">
          <div><label htmlFor="area">Areal (tomt = fra kortet)</label><input id="area" name="area" inputMode="decimal" placeholder={f.area_m2 ? String(f.area_m2) : ""} /></div>
          <div style={{ flex: "0 0 120px" }}>
            <label htmlFor="area_unit">Enhed</label>
            <select id="area_unit" name="area_unit" defaultValue="m2"><option value="m2">m²</option><option value="ha">ha</option></select>
          </div>
        </div>
        <FieldGeometryInput
          editId={f.id}
          initialArea={f.area_m2}
          fields={others.map((x) => ({ id: x.id, code: x.code, name: x.name, geometry: x.geometry, color: x.id === f.id ? "#2f6b3a" : "#9aa39a" }))}
        />
        <label htmlFor="notes">Noter</label>
        <textarea id="notes" name="notes" defaultValue={f.notes} />
        <button>Gem mark</button>
      </form>

      <form action={deleteField}>
        <input type="hidden" name="id" value={f.id} />
        <button className="secondary">Slet mark (og dens plan og høst)</button>
      </form>
    </>
  );
}
