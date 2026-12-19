// Declarative view types (statewalker-root#804), ported from the platform prototype's
// runtime-views tests: objects opened from a ref, one surface on every connection, writes and
// actions from any of them, the app's values read-only, autosave, watches, snapshot and restore.
import { describe, expect, it } from "vitest";
import { type DeclarativeType, DeclarativeViews } from "../src/declarative/index.js";
import { ClientStub, serve, ui } from "../src/index.js";
import { Network } from "./support.js";

/** The host's context: what `load` reads its resource from. */
interface Ctx {
  store: Map<string, string>;
}

const Note: DeclarativeType<Ctx> = {
  type: "note",
  fields: ["name"],
  data: ["title", "renamed", "saved"],
  async load(view, ctx) {
    view.data.title = `Note ${view.params.n}`;
    view.data.saved = ctx.store.get(`note/${view.params.n}`) ?? "";
    view.fields.name ??= "untitled";
  },
  components: () => [
    ui.column("root", ["title", "name", "rename"]),
    ui.text("title", { "@path": "/title" }),
    ui.textField("name", "/name", "Name", { type: "string" }),
    ...ui.button("rename", "Rename", "rename"),
  ],
  actions: {
    rename: async ({ object, by }) => {
      object.data.renamed = `${object.fields.name} (renamed by ${by})`;
    },
    save: async ({ object, context }) => {
      context.store.set(`note/${object.params.n}`, String(object.fields.name));
    },
    fail: async () => {
      throw new Error("nope");
    },
  },
  watches: (view, uri) => uri === `note/${view.params.n}`,
};

