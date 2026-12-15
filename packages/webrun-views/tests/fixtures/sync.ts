// Test fixture (ported from the views-a2ui prototype's app): the form's lat/lng and the map's
// picked point kept in sync. A derived write names the write it follows as its `cause`, so it never
// makes that writer's next write or submit stale; the derived writes' own events are not synced
// back (each is recognized by the seq its write was given).

import type { FieldWrite, ViewHub } from "../../src/index.js";
import type { LatLng } from "./map-view.js";

const asNumber = (v: unknown): number | undefined => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return undefined;
};

const round = (v: number) => Math.round(v * 10000) / 10000;

/** Keeps the current form's lat/lng and the map's picked point in sync; returns the unbinder. */
export function syncPickedPoint(hub: ViewHub, mapId = "map"): () => void {
  const derived = new Set<number>();
  const write = (w: FieldWrite) => {
    const outcome = hub.write(w);
    if (outcome.accepted) derived.add(outcome.seq);
  };
  return hub.subscribe((e) => {
    if (e.kind !== "field" || derived.delete(e.seq)) return;
    const cause = { by: e.by, ...(e.session !== undefined ? { session: e.session } : {}) };
    const form = hub.list().find((o) => o.type === "Form");
    if (!form) return;
    if (e.id === mapId && e.field === "picked") {
      const p = e.value as LatLng | null;
      const lat = p ? round(p.lat) : "";
      const lng = p ? round(p.lng) : "";
      if (form.value("lat") !== lat)
        write({ id: form.id, field: "lat", value: lat, by: "app", cause });
      if (form.value("lng") !== lng)
        write({ id: form.id, field: "lng", value: lng, by: "app", cause });
    } else if (e.id === form.id && (e.field === "lat" || e.field === "lng")) {
      const lat = asNumber(form.value("lat"));
      const lng = asNumber(form.value("lng"));
      if (lat === undefined || lng === undefined) return;
      if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
      const picked = hub.get(mapId)?.value("picked") as LatLng | null | undefined;
      if (picked && picked.lat === lat && picked.lng === lng) return;
      write({ id: mapId, field: "picked", value: { lat, lng }, by: "app", cause });
    }
  });
}
