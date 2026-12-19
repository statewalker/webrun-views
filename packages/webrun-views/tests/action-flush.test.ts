// Progress mid-action (statewalker/statewalker-root#908; ADR surface-data-and-editor-races,
// decision 5): a declarative action publishes while it runs with `await flush()`, so `busy` and
// partial output reach every subscriber before it ends.
import { describe, expect, it } from "vitest";
import { type DeclarativeType, DeclarativeViews } from "../src/declarative/index.js";
import { ClientStub, serve, ui } from "../src/index.js";
import { Network } from "./support.js";

/** The test's hand on a running action: it waits at `gate` until the test opens it. */
interface Ctx {
  gate: Promise<void>;
  late?: () => Promise<void>;
}

const Turn: DeclarativeType<Ctx> = {
  type: "turn",
  fields: ["draft"],
  data: ["busy", "current", "events"],
  async load(view) {
    view.data.busy ??= false;
    view.data.current ??= null;
    view.data.events ??= [];
  },
  components: () => [ui.text("root", { "@path": "/current" })],
  actions: {
    async send({ object, context, flush }) {
      object.data.busy = true;
      object.data.current = "He";
      await flush();
      object.data.current = "Hello";
      await flush();
      await context.gate;
      // committed once, at the end
      object.data.events = [...object.data.events, "Hello, world"];
      object.data.current = null;
      object.data.busy = false;
      context.late = flush;
    },
  },
};

function setup() {
  let open = () => {};
  const ctx: Ctx = { gate: new Promise<void>((r) => (open = r)) };
  const views = new DeclarativeViews<Ctx>({
    types: (t) => (t === "turn" ? Turn : undefined),
    context: ctx,
  });
  const net = new Network();
  const connect = (clientId: string) => {
    const link = net.link();
    serve(views.hub, link.server);
    const client = new ClientStub(clientId);
    client.connect(link.client);
    return client;
  };
  return { ctx, views, connect, settle: () => net.flush(), open: () => open() };
}

describe("an action's flush", () => {
  it("sends busy and the partial value to every subscriber before the action ends", async () => {
    const { views, connect, settle, open } = setup();
    await views.open({ id: "t", type: "turn" });
    const a = connect("tab-a");
    const b = connect("tab-b");
    await settle();
    const seen: unknown[] = [];
    b.onChange((id, change) => {
      if (id === "t" && change === "data") seen.push(b.model("t").current);
    });

    let ended = false;
    const ran = a.run("t", { name: "send" }).then((o) => {
      ended = true;
      return o;
    });
    await settle();
    // the action waits at its gate: busy and the partial value are on the wire already
    expect(ended).toBe(false);
    for (const client of [a, b])
      expect(client.model("t")).toMatchObject({ busy: true, current: "Hello", events: [] });
    // the other tab saw the value grow, each flush as it came
    expect([...new Set(seen.filter((v) => v !== null))]).toEqual(["He", "Hello"]);

    open();
    await settle();
    expect(await ran).toMatchObject({ accepted: true });
    for (const client of [a, b]) {
      expect(client.model("t")).toMatchObject({ busy: false, events: ["Hello, world"] });
      expect(client.model("t").current ?? null).toBeNull(); // null: the key is gone
    }
  });

  it("writes only what changed since the last flush, and nothing once the action ended", async () => {
    const { ctx, views, connect, settle, open } = setup();
    await views.open({ id: "t", type: "turn" });
    const a = connect("tab-a");
    await settle();
    const writes: string[] = [];
    views.hub.subscribe((e) => {
      if (e.kind === "field") writes.push(`${e.field}=${JSON.stringify(e.value)}`);
    });
    const ran = a.run("t", { name: "send" });
    await settle();
    open();
    await settle();
    await ran;
    expect(writes).toEqual([
      "busy=true",
      'current="He"',
      'current="Hello"',
      // the end: busy and the current value cleared, the events written once
      "busy=false",
      "current=null",
      'events=["Hello, world"]',
    ]);
    // a flush kept past the action's end writes nothing
    writes.length = 0;
    await ctx.late?.();
    expect(writes).toEqual([]);
  });

  it("keeps a subscriber's write made while the action ran (compare-and-set)", async () => {
    const DraftTurn: DeclarativeType<Ctx> = {
      ...Turn,
      type: "draft-turn",
      actions: {
        async send({ object, context, flush }) {
          object.fields.draft = "from the action";
          object.data.busy = true;
          await flush();
          await context.gate;
          object.fields.draft = "the action's last word";
          object.data.busy = false;
        },
      },
    };
    let open = () => {};
    const ctx: Ctx = { gate: new Promise<void>((r) => (open = r)) };
    const views = new DeclarativeViews<Ctx>({
      types: (t) => (t === "draft-turn" ? DraftTurn : undefined),
      context: ctx,
    });
    const net = new Network();
    const link = net.link();
    serve(views.hub, link.server);
    const a = new ClientStub("tab-a");
    a.connect(link.client);
    await views.open({ id: "t", type: "draft-turn" });
    await net.flush();
    const ran = a.run("t", { name: "send" });
    await net.flush();
    expect(a.model("t").draft).toBe("from the action");
    const wrote = a.write("t", "/draft", "typed meanwhile");
    await net.flush();
    await wrote;
    open();
    await net.flush();
    await ran;
    expect(views.get("t")?.fields.draft).toBe("typed meanwhile");
  });
});
