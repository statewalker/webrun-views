import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  bindable,
  type ComponentProps,
  createRegistry,
  SurfaceMirror,
  ViewsSurfaces,
} from "../src/index.js";
import { gaugeHub } from "./fixtures/gauge.js";
import { setup } from "./support.js";

afterEach(cleanup);

/** The app's own component: shows its bound value, and raises it by one through the stub. */
function GaugeView({ props, write, readOnly }: ComponentProps) {
  const level = typeof props.value === "number" ? props.value : 0;
  return (
    <div>
      <meter aria-label="level" min={0} max={10} value={level} />
      <output aria-label="level value">{level}</output>
      <button type="button" disabled={readOnly} onClick={() => void write("value", level + 1)}>
        Raise
      </button>
    </div>
  );
}

const gaugeSchema = {
  type: "object",
  properties: { component: { const: "Gauge" }, value: bindable({ type: "number" }) },
  required: ["component", "value"],
};

describe("the component registry", () => {
  it("renders an app's registered component bound to its surface value", async () => {
    const { hub, connect, settle } = setup(gaugeHub());
    const { client } = connect("a");
    const registry = createRegistry().registerComponent("Gauge", GaugeView, gaugeSchema);
    const mirror = new SurfaceMirror(client, registry);
    render(<ViewsSurfaces mirror={mirror} />);
    await settle();
    expect(screen.getByLabelText("level value").textContent).toBe("3");

    fireEvent.click(screen.getByRole("button", { name: "Raise" }));
    expect(screen.getByLabelText("level value").textContent).toBe("4");
    await settle();
    expect(hub.get("gauge")?.value("level")).toBe(4);

    hub.write({ id: "gauge", field: "level", value: 7, by: "b" });
    await settle();
    expect(screen.getByLabelText("level value").textContent).toBe("7");
    expect(mirror.errors).toEqual([]);
  });

  it("takes an app's components as a catalog object (surfaces shown before it mounts too)", async () => {
    const { connect, settle } = setup(gaugeHub());
    const { client } = connect("a");
    await settle();
    render(
      <ViewsSurfaces
        client={client}
        components={{ Gauge: { render: GaugeView, schema: gaugeSchema } }}
      />,
    );
    await settle();
    expect(screen.getByLabelText("level value").textContent).toBe("3");
  });

  it("renders a visible fallback for a type nobody registered, the rest as usual", async () => {
    const { connect, settle } = setup(gaugeHub());
    const { client } = connect("a");
    const mirror = new SurfaceMirror(client, createRegistry());
    render(<ViewsSurfaces mirror={mirror} />);
    await settle();
    expect(screen.getByText("Gauge")).toBeTruthy();
    expect(screen.getByText("Unsupported component: Gauge")).toBeTruthy();
    expect(screen.getByText("Unsupported component: Mystery")).toBeTruthy();
    expect(mirror.errors).toEqual([]);
  });

  it("gives a registered component the mirror of its surface, so an app can redraw a basic one", async () => {
    const { connect, settle } = setup(gaugeHub());
    const { client } = connect("a");
    const seen: unknown[] = [];
    function Probe({ mirror, surfaceId }: ComponentProps) {
      seen.push(mirror);
      return (
        <output aria-label="probe">{mirror.surfaceIds().includes(surfaceId) ? "in" : "out"}</output>
      );
    }
    const registry = createRegistry().registerComponent("Gauge", Probe, gaugeSchema);
    const mirror = new SurfaceMirror(client, registry);
    render(<ViewsSurfaces mirror={mirror} />);
    await settle();
    expect(screen.getByLabelText("probe").textContent).toBe("in");
    expect(seen.every((m) => m === mirror)).toBe(true);
  });
});
