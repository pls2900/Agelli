"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import type { Geometry } from "geojson";
import type { MapField } from "./FieldMap";
import { formatArea } from "@/lib/fields";

// Leaflet needs `window`, so the map only renders in the browser.
const FieldMap = dynamic(() => import("./FieldMap"), {
  ssr: false,
  loading: () => <div style={{ height: 420, borderRadius: 12, background: "#e9e5d8" }} />,
});

export function FieldsOverviewMap({ fields, height }: { fields: MapField[]; height?: number }) {
  return <FieldMap fields={fields} height={height} />;
}

/** Map + hidden inputs for use inside a <form>: posts `geometry` (GeoJSON) and `area_m2`. */
export function FieldGeometryInput({
  fields,
  editId,
  initialArea,
}: {
  fields: MapField[];
  editId: string;
  initialArea?: number | null;
}) {
  const current = fields.find((f) => f.id === editId)?.geometry ?? null;
  const [geom, setGeom] = useState<Geometry | null>(current);
  const [area, setArea] = useState<number | null>(initialArea ?? null);
  return (
    <div>
      <p className="muted" style={{ margin: "4px 0 8px" }}>
        Tegn marken med <b>polygon-værktøjet</b> (klik hvert hjørne, og klik på første punkt for at afslutte) – så kan den have
        enhver form og retning. Brug <b>rotér</b>-værktøjet til at dreje en tegning, og <b>redigér</b> for at flytte hjørner. Vælg
        luftfoto/kort øverst til højre.
      </p>
      <FieldMap
        fields={fields}
        editId={editId}
        onGeometry={(g, a) => {
          setGeom(g);
          setArea(a);
        }}
      />
      <input type="hidden" name="geometry" value={geom ? JSON.stringify(geom) : ""} />
      <input type="hidden" name="map_area_m2" value={area ?? ""} />
      <p className="muted">{area ? `Areal fra kortet: ${formatArea(area)}` : "Ingen mark tegnet endnu."}</p>
    </div>
  );
}