function setup(opts: { autosave?: boolean; readOnly?: (id: string) => boolean } = {}) {
  const ctx: Ctx = { store: new Map() };
  const type = opts.autosave ? { ...Note, autosave: "save" } : Note;
  const views = new DeclarativeViews<Ctx>({
    types: (t) => (t === "note" ? type : undefined),
    context: ctx,
    autosaveMs: 1,
    ...(opts.readOnly ? { readOnly: opts.readOnly } : {}),
  });
  const net = new Network();
  const connect = (clientId: string) => {
    const link = net.link();
    const stop = serve(views.hub, link.server);
    const client = new ClientStub(clientId);
    client.connect(link.client);
    return { client, stop };
  };
  const settle = () => net.flush();
  return { ctx, views, connect, settle };
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("declarative views", () => {
  it("one object, one surface on every connection, published and removed", async () => {
    const { views, connect, settle } = setup();
    const a = connect("tab-a");
    await views.open({ id: "n1", type: "note", params: { n: 1 } });
    const b = connect("tab-b");
    await settle();
    for (const { client } of [a, b]) {
      expect(client.model("n1")).toMatchObject({ title: "Note 1", name: "untitled" });
      expect(client.surface("n1")?.components.map((c) => c.id)).toContain("rename");
    }
    views.remove("n1");
    await settle();
    expect(a.client.surface("n1")).toBeUndefined();
    expect(b.client.surface("n1")).toBeUndefined();
  });

  it("a write from one connection reaches the other; an action's result reaches all", async () => {
    const { views, connect, settle } = setup();
    await views.open({ id: "n1", type: "note", params: { n: 1 } });
    const a = connect("tab-a");
    const b = connect("agent");
    await settle();
    const wrote = a.client.write("n1", "/name", "Zurich");
    await settle();
    expect((await wrote).accepted).toBe(true);
    expect(b.client.model("n1").name).toBe("Zurich");
    const ran = b.client.run("n1", { name: "rename" });
    await settle();
    expect((await ran).accepted).toBe(true);
    expect(a.client.model("n1").renamed).toBe("Zurich (renamed by agent)");
  });

  it("the app's values are read-only to subscribers, a failing action is refused", async () => {
    const { views, connect, settle } = setup();
    await views.open({ id: "n1", type: "note", params: { n: 1 } });
    const a = connect("tab-a");
    await settle();
    const wrote = a.client.write("n1", "/title", "x");
    const ran = a.client.run("n1", { name: "fail" });
    await settle();
    expect((await wrote).accepted).toBe(false);
    expect(await ran).toMatchObject({ accepted: false, detail: expect.stringContaining("nope") });
  });

  it("a read-only subscriber writes and runs nothing", async () => {
    const { views, connect, settle } = setup({ readOnly: (id) => id === "viewer" });
    await views.open({ id: "n1", type: "note", params: { n: 1 } });
    const v = connect("viewer");
    await settle();
    const wrote = v.client.write("n1", "/name", "x");
    const ran = v.client.run("n1", { name: "rename" });
    await settle();
    expect((await wrote).accepted).toBe(false);
    expect((await ran).accepted).toBe(false);
  });

  it("close is every object's action", async () => {
    const { views, connect, settle } = setup();
    await views.open({ id: "n1", type: "note", params: { n: 1 } });
    const a = connect("tab-a");
    await settle();
    const ran = a.client.run("n1", { name: "close" });
    await settle();
    expect((await ran).accepted).toBe(true);
    expect(views.hub.get("n1")).toBeUndefined();
  });

  it("autosave runs once typing pauses, with the host's context; a reload keeps unsaved typing", async () => {
    const { ctx, views, connect, settle } = setup({ autosave: true });
    await views.open({ id: "n1", type: "note", params: { n: 1 } });
    const a = connect("tab-a");
    await settle();
    void a.client.write("n1", "/name", "Draft");
    await settle();
    await views.reload("n1"); // not saved yet: what was typed stays
    expect(views.get("n1")?.fields.name).toBe("Draft");
    await pause(20);
    await settle();
    expect(ctx.store.get("note/1")).toBe("Draft");
    expect(a.client.model("n1").saved).toBe("Draft");
  });

  it("a change of a watched resource reloads the objects watching it", async () => {
    const { ctx, views } = setup();
    await views.open({ id: "n1", type: "note", params: { n: 1 } });
    await views.open({ id: "n2", type: "note", params: { n: 2 } });
    ctx.store.set("note/1", "one");
    ctx.store.set("note/2", "two");
    await views.resourceChanged("note/1");
    expect(views.get("n1")?.data.saved).toBe("one");
    expect(views.get("n2")?.data.saved).toBe("");
  });

  it("snapshot and restore keep the objects and their subscriber fields", async () => {
    const { views } = setup();
    await views.open({ id: "n1", type: "note", params: { n: 1 } });
    views.hub.write({ id: "n1", field: "name", value: "draft", by: "x" });
    const snapshot = JSON.parse(JSON.stringify(views.snapshot()));
    const { views: woken } = setup();
    await woken.restore(snapshot);
    expect(woken.get("n1")).toMatchObject({ fields: { name: "draft" }, data: { title: "Note 1" } });
  });

  it("another action while typing is unsaved keeps the typing, and autosave saves it", async () => {
    // An editor: `load` reads the text from its resource, over what the copy held.
    const store = new Map([["f", "disk"]]);
    const Editor: DeclarativeType<Ctx> = {
      type: "ed",
      fields: ["text"],
      data: [],
      load: async (v) => {
        v.fields.text = store.get("f");
      },
      components: () => [ui.text("root", "editor")],
      actions: {
        save: async ({ object }) => void store.set("f", String(object.fields.text)),
        bump: async () => {},
      },
      autosave: "save",
    };
    const views = new DeclarativeViews<Ctx>({
      types: (t) => (t === "ed" ? Editor : undefined),
      context: { store },
      autosaveMs: 1,
    });
    await views.open({ id: "e", type: "ed" });
    views.hub.write({ id: "e", field: "text", value: "typed", by: "tab" });
    await views.hub.run({ id: "e", action: "bump", by: "tab" });
    expect(views.get("e")?.fields.text).toBe("typed");
    await pause(20);
    expect(store.get("f")).toBe("typed");
  });

  it("a restored draft is autosaved, and a reload before that keeps it", async () => {
    const { views } = setup({ autosave: true });
    await views.open({ id: "n1", type: "note", params: { n: 1 } });
    views.hub.write({ id: "n1", field: "name", value: "typed", by: "tab" });
    const snapshot = JSON.parse(JSON.stringify(views.snapshot()));
    const { ctx, views: woken } = setup({ autosave: true });
    await woken.restore(snapshot);
    await woken.resourceChanged("note/1");
    expect(woken.get("n1")?.fields.name).toBe("typed");
    await pause(20);
    expect(ctx.store.get("note/1")).toBe("typed");
  });
  describe("restore after a write made while asleep", () => {
    // An editor whose `load` reads its text from the resource: a saved snapshot must not bring
    // the old text back over a newer write (statewalker/statewalker-platform#213).
    function editorViews(store: Map<string, string>) {
      const Editor: DeclarativeType<Ctx> = {
        type: "ed",
        fields: ["text"],
        data: [],
        load: async (v) => {
          v.fields.text = store.get("f");
        },
        components: () => [ui.text("root", "editor")],
        actions: { save: async ({ object }) => void store.set("f", String(object.fields.text)) },
        autosave: "save",
      };
      return new DeclarativeViews<Ctx>({
        types: (t) => (t === "ed" ? Editor : undefined),
        context: { store },
        autosaveMs: 1,
      });
    }

    it("a saved editor's text is read again, not written back", async () => {
      const store = new Map([["f", "v1"]]);
      const views = editorViews(store);
      await views.open({ id: "e", type: "ed" });
      const snapshot = JSON.parse(JSON.stringify(views.snapshot()));
      store.set("f", "v2 written while asleep");
      const woken = editorViews(store);
      await woken.restore(snapshot);
      await pause(20);
      expect(store.get("f")).toBe("v2 written while asleep");
      expect(woken.get("e")?.fields.text).toBe("v2 written while asleep");
    });

    it("typing saved before the sleep is not written back either", async () => {
      const store = new Map([["f", "v1"]]);
      const views = editorViews(store);
      await views.open({ id: "e", type: "ed" });
      views.hub.write({ id: "e", field: "text", value: "typed", by: "tab" });
      await pause(20);
      expect(store.get("f")).toBe("typed");
      const snapshot = JSON.parse(JSON.stringify(views.snapshot()));
      store.set("f", "v2 written while asleep");
      const woken = editorViews(store);
      await woken.restore(snapshot);
      await pause(20);
      expect(store.get("f")).toBe("v2 written while asleep");
    });

    it("a host storing the snapshot on subscribeSnapshot keeps the asleep write after typing", async () => {
      // The host stores the snapshot on every change; an autosave that reloads the same text
      // changes no field, so only subscribeSnapshot tells it the typing is saved now.
      const store = new Map([["f", "v1"]]);
      const views = editorViews(store);
      let stored = views.snapshot();
      views.subscribeSnapshot(() => {
        stored = views.snapshot();
      });
      await views.open({ id: "e", type: "ed" });
      views.hub.write({ id: "e", field: "text", value: "typed", by: "tab" });
      await pause(20);
      expect(store.get("f")).toBe("typed");
      store.set("f", "v2 written while asleep");
      const woken = editorViews(store);
      await woken.restore(JSON.parse(JSON.stringify(stored)));
      await pause(20);
      expect(store.get("f")).toBe("v2 written while asleep");
    });

    it("a restored draft is in the stored snapshot before its autosave runs", async () => {
      const store = new Map([["f", "v1"]]);
      const woken = editorViews(store);
      let stored = woken.snapshot();
      woken.subscribeSnapshot(() => {
        stored = woken.snapshot();
      });
      await woken.restore([{ id: "e", type: "ed", fields: { text: "draft" }, unsaved: true }]);
      expect(stored).toEqual([
        {
          id: "e",
          type: "ed",
          params: {},
          fields: { text: "draft" },
          unsaved: true,
          base: { text: "v1" },
        },
      ]);
    });

    it("a save whose reload fails still tells the host the typing is saved", async () => {
      const store = new Map([["f", "v1"]]);
      let failLoad = false;
      const Editor: DeclarativeType<Ctx> = {
        type: "ed",
        fields: ["text"],
        data: [],
        load: async (v) => {
          if (failLoad) throw new Error("reload failed");
          v.fields.text = store.get("f");
        },
        components: () => [ui.text("root", "editor")],
        actions: { save: async ({ object }) => void store.set("f", String(object.fields.text)) },
        autosave: "save",
      };
      const views = new DeclarativeViews<Ctx>({
        types: (t) => (t === "ed" ? Editor : undefined),
        context: { store },
        autosaveMs: 1,
      });
      let stored = views.snapshot();
      views.subscribeSnapshot(() => {
        stored = views.snapshot();
      });
      await views.open({ id: "e", type: "ed" });
      failLoad = true;
      views.hub.write({ id: "e", field: "text", value: "typed", by: "tab" });
      await pause(20);
      expect(store.get("f")).toBe("typed");
      expect(stored).toEqual([{ id: "e", type: "ed", params: {}, fields: {} }]);
    });

    it("a throwing listener does not stop the others or the save", async () => {
      const store = new Map([["f", "v1"]]);
      const views = editorViews(store);
      let calls = 0;
      views.subscribeSnapshot(() => {
        throw new Error("listener");
      });
      views.subscribeSnapshot(() => calls++);
      await views.open({ id: "e", type: "ed" }).catch(() => {});
      views.hub.write({ id: "e", field: "text", value: "typed", by: "tab" });
      await pause(20);
      expect(store.get("f")).toBe("typed");
      expect(calls).toBeGreaterThan(0);
    });

    it("subscribeSnapshot stops when its unsubscribe is called", async () => {
      const store = new Map([["f", "v1"]]);
      const views = editorViews(store);
      let calls = 0;
      const stop = views.subscribeSnapshot(() => calls++);
      await views.open({ id: "e", type: "ed" });
      expect(calls).toBeGreaterThan(0);
      stop();
      const before = calls;
      views.hub.write({ id: "e", field: "text", value: "typed", by: "tab" });
      await pause(20);
      expect(calls).toBe(before);
    });

    it("a snapshot from before unsaved typing was marked is read again too", async () => {
      const store = new Map([["f", "v2 written while asleep"]]);
      const woken = editorViews(store);
      await woken.restore([{ id: "e", type: "ed", fields: { text: "v1" } }]);
      await pause(20);
      expect(store.get("f")).toBe("v2 written while asleep");
      expect(woken.get("e")?.fields.text).toBe("v2 written while asleep");
    });
  });
});
