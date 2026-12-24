"use client";
// Leaflet map of a farm's fields. Draw/edit one polygon when `editable`.
import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.css";
import turfArea from "@turf/area";
import type { Geometry } from "geojson";

export type MapField = { id: string; code: string; name: string; geometry: Geometry | null; color: string; href?: string; label?: string };

const BORNHOLM: L.LatLngTuple = [55.13, 14.92];

export default function FieldMap({
  fields,
  editId,
  onGeometry,
  height = 420,
}: {
  fields: MapField[];
  editId?: string; // id of the field being drawn/edited ("new" for a new one)
  onGeometry?: (g: Geometry | null, areaM2: number | null) => void;
  height?: number;
}) {
  const el = useRef<HTMLDivElement>(null);
  const cb = useRef(onGeometry);
  cb.current = onGeometry;

  useEffect(() => {
    if (!el.current) return;
    let map: L.Map | null = null;
    let cancelled = false;
    (async () => {
      if (editId) {
        // Geoman attaches itself to a global `L`, so expose Leaflet before loading it.
        (window as any).L = L;
        await import("@geoman-io/leaflet-geoman-free");
      }
      if (cancelled || !el.current) return;
      map = init(el.current);
    })();
    return () => {
      cancelled = true;
      map?.remove();
    };
    // Re-create only when the set of fields / edit target changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(fields.map((f) => [f.id, f.color, f.label, !!f.geometry])), editId]);

  function init(container: HTMLDivElement): L.Map {
    const map = L.map(container, { zoomControl: true, maxZoom: 22 }).setView(BORNHOLM, 11);
    const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 22,
      maxNativeZoom: 19,
      attribution: "© OpenStreetMap",
    });
    const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 22,
      maxNativeZoom: 19,
      attribution: "Esri, Maxar, Earthstar Geographics",
    });
    const layers: Record<string, L.Layer> = { "Luftfoto (globalt)": sat, Kort: osm };
    // Danish spring orthophoto (GeoDanmark, 12,5 cm) from Datafordeleren, web-mercator WMTS.
    // Needs a free API key from datafordeler.dk (sent as ?apikey=, visible in the browser).
    const dkKey = process.env.NEXT_PUBLIC_DATAFORDELER_APIKEY;
    let base: L.Layer = sat;
    if (dkKey) {
      const dk = L.tileLayer(
        "https://wmts.datafordeler.dk/GeoDanmarkOrto/orto_foraar_webm/1.0.0/WMTS?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0" +
          "&LAYER=orto_foraar_webm&STYLE=default&FORMAT=image/jpeg&TILEMATRIXSET=DFD_GoogleMapsCompatible" +
          "&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&apikey=" + encodeURIComponent(dkKey),
        { maxZoom: 22, maxNativeZoom: 20, attribution: "Ortofoto forår © GeoDanmark / Datafordeleren" },
      );
      layers["Ortofoto Danmark"] = dk;
      base = dk;
    }
    base.addTo(map);
    L.control.layers(layers, undefined, { position: "topright" }).addTo(map);

    const all = L.featureGroup().addTo(map);
    let editable: L.Layer | null = null;

    for (const f of fields) {
      if (!f.geometry) continue;
      const isEdit = f.id === editId;
      const layer = L.geoJSON(f.geometry as any, {
        style: { color: isEdit ? "#ffffff" : f.color, weight: isEdit ? 3 : 2, fillColor: f.color, fillOpacity: isEdit ? 0.35 : 0.45 },
      });
      layer.eachLayer((l) => {
        (l as L.Path).bindTooltip(`<b>${escapeHtml(f.code)}</b>${f.label ? "<br>" + escapeHtml(f.label) : ""}`, {
          permanent: !editId,
          direction: "center",
          className: "field-label",
        });
        if (f.href && !editId) l.on("click", () => (window.location.href = f.href!));
        if (isEdit) editable = l;
      });
      layer.addTo(all);
    }
    if (all.getLayers().length) map.fitBounds(all.getBounds().pad(0.2), { maxZoom: 19 });

    if (editId && cb.current) {
      (map as any).pm.setLang("da");
      const report = (layer: any) => {
        const g = layer?.toGeoJSON?.().geometry as Geometry | undefined;
        cb.current?.(g ?? null, g ? Math.round(turfArea(g as any)) : null);
      };
      const watch = (layer: any) => {
        layer.on("pm:edit", () => report(layer));
        layer.on("pm:dragend", () => report(layer));
        layer.on("pm:rotateend", () => report(layer));
      };
      if (editable) {
        (editable as any).pm.enable({ allowSelfIntersection: false });
        watch(editable);
      }
      (map as any).pm.addControls({
        position: "topleft",
        drawMarker: false, drawCircleMarker: false, drawPolyline: false, drawCircle: false, drawText: false,
        drawRectangle: true, drawPolygon: true, editMode: true, dragMode: true, cutPolygon: false, rotateMode: true, removalMode: true,
      });
      map.on("pm:create", (e: any) => {
        if (editable) map.removeLayer(editable);
        editable = e.layer;
        watch(e.layer);
        report(e.layer);
      });
      map.on("pm:remove", (e: any) => {
        if (e.layer === editable) {
          editable = null;
          cb.current?.(null, null);
        }
      });
    }
    return map;
  }

  return <div ref={el} style={{ height, borderRadius: 12, overflow: "hidden", border: "1px solid var(--line)" }} />;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
