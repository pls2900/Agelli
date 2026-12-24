// Editable table of fields and their blocks (server component: plain forms, no JS needed).
// Inputs sit in table cells and point at a <form> by id via the `form` attribute.
import Link from "next/link";
import { areaInput, formatArea, KIND_DA, type BlockRow, type FieldRow } from "@/lib/fields";
import { deleteBlockRow, deleteFieldRow, saveBlockRow, saveFieldRow } from "@/app/app/marker/actions";
import ConfirmButton from "./ConfirmButton";

const S = { input: { padding: "6px 8px" }, btn: { marginTop: 0, padding: "6px 10px" } } as const;

function KindSelect({ form, value }: { form: string; value: string }) {
  return (
    <select name="kind" form={form} defaultValue={value} style={{ ...S.input, minWidth: 104 }} aria-label="Type">
      {Object.entries(KIND_DA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}

function AreaInputs({ form, m2, label }: { form: string; m2: number | null; label: string }) {
  const a = areaInput(m2);
  return (
    <span style={{ display: "flex", gap: 4 }}>
      <input name="area" form={form} defaultValue={a.value} inputMode="decimal" style={{ ...S.input, width: 90 }} aria-label={`Areal ${label}`} placeholder="–" />
      <select name="area_unit" form={form} defaultValue={a.unit} style={{ ...S.input, width: 64 }} aria-label="Enhed">
        <option value="m2">m²</option><option value="ha">ha</option>
      </select>
    </span>
  );
}

export function BlockRows({ field, blocks, back }: { field: Pick<FieldRow, "id" | "code" | "area_m2">; blocks: BlockRow[]; back: string }) {
  const sum = blocks.reduce((s, b) => s + (b.area_m2 ?? 0), 0);
  const nb = `nb-${field.id}`;
  return (
    <>
      {blocks.map((b) => {
        const f = `b-${b.id}`;
        return (
          <tr key={b.id} className="blockrow">
            <td style={{ paddingLeft: 24 }}>
              <span className="muted">↳ </span>
              <input name="code" form={f} defaultValue={b.code} maxLength={30} style={{ ...S.input, width: 90 }} aria-label="Blok-ID" />
            </td>
            <td><input name="name" form={f} defaultValue={b.name} style={S.input} aria-label="Navn" /></td>
            <td><KindSelect form={f} value={b.kind} /></td>
            <td><AreaInputs form={f} m2={b.area_m2} label={`blok ${b.code}`} /></td>
            <td style={{ whiteSpace: "nowrap" }}>
              <form id={f} action={saveBlockRow} style={{ display: "none" }}>
                <input type="hidden" name="id" value={b.id} /><input type="hidden" name="field_id" value={field.id} /><input type="hidden" name="back" value={back} />
              </form>
              <form id={`del-${f}`} action={deleteBlockRow} style={{ display: "none" }}>
                <input type="hidden" name="id" value={b.id} /><input type="hidden" name="field_id" value={field.id} /><input type="hidden" name="back" value={back} />
              </form>
              <button form={f} className="secondary" style={S.btn}>Gem</button>{" "}
              <ConfirmButton form={`del-${f}`} style={S.btn} message={`Slet blok ${field.code} · ${b.code} og dens afgrøder og høst?`}>✕</ConfirmButton>
            </td>
          </tr>
        );
      })}
      <tr className="blockrow">
        <td style={{ paddingLeft: 24 }}>
          <span className="muted">↳ </span>
          <input name="code" form={nb} maxLength={30} placeholder="Ny blok (tomt = auto)" style={{ ...S.input, width: 150 }} aria-label={`Ny blok i ${field.code}`} />
        </td>
        <td><input name="name" form={nb} placeholder="Navn" style={S.input} aria-label="Navn" /></td>
        <td><KindSelect form={nb} value="normal" /></td>
        <td><AreaInputs form={nb} m2={null} label="ny blok" /></td>
        <td style={{ whiteSpace: "nowrap" }}>
          <form id={nb} action={saveBlockRow} style={{ display: "none" }}>
            <input type="hidden" name="field_id" value={field.id} /><input type="hidden" name="back" value={back} />
          </form>
          <button form={nb} className="secondary" style={S.btn}>+ Blok</button>
          {blocks.length > 0 && field.area_m2 ? (
            <span className={sum > field.area_m2 ? "pill warn" : "muted"} style={{ marginLeft: 8, fontSize: 13 }}>
              {formatArea(sum)} af {formatArea(field.area_m2)}
            </span>
          ) : null}
        </td>
      </tr>
    </>
  );
}

export default function FieldTable({ fields, blocks, back = "/app/marker" }: { fields: FieldRow[]; blocks: BlockRow[]; back?: string }) {
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="edit-table">
        <thead><tr><th>ID</th><th>Navn</th><th>Type</th><th>Areal</th><th></th></tr></thead>
        <tbody>
          {fields.map((x) => {
            const f = `f-${x.id}`;
            return [
              <tr key={x.id} className="fieldrow">
                <td>
                  <input name="code" form={f} defaultValue={x.code} maxLength={30} style={{ ...S.input, width: 100, fontWeight: 700 }} aria-label="Mark-ID" />
                </td>
                <td><input name="name" form={f} defaultValue={x.name} style={S.input} aria-label="Navn" /></td>
                <td><KindSelect form={f} value={x.kind} /></td>
                <td>
                  <AreaInputs form={f} m2={x.area_m2} label={`mark ${x.code}`} />
                  {x.geometry && <span className="muted" style={{ fontSize: 12 }}>tegnet på kort</span>}
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <form id={f} action={saveFieldRow} style={{ display: "none" }}>
                    <input type="hidden" name="id" value={x.id} /><input type="hidden" name="back" value={back} />
                  </form>
                  <form id={`del-${f}`} action={deleteFieldRow} style={{ display: "none" }}>
                    <input type="hidden" name="id" value={x.id} /><input type="hidden" name="back" value={back} />
                  </form>
                  <button form={f} className="secondary" style={S.btn}>Gem</button>{" "}
                  <Link href={`/app/marker/${x.id}`} className="btn secondary" style={S.btn}>Åbn</Link>{" "}
                  <ConfirmButton form={`del-${f}`} style={S.btn} message={`Slet mark ${x.code} med alle blokke, afgrøder og høst?`}>✕</ConfirmButton>
                </td>
              </tr>,
              <BlockRows key={`${x.id}-blocks`} field={x} blocks={blocks.filter((b) => b.field_id === x.id)} back={back} />,
            ];
          })}
          <tr className="newrow">
            <td><input name="code" form="nf" maxLength={30} placeholder="Tomt = auto (M…)" style={{ ...S.input, width: 140 }} aria-label="Ny mark-ID" /></td>
            <td><input name="name" form="nf" placeholder="Navn på ny mark" style={S.input} aria-label="Navn" /></td>
            <td><KindSelect form="nf" value="normal" /></td>
            <td><AreaInputs form="nf" m2={null} label="ny mark" /></td>
            <td style={{ whiteSpace: "nowrap" }}>
              <form id="nf" action={saveFieldRow} style={{ display: "none" }}><input type="hidden" name="back" value={back} /></form>
              <button form="nf" style={S.btn}>+ Tilføj mark</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
