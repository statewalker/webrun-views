// Continuous fields of declarative view types (statewalker-root#1325): what subscribers write many
// times a second (a map's centre and zoom), which is no typing: no autosave, no conflict.
import { describe, expect, it } from "vitest";
import {
  connectionViewId,
  type DeclarativeType,
  DeclarativeViews,
} from "../src/declarative/index.js";
import { ClientStub, serve, ui } from "../src/index.js";
import { Network } from "./support.js";

interface Ctx {
  text: string;
  saves: number;
}

const Board: DeclarativeType<Ctx> = {
  type: "board",
  fields: ["name"],
  continuous: ["camera"],
  data: ["seen"],
  async load(view, ctx) {
    view.fields.name = ctx.text;
    view.fields.camera ??= { x: 0, y: 0, zoom: 1 };
    view.data.seen = (view.fields.camera as { zoom: number }).zoom;
  },
  components: () => [ui.text("root", { "@path": "/name" })],
  actions: {
    save: async ({ object, context }) => {
      context.saves++;
      context.text = String(object.fields.name);
    },
    fit: async ({ object }) => {
      object.fields.camera = { x: 5, y: 5, zoom: 2 };
    },
  },
  watches: () => true,
};

function setup(type: DeclarativeType<Ctx> = { ...Board, autosave: "save" }) {
  const ctx: Ctx = { text: "plan", saves: 0 };
  const views = new DeclarativeViews<Ctx>({
    types: (t) => (t === "board" ? type : undefined),
    context: ctx,
    autosaveMs: 1,
  });
  const net = new Network();
  const connect = (id: string) => {
    const link = net.link();
    serve(views.hub, link.server);
    const client = new ClientStub(id);
    client.connect(link.client);
    return client;
  };
  return { ctx, views, net, connect };
}
const camera = (x: number) => ({ x, y: 0, zoom: 3 });
const pause = () => new Promise((r) => setTimeout(r, 15));

describe("declarative views: continuous fields", () => {
  it("keeps one write in flight, the newest waiting, and shows the value to the others", async () => {
    const { views, net, connect } = setup();
    await views.open({ id: "b", type: "board" });
    const [a, b] = [connect("a"), connect("b")];
    await net.flush();
    const first = a.write("b", "/camera", camera(1));
    const second = a.write("b", "/camera", camera(2));
    a.write("b", "/camera", camera(3));
    expect(await second).toMatchObject({ coalesced: true });
    await net.flush();
    expect(await first).toMatchObject({ accepted: true });
    expect(views.get("b")?.fields.camera).toEqual(camera(3));
    expect(b.model("b")).toMatchObject({ camera: camera(3) });
  });

  it("is no typing: nothing is saved, and a change elsewhere is no conflict", async () => {
    const { ctx, views, net, connect } = setup();
    await views.open({ id: "b", type: "board" });
    const a = connect("a");
    await net.flush();
    a.write("b", "/camera", camera(1));
    await net.flush();
    await pause();
    expect(ctx.saves).toBe(0);
    ctx.text = "theirs";
    await views.resourceChanged("x");
    expect(views.get("b")).toMatchObject({
      fields: { name: "theirs", camera: camera(1) },
      data: { seen: 3 },
    });
    expect(a.model("b")).toMatchObject({ conflict: [] });
  });

  it("is written by actions, also while typing waits to be saved", async () => {
    const { ctx, views, net, connect } = setup();
    await views.open({ id: "b", type: "board" });
    const a = connect("a");
    await net.flush();
    a.write("b", "/name", "mine");
    await net.flush();
    const run = a.run("b", { name: "fit" });
    await pause();
    await net.flush();
    await run;
    expect(views.get("b")?.fields).toEqual({ name: "mine", camera: { x: 5, y: 5, zoom: 2 } });
    await pause();
    expect(ctx).toEqual({ text: "mine", saves: 1 });
  });

  it("comes back from a snapshot, saved or not, without an autosave or a conflict", async () => {
    const { ctx, views } = setup();
    await views.open({ id: "b", type: "board" });
    views.hub.write({ id: "b", field: "camera", value: camera(7), by: "a" });
    const snapshot = views.snapshot();
    expect(snapshot).toEqual([
      { id: "b", type: "board", params: {}, fields: { camera: camera(7) } },
    ]);
    const next = setup();
    next.ctx.text = "theirs";
    await next.views.restore(snapshot);
    await pause();
    expect(next.views.get("b")?.fields).toEqual({ name: "theirs", camera: camera(7) });
    expect(next.ctx.saves).toBe(0);
    expect(next.views.hub.get("b")?.value("conflict")).toEqual([]);
    expect(ctx.saves).toBe(0);
  });

  it("does not store the snapshot again when a connection view moves", async () => {
    const { views } = setup();
    await views.open({ id: "b", type: "board" });
    const id = connectionViewId("b", "a");
    await views.open({ id, type: "board", of: "b", client: "a" });
    let stored = 0;
    views.subscribeSnapshot(() => stored++);
    views.hub.write({ id, field: "camera", value: camera(1), by: "a" });
    expect(stored).toBe(0);
    views.hub.write({ id: "b", field: "camera", value: camera(1), by: "a" });
    expect(stored).toBe(1);
  });

  it("refuses a name that is a field or data too", async () => {
    const { views } = setup({ ...Board, continuous: ["name"] });
    await expect(views.open({ id: "b", type: "board" })).rejects.toThrow(/"name"/);
  });
});
