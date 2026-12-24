import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";
import { FieldGeometryInput } from "@/components/FieldMapClient";
import type { FieldRow } from "@/lib/fields";
import { createField } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewField({ searchParams }: { searchParams: Promise<{ fejl?: string }> }) {
  const me = await currentUser();
  if (!me?.profile || me.profile.role !== "farm") redirect("/app");
  const { data: farm } = await me.sb.from("farms").select("id").eq("owner_id", me.user.id).maybeSingle();
  if (!farm) redirect("/app");
  const { data: f } = await me.sb.from("fields").select("id,code,name,geometry").eq("farm_id", farm.id);
  const { fejl } = await searchParams;

  return (
    <>
      <nav className="sub"><Link href="/app/marker">← Marker</Link></nav>
      <h1>Ny mark</h1>
      {fejl && <div className="notice">{fejl}</div>}
      <form action={createField} className="card">
        <div className="row">
          <div>
            <label htmlFor="code">Mark-ID</label>
            <input id="code" name="code" maxLength={30} placeholder="Tomt = automatisk (M1, M2 …)" />
          </div>
          <div><label htmlFor="name">Navn</label><input id="name" name="name" placeholder="fx Bakken ved laden" /></div>
          <div><label htmlFor="soil">Jordtype</label><input id="soil" name="soil" placeholder="fx lerblandet sand" /></div>
          <div style={{ flex: "0 0 140px" }}>
            <label htmlFor="kind">Type</label>
            <select id="kind" name="kind" defaultValue="normal"><option value="normal">Normal</option><option value="tunnel">Tunnel</option></select>
          </div>
        </div>
        <div className="row">
          <div><label htmlFor="area">Areal (valgfrit – beregnes fra kortet)</label><input id="area" name="area" inputMode="decimal" /></div>
          <div style={{ flex: "0 0 120px" }}>
            <label htmlFor="area_unit">Enhed</label>
            <select id="area_unit" name="area_unit" defaultValue="m2"><option value="m2">m²</option><option value="ha">ha</option></select>
          </div>
        </div>
        <label>Markens omrids (valgfrit – du kan også bare angive areal og tegne senere)</label>
        <FieldGeometryInput
          editId="new"
          fields={((f ?? []) as Pick<FieldRow, "id" | "code" | "name" | "geometry">[]).map((x) => ({ ...x, color: "#9aa39a" }))}
        />
        <label htmlFor="notes">Noter</label>
        <textarea id="notes" name="notes" />
        <button>Opret mark</button>
      </form>
    </>
  );
}
