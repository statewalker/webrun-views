import { describe, expect, it } from "vitest";
import {
  type A2uiComponent,
  type ClientStub,
  clientText,
  PROFILE_KEY,
  resolveSurface,
  surfaceText,
  type TextClient,
  ui,
  walkTree,
} from "../src/index.js";
import { press } from "./fixtures/agent.js";
import { FORM_ID, MAP_ID, startedHub } from "./fixtures/app.js";
import { mapText } from "./fixtures/map-view.js";
import { syncPickedPoint } from "./fixtures/sync.js";
import { checkFrames, setup } from "./support.js";

const components = { Map: mapText };
const text = (client: ClientStub) => clientText(client, { components });

/** Presses the button of an event, found on the client's surface alone. */
function pressEvent(client: ClientStub, surfaceId: string, event: string) {
  const surface = client.surface(surfaceId);
  const button = [...walkTree(surface && resolveSurface(surface))].find(
    (n) => n.component === "Button" && n.action?.name === event,
  );
  if (!button) throw new Error(`no button for ${event} on ${surfaceId}`);
  return press(client, surfaceId, button);
}

describe("text rendering", () => {
  it("CLI text renderer prints each step", async () => {
    const hub = startedHub();
    syncPickedPoint(hub, MAP_ID);
    const { net, connect, frames } = setup(hub);
    const cli = connect("cli-1").client;
    const other = connect("b").client;
    await net.flush();
    expect(text(cli)).toMatchInlineSnapshot(`
      "┌─ map
      │ ▌ Map
      │ (map) view 47.5, 8 z4
      │       picked none · markers Paris, Berlin, Rome
      └─
      ┌─ form
      │ ▌ Describe a place
      │ Name*: []
      │ Description: []
      │ Latitude* (-90..90): []   Longitude* (-180..180): []
      │ [▶ Submit]   [ Reset view ]
      └─"
    `);

    const f = FORM_ID;
    void other.write(f, "/name", "Louvre");
    void other.write(MAP_ID, "/picked", { lat: 48.8606, lng: 2.3376 });
    await net.flush();
    expect(text(cli)).toMatchInlineSnapshot(`
      "┌─ map
      │ ▌ Map
      │ (map) view 47.5, 8 z4
      │       picked 48.8606, 2.3376 · markers Paris, Berlin, Rome
      └─
      ┌─ form
      │ ▌ Describe a place
      │ Name*: [Louvre]
      │ Description: []
      │ Latitude* (-90..90): [48.8606]   Longitude* (-180..180): [2.3376]
      │ [▶ Submit]   [ Reset view ]
      └─"
    `);

    // a pending invalid value: shown at once, marked pending, with its check's message
    void cli.write(f, "/lat", 120);
    expect(text(cli)).toMatchInlineSnapshot(`
      "┌─ map
      │ ▌ Map
      │ (map) view 47.5, 8 z4
      │       picked 48.8606, 2.3376 · markers Paris, Berlin, Rome
      └─
      ┌─ form
      │ ▌ Describe a place
      │ Name*: [Louvre]
      │ Description: []
      │ Latitude* (-90..90): [120] ~  ⚠ Latitude must be a number from -90 to 90   Longitude* (-180..180): [2.3376]
      │ [▶ Submit]   [ Reset view ]
      └─"
    `);
    await net.flush();

    // the refusal reaches the one who pressed: its text shows it, the CLI client's does not
    const refused = pressEvent(other, f, "submit");
    await net.flush();
    expect(await refused).toMatchObject({ accepted: false, refusal: "invalid" });
    expect(text(other)).toMatchInlineSnapshot(`
      "┌─ map
      │ ▌ Map
      │ (map) view 47.5, 8 z4
      │       picked 48.8606, 2.3376 · markers Paris, Berlin, Rome
      └─
      ┌─ form
      │ ▌ Describe a place
      │ Name*: [Louvre]
      │ Description: []
      │ Latitude* (-90..90): [120]  ⚠ Latitude must be a number from -90 to 90   Longitude* (-180..180): [2.3376]
      │ [▶ Submit]   [ Reset view ]
      │ ! invalid: lat must be from -90 to 90
      └─"
    `);
    expect(text(cli)).not.toContain("invalid:");

    void cli.write(f, "/lat", 48.8606);
    await net.flush();
    const submitted = pressEvent(other, f, "submit");
    await net.flush();
    expect(await submitted).toMatchObject({ accepted: true });
    expect(text(cli)).toMatchInlineSnapshot(`
      "┌─ map
      │ ▌ Map
      │ (map) view 47.5, 8 z4
      │       picked 48.8606, 2.3376 · markers Paris, Berlin, Rome
      └─
      ┌─ result-9
      │ ▌ Submitted
      │ Louvre
      │ at 48.8606, 2.3376
      │ submitted by b
      │ [▶ New]
      └─"
    `);
    checkFrames(frames);
  });

  it("prints an unknown component as a generic line, and an app's component through the hook", () => {
    const client = fixed({
      components: [
        ui.column("root", ["title", "chart", "status"]),
        ui.text("title", "## Sales"),
        { id: "chart", component: "Chart", children: ["caption"], series: { "@path": "/s" } },
        ui.text("caption", "by month"),
        ui.text("status", "Saved", {
          metadata: { extensions: { [PROFILE_KEY]: { tone: "info" } } },
        }),
      ],
      dataModel: { s: [1, 2, 3] },
    });
    expect(surfaceText(client, "s")).toMatchInlineSnapshot(`
      "┌─ s
      │ ▌ Sales
      │ <Chart chart>
      │ by month
      │ [info] Saved
      └─"
    `);
    const chart = (n: { props: Record<string, unknown> }) => [
      `(chart) ${JSON.stringify(n.props.series)}`,
    ];
    expect(surfaceText(client, "s", { components: { Chart: chart } })).toMatchInlineSnapshot(`
      "┌─ s
      │ ▌ Sales
      │ (chart) [1,2,3]
      │ [info] Saved
      └─"
    `);
  });

  it("marks read-only fields, open ranges, and prints nothing for an unknown surface", () => {
    const client = fixed({
      components: [
        ui.column("root", ["age", "note"]),
        ui.textField("age", "/age", "Age", { type: "number", minimum: 0 }),
        {
          ...ui.textField("note", "/note", "Note", { type: "string" }),
          metadata: { extensions: { [PROFILE_KEY]: { readOnly: true } } },
        },
      ],
      dataModel: { age: 3, note: "fixed" },
    });
    expect(surfaceText(client, "s")).toMatchInlineSnapshot(`
      "┌─ s
      │ Age (0..): [3]
      │ Note: [fixed] (read-only)
      └─"
    `);
    expect(surfaceText(client, "missing")).toBe("");
  });
});

/** A client showing one surface `s`, nothing pending. */
function fixed(surface: { components: A2uiComponent[]; dataModel: Record<string, unknown> }) {
  const client: TextClient = {
    surfaceIds: () => ["s"],
    surface: (id) => (id === "s" ? surface : undefined),
    hasPending: () => false,
  };
  return client;
}
