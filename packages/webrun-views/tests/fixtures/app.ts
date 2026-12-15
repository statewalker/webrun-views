// Test fixture: the app's view types, and the app core publishing its first objects (a map and a
// form), as the views-a2ui prototype's app does.

import { ViewHub, type ViewTypes } from "../../src/index.js";
import { handleActions } from "./actions.js";
import { Form, FormType } from "./form.js";
import { MapView, MapViewType } from "./map-view.js";
import { NoteType } from "./note.js";
import { ResultType } from "./result.js";

export const viewTypes: ViewTypes = {
  MapView: MapViewType,
  Form: FormType,
  Result: ResultType,
  Note: NoteType,
};

export const MAP_ID = "map";
export const FORM_ID = "form";

/** A hub with the app's view types and action handlers, the map and the form published. */
export function startedHub(): ViewHub {
  const hub = new ViewHub(viewTypes);
  handleActions(hub, MAP_ID);
  hub.publish(new MapView(MAP_ID));
  hub.publish(new Form(FORM_ID));
  return hub;
}
