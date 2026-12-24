import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";
import { FAMILIES, checkRotation, familyByKey, targetHistory } from "@/lib/rotation";
import { KIND_DA, byCode, fieldColor, fieldLabel, formatArea, type BlockRow, type FieldRow, type PlantingRow } from "@/lib/fields";
import FieldTable from "@/components/FieldTable";
import { FieldsOverviewMap } from "@/components/FieldMapClient";

export const dynamic = "force-dynamic";

export default async function Fields({ searchParams }: { searchParams: Promise<{ aar?: string; fejl?: string }> }) {
  const me = await currentUser();
  if (!me?.profile) redirect("/login");
  if (me.profile.role !== "farm") redirect("/app");
  const { data: farm } = await me.sb.from("farms").select("id,name").eq("owner_id", me.user.id).maybeSingle();
  if (!farm) redirect("/app");

  const thisYear = new Date().getFullYear();
  const sp = await searchParams;
  const year = Number(sp.aar) || thisYear;
  const [{ data: f }, { data: b }, { data: p }] = await Promise.all([
    me.sb.from("fields").select("*").eq("farm_id", farm.id),
    me.sb.from("blocks").select("*").eq("farm_id", farm.id),
    me.sb.from("plantings").select("*").eq("farm_id", farm.id).order("season_year"),
  ]);
  const fields = ((f ?? []) as FieldRow[]).sort(byCode);
  const blocks = ((b ?? []) as BlockRow[]).sort(byCode);
  const plantings = (p ?? []) as PlantingRow[];

  const minYear = Math.min(year - 4, ...plantings.map((x) => x.season_year));
  const years = Array.from({ length: Math.max(year + 1, ...plantings.map((x) => x.season_year)) - minYear + 1 }, (_, i) => minYear + i).slice(-7);
  // Rotation rows: each field, then its blocks. Each cell is checked against that target's history.
  const lite = plantings.map((x) => ({ fieldId: x.field_id, blockId: x.block_id, seasonYear: x.season_year, family: x.family, crop: x.crop, id: x.id }));
  const rows = fields.flatMap((fl) => [
    { key: fl.id, label: fl.code, href: `/app/marker/${fl.id}`, fieldId: fl.id, blockId: null as string | null, kind: fl.kind, sub: false },
    ...blocks.filter((bl) => bl.field_id === fl.id).map((bl) => ({ key: bl.id, label: `${fl.code} · ${bl.code}`, href: `/app/marker/${fl.id}`, fieldId: fl.id, blockId: bl.id as string | null, kind: bl.kind, sub: true })),
  ]);
  const cell = (r: (typeof rows)[number], y: number) =>
    lite
      .filter((x) => x.fieldId === r.fieldId && x.blockId === r.blockId && x.seasonYear === y)
      .map((x) => ({ ...x, warn: !checkRotation(targetHistory(lite, r.fieldId, r.blockId).filter((h) => h.id !== x.id), y, x.family).ok }));
  const warnings = rows.reduce((n, r) => n + years.reduce((m, y) => m + cell(r, y).filter((c) => c.warn).length, 0), 0);
  const totalArea = fields.reduce((s, x) => s + (x.area_m2 ?? 0), 0);

  return (
    <>
      <nav className="sub"><Link href="/app">← {farm.name}</Link></nav>
      <h1>Marker</h1>
      <p className="muted">
        {fields.length} marker{totalArea ? ` · ${formatArea(totalArea)} i alt` : ""} · farver viser plantefamilie i {year}
      </p>

      <div className="card">
        <div className="row" style={{ alignItems: "center" }}>
          <form style={{ flex: "0 0 auto" }}>
            <label htmlFor="aar">Vis sæson</label>
            <select id="aar" name="aar" defaultValue={year} style={{ width: 140 }}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <button className="secondary" style={{ marginLeft: 8 }}>Vis</button>
          </form>
          <div style={{ textAlign: "right" }}><Link className="btn" href="/app/marker/ny">+ Ny mark</Link></div>
        </div>
        <div style={{ marginTop: 12 }}>
          <FieldsOverviewMap
            fields={fields.map((x) => ({
              id: x.id, code: x.code, name: x.name, geometry: x.geometry,
              color: fieldColor(plantings, x.id, year), label: fieldLabel(plantings, x.id, year), href: `/app/marker/${x.id}`,
            }))}
          />
        </div>
        {fields.some((x) => !x.geometry) && <p className="muted">Marker uden tegning vises ikke på kortet. Åbn marken for at tegne den.</p>}
      </div>

      <div className="card">
        <h2>Marker og blokke</h2>
        <p className="muted">
          Ret direkte i tabellen og tryk <b>Gem</b> på rækken. Lad ID stå tomt for automatisk (M1, M2 … / B1, B2 …). Marker kan deles i blokke,
          og både marker og blokke kan være <b>Normal</b> eller <b>Tunnel</b>. Vil du tegne en mark på kortet, så brug <Link href="/app/marker/ny">Ny mark på kort</Link> eller åbn marken.
        </p>
        {sp.fejl && <div className="notice">{sp.fejl}</div>}
        <FieldTable fields={fields} blocks={blocks} />
      </div>

      {fields.length > 0 && (
        <div className="card">
          <h2>Sædskifte</h2>
          {warnings > 0 ? (
            <div className="notice">⚠ {warnings} {warnings === 1 ? "afgrøde bryder" : "afgrøder bryder"} sædskiftet (markeret med orange kant).</div>
          ) : (
            <div className="ok">✓ Ingen brud på sædskiftet i perioden.</div>
          )}
          <div style={{ overflowX: "auto" }}>
            <table className="rot">
              <thead>
                <tr><th></th>{years.map((y) => <th key={y} style={y === thisYear ? { color: "var(--green)" } : undefined}>{y}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key}>
                    <th style={{ textAlign: "left", fontWeight: r.sub ? 400 : 700, paddingLeft: r.sub ? 18 : 6, whiteSpace: "nowrap" }}>
                      <Link href={r.href}>{r.label}</Link>
                      {r.kind === "tunnel" && <span className="pill kind-tunnel" style={{ marginLeft: 6, fontSize: 11 }}>{KIND_DA.tunnel}</span>}
                    </th>
                    {years.map((y) => (
                      <td key={y} className="cell">
                        {cell(r, y).map((c, i) => (
                          <span key={i} className={`chip${c.warn ? " warn" : ""}`} style={{ background: familyByKey(c.family).color }} title={familyByKey(c.family).name}>
                            {c.crop}
                          </span>
                        ))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="legend">
            {FAMILIES.filter((fa) => fa.key !== "other").map((fa) => (
              <span key={fa.key}><i style={{ background: fa.color }} />{fa.name}{fa.minGapYears ? ` · ${fa.minGapYears} år` : ""}</span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
