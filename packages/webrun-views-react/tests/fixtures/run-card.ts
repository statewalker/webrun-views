// Test fixture: an object whose surface data holds a record (`/run`) that a component binds whole,
// as the explorer's run panel binds its run; its `status` field changes inside that record.

import { bind, defineViewType, ViewHub, ViewObject } from "@statewalker/webrun-views";

export class RunCard extends ViewObject {
  override type = "RunCard";
  constructor(id: string) {
    super(id);
    this.addField("status", { title: "Status", type: "string" }, "running");
  }
}

export const RunCardType = defineViewType<RunCard>({
  type: "RunCard",
  create: (id) => new RunCard(id),
  a2ui: {
    fields: { "/run/status": "status" },
    data: (card) => ({ run: { id: card.id, status: card.value("status") } }),
    components: () => [{ id: "root", component: "RunCard", run: bind("/run") }],
  },
});

export function runCardHub(): ViewHub {
  const hub = new ViewHub({ RunCard: RunCardType });
  hub.publish(new RunCard("card"));
  return hub;
}
