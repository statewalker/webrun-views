// The README's example, compiled by the typecheck and run here (tests/readme.test.ts checks that
// the README shows the region verbatim).

// #region readme
import {
  ClientStub,
  defineViewType,
  serve,
  ui,
  ViewHub,
  ViewObject,
} from "@statewalker/webrun-views";
import {
  bindable,
  type ComponentProps,
  createRegistry,
  ViewsSurfaces,
} from "@statewalker/webrun-views-react";
import { act, screen, waitFor } from "@testing-library/react";
import { createRoot } from "react-dom/client";
import { afterAll, expect, it } from "vitest";

// An app's own component, rendered for the A2UI type "Gauge": `props` holds its bound value,
// `write` sends a new one through the client stub.
function Gauge({ props, write, readOnly }: ComponentProps) {
  const level = Number(props.value ?? 0);
  return (
    <button type="button" disabled={readOnly} onClick={() => write("value", level + 1)}>
      Level {level}
    </button>
  );
}

// Registered with its JSON schema, so that web_core resolves its binding.
const registry = createRegistry().registerComponent("Gauge", Gauge, {
  type: "object",
  properties: { component: { const: "Gauge" }, value: bindable({ type: "number" }) },
  required: ["component", "value"],
});

// The app's side: a view object whose surface shows a Gauge bound to its field.
class Meter extends ViewObject {
  override type = "Meter";
  constructor(id: string) {
    super(id);
    this.addField("level", { type: "number" }, 3);
  }
}
const hub = new ViewHub({
  Meter: defineViewType<Meter>({
    type: "Meter",
    create: (id) => new Meter(id),
    a2ui: {
      fields: { "/level": "level" },
      components: () => [
        ui.card("root", "gauge"),
        ui.component("gauge", "Gauge", { value: { "@path": "/level" } }),
      ],
    },
  }),
});
hub.publish(new Meter("meter"));
const { port1, port2 } = new MessageChannel();
serve(hub, port1);

// The subscriber's side: a client stub, its surfaces drawn with the registry.
const client = new ClientStub("me").connect(port2);
const root = createRoot(document.body.appendChild(document.createElement("div")));
root.render(<ViewsSurfaces client={client} registry={registry} />);
// #endregion

afterAll(() => {
  act(() => root.unmount());
  port1.close();
  port2.close();
});

it("runs the README example", async () => {
  const gauge = await screen.findByRole("button", { name: "Level 3" });
  act(() => gauge.click());
  await waitFor(() => expect(hub.get("meter")?.value("level")).toBe(4));
  await screen.findByRole("button", { name: "Level 4" });
});
