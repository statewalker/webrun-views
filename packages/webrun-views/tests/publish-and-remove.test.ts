import { describe, expect, it } from "vitest";
import { FORM_ID, MAP_ID, startedHub } from "./fixtures/app.js";
import { DEFAULT_VIEW, MARKERS } from "./fixtures/map-view.js";
import { Note } from "./fixtures/note.js";
import { checkFrames, setup, webCoreRefusals } from "./support.js";

const kinds = (frames: Array<{ dir: string; frame: unknown; clientId: string }>, id: string) =>
  frames
    .filter((f) => f.dir === "in" && f.clientId === id)
    .map((f) => Object.keys(f.frame as object).find((k) => k !== "version"));

describe("publish and remove", () => {
  it("reach every subscriber as createSurface / deleteSurface", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const a = connect("a").client;
    const b = connect("b").client;
    await net.flush();
    for (const c of [a, b]) expect(c.surfaceIds().sort()).toEqual([FORM_ID, MAP_ID]);

    hub.publish(new Note("note", "Hello", "a note"));
    await net.flush();
    for (const c of [a, b]) {
      expect(c.surfaceIds()).toContain("note");
      expect(c.model("note")).toEqual({ text: "a note", meta: { version: 3 } });
    }

    hub.remove("note");
    await net.flush();
    for (const c of [a, b]) expect(c.surfaceIds().sort()).toEqual([FORM_ID, MAP_ID]);
    const opened = ["createSurface", "updateComponents", "updateDataModel"];
    for (const id of ["a", "b"])
      expect(kinds(frames, id)).toEqual([...opened, ...opened, ...opened, "deleteSurface"]);
    checkFrames(frames);
    expect(webCoreRefusals(frames.filter((f) => f.clientId === "a"))).toEqual([]);
  });

  it("the client says hello first", async () => {
    const { net, connect, frames } = setup(startedHub());
    connect("a");
    await net.flush();
    expect(frames[0]).toEqual({
      dir: "out",
      clientId: "a",
      frame: {
        hello: {
          clientId: "a",
          knownSurfaces: [],
          supportedCatalogIds: ["https://statewalker.dev/a2ui/views/v1/catalog.json"],
        },
      },
    });
  });

  it("a late subscriber gets the current set, and nothing removed before it came", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    hub.publish(new Note("gone", "Gone", "removed early"));
    hub.remove("gone");
    hub.publish(new Note("note", "Hello", "a note"));
    const late = connect("late").client;
    await net.flush();
    expect(late.surfaceIds().sort()).toEqual([FORM_ID, MAP_ID, "note"]);
    expect(JSON.stringify(frames)).not.toContain("removed early");
    checkFrames(frames);
  });

  it("one surface per object: components, profile and the data model with /meta/version", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const a = connect("a").client;
    await net.flush();
    const map = a.surface(MAP_ID);
    expect(map?.catalogId).toBe("https://statewalker.dev/a2ui/views/v1/catalog.json");
    expect(map?.components.map((c) => c.id)).toEqual(["root", "body", "title", "map"]);
    expect(map?.profile).toEqual({
      policies: { "/view": "continuous", "/picked": "versioned" },
      versionPath: "/meta/version",
    });
    expect(a.model(MAP_ID)).toEqual({
      markers: MARKERS,
      view: DEFAULT_VIEW,
      picked: null,
      meta: { version: hub.get(MAP_ID)?.version },
    });
    expect(hub.get(MAP_ID)?.version).toBe(1);
    expect(a.model(FORM_ID)).toEqual({
      name: "",
      description: "",
      lat: "",
      lng: "",
      meta: { version: 2 },
    });
    expect(a.surface(FORM_ID)?.profile?.policies).toEqual({
      "/name": "draft",
      "/description": "draft",
      "/lat": "draft",
      "/lng": "draft",
    });
    checkFrames(frames);
  });
});
