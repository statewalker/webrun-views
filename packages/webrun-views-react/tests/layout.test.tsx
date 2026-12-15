import { defineViewType, ui, ViewHub, ViewObject } from "@statewalker/webrun-views";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createRegistry, SurfaceMirror, ViewsSurfaces } from "../src/index.js";
import { setup } from "./support.js";

afterEach(cleanup);

class Bar extends ViewObject {
  override type = "Bar";
}

const BarType = defineViewType<Bar>({
  type: "Bar",
  create: (id) => new Bar(id),
  a2ui: {
    fields: {},
    components: () => [
      ui.column("root", ["row", "end"], { justify: "spaceBetween" }),
      ui.row("row", ["a", "rule", "b"]),
      ui.text("a", "A"),
      { ...ui.divider("rule"), axis: "vertical" },
      ui.text("b", "B"),
      ui.text("end", "End"),
    ],
  },
});

describe("layout", () => {
  it("a Column applies its justify, and a vertical Divider stretches inside a Row", async () => {
    const env = setup(new ViewHub({ Bar: BarType }));
    env.hub.publish(new Bar("bar"));
    const { client } = env.connect("a");
    const mirror = new SurfaceMirror(client, createRegistry());
    const { container } = render(<ViewsSurfaces mirror={mirror} />);
    await env.settle();
    expect(mirror.errors).toEqual([]);
    const column = container.querySelector("section > div") as HTMLElement;
    expect(column.className).toContain("justify-between");
    const rule = container.querySelector('[data-slot="separator"]') as HTMLElement;
    expect(rule.getAttribute("data-orientation")).toBe("vertical");
    expect(rule.className).toContain("self-stretch");
  });
});
