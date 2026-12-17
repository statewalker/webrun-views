// Test fixture: a chore list whose Remove (a borderless button, as a list row's action) fails in its
// handler, and whose Clear (a default button) is refused as stale.

import { defineViewType, ui, ViewHub, ViewObject } from "@statewalker/webrun-views";

export class Chores extends ViewObject {
  override type = "Chores";
  constructor(id: string) {
    super(id);
    this.addAction("remove", "Remove", true);
  }
}

export const ChoresType = defineViewType<Chores>({
  type: "Chores",
  create: (id) => new Chores(id),
  a2ui: {
    fields: {},
    components: () => [
      ui.card("root", "body"),
      ui.column("body", ["remove"]),
      ...ui.button("remove", "Remove", "remove", { variant: "borderless" }),
    ],
  },
});

export function choresHub(): ViewHub {
  const hub = new ViewHub({ Chores: ChoresType });
  hub.handle("Chores", "remove", () => {
    throw new Error("the disk is full");
  });
  hub.publish(new Chores("chores"));
  return hub;
}
