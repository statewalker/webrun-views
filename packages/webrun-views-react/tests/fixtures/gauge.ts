// Test fixture: an object rendered with an app's own component (`Gauge`, bound to the `level`
// field) and a component type no renderer knows (`Mystery`).

import { bind, defineViewType, ui, ViewHub, ViewObject } from "@statewalker/webrun-views";

export class Gauge extends ViewObject {
  override type = "Gauge";
  constructor(id: string) {
    super(id);
    this.addField("level", { title: "Level", type: "number", minimum: 0, maximum: 10 }, 3);
  }
}

export const GaugeType = defineViewType<Gauge>({
  type: "Gauge",
  create: (id) => new Gauge(id),
  a2ui: {
    fields: { "/level": "level" },
    components: () => [
      ui.card("root", "body"),
      ui.column("body", ["title", "gauge", "mystery"]),
      ui.text("title", "## Gauge"),
      { id: "gauge", component: "Gauge", value: bind("/level") },
      { id: "mystery", component: "Mystery" },
    ],
  },
});

export function gaugeHub(): ViewHub {
  const hub = new ViewHub({ Gauge: GaugeType });
  hub.publish(new Gauge("gauge"));
  return hub;
}
