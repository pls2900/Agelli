"use client";
import { useMemo, useState } from "react";
import { FAMILIES, checkRotation, familyByKey, guessFamily, suggestFamilies, type PlantingLite } from "@/lib/rotation";

// New planting with live rotation check against this field's history.
export default function PlantingForm({
  action,
  fieldId,
  history,
  defaultYear,
}: {
  action: (f: FormData) => void;
  fieldId: string;
  history: PlantingLite[];
  defaultYear: number;
}) {
  const [crop, setCrop] = useState("");
  const [family, setFamily] = useState("");
  const [touchedFamily, setTouchedFamily] = useState(false);
  const [year, setYear] = useState(defaultYear);

  const fam = family || (touchedFamily ? "" : guessFamily(crop) ?? "");
  const check = fam ? checkRotation(history, year, fam) : null;
  const suggestions = useMemo(() => suggestFamilies(history, year).slice(0, 5), [history, year]);

  return (
    <form action={action}>
      <input type="hidden" name="field_id" value={fieldId} />
      <div className="row">
        <div>
          <label htmlFor="crop">Afgrøde</label>
          <input id="crop" name="crop" required value={crop} onChange={(e) => setCrop(e.target.value)} placeholder="fx Gulerødder" list="crop-list" />
        </div>
        <div>
          <label htmlFor="family">Plantefamilie</label>
          <select
            id="family"
            name="family"
            required
            value={fam}
            onChange={(e) => {
              setFamily(e.target.value);
              setTouchedFamily(true);
            }}
          >
            <option value="">Vælg…</option>
            {FAMILIES.map((f) => (
              <option key={f.key} value={f.key}>
                {f.name}{f.latin ? ` (${f.latin})` : ""}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="season_year">Sæson</label>
          <input id="season_year" name="season_year" type="number" min={2000} max={2100} value={year} onChange={(e) => setYear(Number(e.target.value))} />
        </div>
      </div>
      <div className="row">
        <div><label htmlFor="sow_date">Såning/udplantning</label><input id="sow_date" name="sow_date" type="date" /></div>
        <div><label htmlFor="harvest_start">Høst fra</label><input id="harvest_start" name="harvest_start" type="date" /></div>
        <div><label htmlFor="harvest_end">Høst til</label><input id="harvest_end" name="harvest_end" type="date" /></div>
      </div>
      <label htmlFor="pnotes">Note</label>
      <input id="pnotes" name="notes" placeholder="Sort, rækkeafstand, bed …" />

      {check && <div className={check.ok ? "ok" : "notice"}>{check.ok ? "✓ " : "⚠ "}{check.message}</div>}
      <p className="muted" style={{ fontSize: 14 }}>
        Passer i sædskiftet i {year}: {suggestions.map((k) => familyByKey(k).name).join(", ") || "–"}
      </p>
      <button>{check && !check.ok ? "Tilføj alligevel" : "Tilføj til plan"}</button>
      <datalist id="crop-list">
        {["Kartofler", "Gulerødder", "Rødbeder", "Løg", "Porrer", "Hvidkål", "Grønkål", "Squash", "Salat", "Bønner", "Ærter", "Spinat", "Kløvergræs", "Tomater"].map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </form>
  );
}
