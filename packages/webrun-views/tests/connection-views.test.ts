// Per-connection view state (statewalker/statewalker-root#909; ADR surface-data-and-editor-races,
// decision 6): what one connection shows of a shared object (the window of a long list it
// scrolls) lives in a view object of that connection's own, keyed by its client id, never in a
// field of the shared object. Two tabs scroll the same list independently.
import { describe, expect, it } from "vitest";
import {
  connectionViewId,
  connectionViewOf,
  type DeclarativeType,
  DeclarativeViews,
} from "../src/declarative/index.js";
import { ClientStub, serve, ui } from "../src/index.js";
import { Network } from "./support.js";

interface Ctx {
  items: string[];
  views?: DeclarativeViews<Ctx>;
}

// #region readme
/** The most rows one window holds, whatever a subscriber asks for. */
const MAX_WINDOW = 1000;
/** The window a scroll asks for, cut to the cap. */
const windowOf = (input: { start?: unknown; count?: unknown }) => ({
  start: Math.max(0, Math.floor(Number(input.start) || 0)),
  count: Math.max(1, Math.min(MAX_WINDOW, Math.floor(Number(input.count) || 0))),
});

/** The shared list: its length, a filter every connection shares. */
const List: DeclarativeType<Ctx> = {
  type: "list",
  fields: ["filter"],
  data: ["total"],
  async load(view, ctx) {
    view.fields.filter ??= "";
    view.data.total = ctx.items.filter((i) => i.includes(view.fields.filter)).length;
  },
  components: () => [ui.text("root", { "@path": "/total" })],
  actions: {
    // The page's first scroll, before it has a view of its own: opens it.
    async scroll({ object, input, by, context }) {
      const id = connectionViewId(object.id, by);
      // a later scroll, sent before the page had its own view: run there
      if (context.views?.get(id)) {
        await context.views.hub.run({ id, action: "scroll", by, input });
        return;
      }
      await context.views?.open(
        { id, type: "list-window", of: object.id, client: by },
        { window: windowOf(input) },
      );
    },
  },
};

/** One connection's window of the list: what it asked for, and those rows. */
const ListWindow: DeclarativeType<Ctx> = {
  type: "list-window",
  fields: ["window"],
  data: ["offset", "rows"],
  async load(view, ctx) {
    view.fields.window ??= { start: 0, count: 2 };
    const list = view.of ? ctx.views?.get(view.of) : undefined;
    const filter = String(list?.fields.filter ?? "");
    const { start, count } = view.fields.window;
    view.data.offset = start;
    view.data.rows = ctx.items.filter((i) => i.includes(filter)).slice(start, start + count);
  },
  components: () => [ui.text("root", { "@path": "/offset" })],
  actions: {
    async scroll({ object, input }) {
      object.fields.window = windowOf(input);
    },
  },
};
// #endregion

function setup() {
  const ctx: Ctx = { items: Array.from({ length: 100 }, (_, i) => `item ${i}`) };
  const views = new DeclarativeViews<Ctx>({
    types: (t) => ({ list: List, "list-window": ListWindow })[t],
    context: ctx,
  });
  ctx.views = views;
  const net = new Network();
  const connect = (clientId: string) => {
    const link = net.link();
    const stop = serve(views.hub, link.server);
    const client = new ClientStub(clientId);
    client.connect(link.client);
    return { client, stop };
  };
  const settle = () => net.flush();
  /** Sends a run or a write, delivers everything, and gives its answer. */
  const answer = async <T>(sent: Promise<T>): Promise<T> => {
    await settle();
    return sent;
  };
  return { ctx, views, connect, settle, answer };
}

