// Test fixture (ported from the views-a2ui prototype): a shared map. Its view (center and zoom)
// is one continuous field, its picked point a versioned one, its markers read-only data.

import { bind, defineViewType, type SurfaceNode, ui, ViewObject } from "../../src/index.js";

export interface LatLng {
  lat: number;
  lng: number;
}

export interface MapViewState {
  center: LatLng;
  zoom: number;
}

const latLngSchema = {
  type: "object",
  required: ["lat", "lng"],
  properties: {
    lat: { type: "number", minimum: -90, maximum: 90 },
    lng: { type: "number", minimum: -180, maximum: 180 },
  },
} as const;

export const DEFAULT_VIEW: MapViewState = { center: { lat: 47.5, lng: 8 }, zoom: 4 };

export const MARKERS = [
  { lat: 48.8566, lng: 2.3522, label: "Paris" },
  { lat: 52.52, lng: 13.405, label: "Berlin" },
  { lat: 41.9028, lng: 12.4964, label: "Rome" },
];

export class MapView extends ViewObject {
  override type = "MapView";

  constructor(id: string) {
    super(id);
    this.title = "Map";
    this.addField(
      "view",
      {
        title: "View",
        type: "object",
        required: ["center", "zoom"],
        properties: { center: latLngSchema, zoom: { type: "number", minimum: 0, maximum: 19 } },
      },
      DEFAULT_VIEW,
      "continuous",
    );
    this.addField(
      "picked",
      { title: "Picked point", ...latLngSchema, nullable: true },
      null,
      "versioned",
    );
    this.data = { markers: MARKERS };
  }
}

/** The custom `Map` component (the test catalog's) bound to /view, /picked and /markers. */
export const MapViewType = defineViewType<MapView>({
  type: "MapView",
  create: (id) => new MapView(id),
  a2ui: {
    fields: { "/view": "view", "/picked": "picked" },
    data: (map) => ({ markers: map.data.markers }),
    components: (map) => [
      ui.card("root", "body"),
      ui.column("body", ["title", "map"]),
      ui.text("title", `## ${map.title}`),
      {
        id: "map",
        component: "Map",
        view: bind("/view"),
        picked: bind("/picked"),
        markers: bind("/markers"),
      },
    ],
  },
});

const num = (v: number) => Number(v.toFixed(4));

/** How the custom `Map` prints in a text rendering (the prototype's CLI lines). */
export const mapText = (node: SurfaceNode): string[] => {
  const view = node.props.view as Partial<MapViewState> | undefined;
  const picked = node.props.picked as LatLng | null | undefined;
  const markers = (node.props.markers as Array<{ label: string }> | undefined) ?? [];
  const at = view?.center ? `${num(view.center.lat)}, ${num(view.center.lng)} z${view.zoom}` : "?";
  const pick = picked ? `${num(picked.lat)}, ${num(picked.lng)}` : "none";
  return [
    `(map) view ${at}`,
    `      picked ${pick} · markers ${markers.map((m) => m.label).join(", ")}`,
  ];
};
