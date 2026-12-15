// A component bound to a record re-renders when a value inside that record changes
// (statewalker/statewalker-fsm#219, carried here by statewalker/statewalker-root#800): the FSM
// explorer's run status kept reading "running" after a cancel, and its run panel sometimes never
// appeared after a start.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  bindable,
  type ComponentProps,
  createRegistry,
  SurfaceMirror,
  ViewsSurfaces,
} from "../src/index.js";
import { runCardHub } from "./fixtures/run-card.js";
import { setup } from "./support.js";

afterEach(cleanup);

function RunCardView({ props }: ComponentProps) {
  const run = (props.run ?? {}) as { status?: string };
  return <output aria-label="run status">{run.status}</output>;
}

const runCardSchema = {
  type: "object",
  properties: { component: { const: "RunCard" }, run: bindable({ type: "object" }) },
  required: ["component", "run"],
};

describe("a component bound to a record", () => {
  it("shows each change of a value inside the record, the first one too", async () => {
    const { hub, connect, settle } = setup(runCardHub());
    const { client } = connect("a");
    const registry = createRegistry().registerComponent("RunCard", RunCardView, runCardSchema);
    const mirror = new SurfaceMirror(client, registry);
    render(<ViewsSurfaces mirror={mirror} />);
    await settle();
    expect(screen.getByLabelText("run status").textContent).toBe("running");

    for (const status of ["cancelled", "completed"]) {
      hub.write({ id: "card", field: "status", value: status, by: "app" });
      await settle();
      expect(screen.getByLabelText("run status").textContent).toBe(status);
    }
    expect(mirror.errors).toEqual([]);
  });
});
