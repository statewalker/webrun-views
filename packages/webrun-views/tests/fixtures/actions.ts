// Test fixture (ported from the views-a2ui prototype's app): what the app's actions do. A submit
// (checked by the hub against every field's full schema first) replaces the form by a result;
// "Reset view" puts the map back; "New" replaces the result by a fresh form.

import type { ViewHub } from "../../src/index.js";
import { Form } from "./form.js";
import { DEFAULT_VIEW } from "./map-view.js";
import { Result } from "./result.js";

const asNumber = (v: unknown) => (typeof v === "number" ? v : Number(v));

/** Binds the app's action handlers; returns the unbinder. */
export function handleActions(hub: ViewHub, mapId = "map"): () => void {
  const offs = [
    hub.handle("Form", "submit", ({ object, by }) => {
      const form = object as Form;
      const result = new Result(`result-${hub.seq + 1}`);
      result.data = {
        name: String(form.value("name")).trim(),
        description: String(form.value("description") ?? ""),
        lat: asNumber(form.value("lat")),
        lng: asNumber(form.value("lng")),
        submittedBy: by,
      };
      hub.remove(form.id);
      hub.publish(result);
      return undefined;
    }),
    hub.handle("Form", "reset", ({ by }) => {
      hub.write({ id: mapId, field: "view", value: DEFAULT_VIEW, by });
      return undefined;
    }),
    hub.handle("Result", "new", ({ object }) => {
      hub.remove(object.id);
      hub.publish(new Form(`form-${hub.seq + 1}`));
      return undefined;
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