describe("per-connection views", () => {
  it("names a connection's view of an object, and finds the object again from it", () => {
    expect(connectionViewId("explorer", "alice/page-1")).toBe("explorer@alice/page-1");
    expect(connectionViewOf("explorer@alice/page-1")).toEqual({
      of: "explorer",
      client: "alice/page-1",
    });
    expect(connectionViewOf("explorer")).toBeUndefined();
  });

  it("two subscribers scroll the same list independently", async () => {
    const { views, connect, settle, answer } = setup();
    await views.open({ id: "list", type: "list" });
    const a = connect("tab-a");
    const b = connect("tab-b");
    await settle();

    // Each tab's first scroll opens its own window; the other tab never sees it.
    await answer(a.client.run("list", { name: "scroll", context: { start: 10, count: 3 } }));
    await answer(b.client.run("list", { name: "scroll", context: { start: 50, count: 2 } }));
    await settle();
    const aView = connectionViewId("list", "tab-a");
    const bView = connectionViewId("list", "tab-b");
    expect(a.client.surfaceIds()).toEqual(["list", aView]);
    expect(b.client.surfaceIds()).toEqual(["list", bView]);
    expect(a.client.model(aView)).toMatchObject({
      offset: 10,
      rows: ["item 10", "item 11", "item 12"],
    });
    expect(b.client.model(bView)).toMatchObject({ offset: 50, rows: ["item 50", "item 51"] });
    // The shared object holds no window.
    expect(a.client.model("list")).toMatchObject({ filter: "", total: 100 });
    expect(a.client.model("list")).not.toHaveProperty("window");

    // A scroll of one tab moves only its window.
    await answer(a.client.run(aView, { name: "scroll", context: { start: 90, count: 2 } }));
    await settle();
    expect(a.client.model(aView)).toMatchObject({ offset: 90, rows: ["item 90", "item 91"] });
    expect(b.client.model(bView)).toMatchObject({ offset: 50, rows: ["item 50", "item 51"] });

    // Another connection neither sees, writes nor runs a window not its own.
    expect(await answer(b.client.write(aView, "/window", { start: 0, count: 1 }))).toMatchObject({
      accepted: false,
      refusal: "gone",
    });
  });

  it("reloads a connection's view when the object it belongs to changes", async () => {
    const { views, connect, settle, answer } = setup();
    await views.open({ id: "list", type: "list" });
    const a = connect("tab-a");
    await settle();
    await answer(a.client.run("list", { name: "scroll", context: { start: 0, count: 2 } }));
    await settle();
    const aView = connectionViewId("list", "tab-a");
    // The shared filter changes: the window shows the filtered rows, without a scroll.
    await answer(a.client.write("list", "/filter", "item 7"));
    await settle();
    await views.reload("list");
    await settle();
    expect(a.client.model(aView)).toMatchObject({ rows: ["item 7", "item 70"] });
  });

  it("is never in the snapshot, goes with its connection and with its object", async () => {
    const { views, connect, settle, answer } = setup();
    await views.open({ id: "list", type: "list" });
    const a = connect("tab-a");
    const b = connect("tab-b");
    await settle();
    await answer(a.client.run("list", { name: "scroll", context: { start: 0, count: 2 } }));
    await answer(b.client.run("list", { name: "scroll", context: { start: 5, count: 2 } }));
    await settle();
    expect(views.snapshot().map((s) => s.id)).toEqual(["list"]);

    // The connection ends: its view goes; the other stays.
    views.disconnected("tab-a");
    await settle();
    expect(views.get(connectionViewId("list", "tab-a"))).toBeUndefined();
    expect(views.get(connectionViewId("list", "tab-b"))).toBeDefined();

    // The object goes: every connection's view of it goes too.
    views.remove("list");
    await settle();
    expect(b.client.surfaceIds()).toEqual([]);
  });

  it("a scroll that reaches the shared object once the window is open moves that window", async () => {
    const { views, connect, settle, answer } = setup();
    await views.open({ id: "list", type: "list" });
    const a = connect("tab-a");
    await settle();
    // two quick scrolls, both sent before the page has its own view
    const first = a.client.run("list", { name: "scroll", context: { start: 0, count: 2 } });
    const second = a.client.run("list", { name: "scroll", context: { start: 60, count: 2 } });
    await answer(Promise.all([first, second]));
    await settle();
    expect(a.client.model(connectionViewId("list", "tab-a"))).toMatchObject({
      offset: 60,
      rows: ["item 60", "item 61"],
    });
  });

  it("cuts a window to the cap", async () => {
    const { views, connect, settle, answer } = setup();
    await views.open({ id: "list", type: "list" });
    const a = connect("tab-a");
    await settle();
    await answer(a.client.run("list", { name: "scroll", context: { start: 0, count: 50_000 } }));
    await settle();
    expect(a.client.model(connectionViewId("list", "tab-a"))).toMatchObject({
      window: { start: 0, count: MAX_WINDOW },
    });
  });

  it("refuses a connection view whose id is not the one its object and client name", async () => {
    const { views } = setup();
    await views.open({ id: "list", type: "list" });
    await expect(
      views.open({ id: "mine", type: "list-window", of: "list", client: "tab-a" }),
    ).rejects.toThrow(/list@tab-a/);
  });
});
