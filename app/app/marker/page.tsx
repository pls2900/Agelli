import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";
import { FAMILIES, familyByKey, rotationGrid } from "@/lib/rotation";
import { byCode, fieldColor, fieldLabel, formatArea, type FieldRow, type PlantingRow } from "@/lib/fields";
import { FieldsOverviewMap } from "@/components/FieldMapClient";

export const dynamic = "force-dynamic";

export default async function Fields({ searchParams }: { searchParams: Promise<{ aar?: string }> }) {
  const me = await currentUser();
  if (!me?.profile) redirect("/login");
  if (me.profile.role !== "farm") redirect("/app");
  const { data: farm } = await me.sb.from("farms").select("id,name").eq("owner_id", me.user.id).maybeSingle();
  if (!farm) redirect("/app");

  const thisYear = new Date().getFullYear();
  const year = Number((await searchParams).aar) || thisYear;
  const [{ data: f }, { data: p }] = await Promise.all([
    me.sb.from("fields").select("*").eq("farm_id", farm.id),
    me.sb.from("plantings").select("*").eq("farm_id", farm.id).order("season_year"),
  ]);
  const fields = ((f ?? []) as FieldRow[]).sort(byCode);
  const plantings = (p ?? []) as PlantingRow[];

  const minYear = Math.min(year - 4, ...plantings.map((x) => x.season_year));
  const years = Array.from({ length: Math.max(year + 1, ...plantings.map((x) => x.season_year)) - minYear + 1 }, (_, i) => minYear + i).slice(-7);
  const grid = rotationGrid(fields, plantings.map((x) => ({ fieldId: x.field_id, seasonYear: x.season_year, family: x.family, crop: x.crop })), years);
  const warnings = Object.values(grid).flatMap((row) => Object.values(row).flat()).filter((c) => c.warn).length;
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
        <h2>Marker</h2>
        {fields.length === 0 ? (
          <p className="muted">Ingen marker endnu. <Link href="/app/marker/ny">Opret den første</Link>.</p>
        ) : (
          <table>
            <thead><tr><th>ID</th><th>Navn</th><th className="num">Areal</th><th>Jord</th><th>{year}</th></tr></thead>
            <tbody>
              {fields.map((x) => (
                <tr key={x.id}>
                  <td><Link href={`/app/marker/${x.id}`}><b>{x.code}</b></Link></td>
                  <td>{x.name}</td>
                  <td className="num">{x.area_m2 ? formatArea(x.area_m2) : "–"}</td>
                  <td>{x.soil}</td>
                  <td>{fieldLabel(plantings, x.id, year) || <span className="muted">–</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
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
                {fields.map((x) => (
                  <tr key={x.id}>
                    <th style={{ textAlign: "left" }}><Link href={`/app/marker/${x.id}`}>{x.code}</Link></th>
                    {years.map((y) => (
                      <td key={y} className="cell">
                        {grid[x.id][y].map((c, i) => (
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
