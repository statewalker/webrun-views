// Editor text lost silently (ADR surface-data-and-editor-races, decision 3; statewalker-root#906):
//   (b) the app's writes are compare-and-set: a reload's or an action's value of a key lands only
//       if the hub still holds the value the reload or action started from;
//   (c) when the resource changes while typing is unsaved, autosave stops and the object shows a
//       conflict (`/conflict`), settled by "keepMine" or "takeTheirs".
import { describe, expect, it } from "vitest";
import {
  conflictBanner,
  type DeclarativeSnapshot,
  type DeclarativeType,
  DeclarativeViews,
} from "../src/declarative/index.js";
import { ClientStub, serve, ui } from "../src/index.js";
import { Network } from "./support.js";

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A promise and the function that settles it. */
function gate() {
  let open!: () => void;
  const done = new Promise<void>((r) => {
    open = r;
  });
  return { done, open };
}

interface Disk {
  files: Map<string, string>;
  /** While set, `load` waits for it. */
  hold?: Promise<void>;
  loads: number;
}

/** An editor of the file "f": `load` reads its text, `save` writes it. */
function editor(disk: Disk, opts: { autosave?: boolean } = {}): DeclarativeType<Disk> {
  return {
    type: "ed",
    fields: ["text"],
    data: ["size"],
    load: async (v) => {
      disk.loads++;
      const text = disk.files.get("f");
      if (disk.hold) await disk.hold;
      v.fields.text = text;
      v.data.size = text?.length ?? 0;
    },
    components: () => [
      ui.column("root", ["conflict", "body"]),
      ...conflictBanner("conflict"),
      ui.textField("body", "/text", "Text", { type: "string" }, { long: true }),
    ],
    actions: {
      save: async ({ object }) => void disk.files.set("f", String(object.fields.text)),
      // An action that sets the text itself, after a while.
      stamp: async ({ object }) => {
        await pause(5);
        object.fields.text = "stamped";
      },
    },
    watches: (_v, uri) => uri === "f",
    ...(opts.autosave ? { autosave: "save" } : {}),
  };
}

function setup(opts: { autosave?: boolean; text?: string; autosaveMs?: number } = {}) {
  const disk: Disk = { files: new Map([["f", opts.text ?? "v1"]]), loads: 0 };
  const type = editor(disk, opts);
  const views = new DeclarativeViews<Disk>({
    types: (t) => (t === "ed" ? type : undefined),
    context: disk,
    autosaveMs: opts.autosaveMs ?? 1,
  });
  const net = new Network();
  const connect = (clientId: string) => {
    const link = net.link();
    serve(views.hub, link.server);
    const client = new ClientStub(clientId);
    client.connect(link.client);
    return client;
  };
  /** A subscriber's write, as the wire makes it. */
  const type_ = (value: string, by = "tab") =>
    views.hub.write({ id: "e", field: "text", value, by });
  const conflict = () => views.hub.get("e")?.fields.conflict?.value;
  return { disk, views, connect, settle: () => net.flush(), typeText: type_, conflict };
}

describe("(b) the app's writes are compare-and-set", () => {
  it("a reload does not write over a subscriber's write made while it loaded", async () => {
    const { disk, views, typeText } = setup();
    await views.open({ id: "e", type: "ed" });
    disk.files.set("f", "v2 from outside");
    const held = gate();
    disk.hold = held.done;
    const reloading = views.reload("e");
    await pause(1);
    typeText("typed while loading");
    disk.hold = undefined;
    held.open();
    await reloading;
    expect(views.get("e")?.fields.text).toBe("typed while loading");
    // A key nobody wrote meanwhile still lands.
    expect(views.get("e")?.data.size).toBe("v2 from outside".length);
  });

  it("an action's value does not overwrite a subscriber's write made while it ran", async () => {
    // A form whose `load` leaves its field alone: only the action sets it.
    const Form: DeclarativeType<Disk> = {
      type: "form",
      fields: ["name"],
      data: [],
      load: async (v) => {
        v.fields.name ??= "";
      },
      components: () => [ui.text("root", "form")],
      actions: {
        stamp: async ({ object }) => {
          await pause(5);
          object.fields.name = "stamped";
        },
      },
    };
    const views = new DeclarativeViews<Disk>({
      types: (t) => (t === "form" ? Form : undefined),
      context: { files: new Map(), loads: 0 },
    });
    await views.open({ id: "f", type: "form" });
    const ran = views.hub.run({ id: "f", action: "stamp", by: "agent" });
    await pause(1);
    views.hub.write({ id: "f", field: "name", value: "typed while it ran", by: "tab" });
    await ran;
    expect(views.get("f")?.fields.name).toBe("typed while it ran");
    // Nobody wrote meanwhile: the action's value lands.
    await views.hub.run({ id: "f", action: "stamp", by: "agent" });
    expect(views.get("f")?.fields.name).toBe("stamped");
  });

  it("an action's value lands when nobody wrote the key meanwhile", async () => {
    const { views } = setup();
    await views.open({ id: "e", type: "ed" });
    await views.hub.run({ id: "e", action: "stamp", by: "agent" });
    // `load` reads the file back after the action: the file still says "v1".
    expect(views.get("e")?.fields.text).toBe("v1");
  });
});

describe("(c) an outside write while typing is unsaved is a conflict", () => {
  async function conflicted() {
    const s = setup({ autosave: true });
    await s.views.open({ id: "e", type: "ed" });
    s.typeText("mine");
    s.disk.files.set("f", "theirs");
    await s.views.resourceChanged("f");
    return s;
  }

  it("keeps the typing, shows the conflict and stops autosave", async () => {
    const { disk, views, conflict } = await conflicted();
    expect(views.get("e")?.fields.text).toBe("mine");
    expect(conflict()).toEqual([{ message: expect.any(String) }]);
    await pause(20);
    expect(disk.files.get("f")).toBe("theirs");
    expect(views.snapshot()[0]).toMatchObject({ fields: { text: "mine" }, unsaved: true });
  });

  it("typing more during a conflict saves nothing", async () => {
    const { disk, typeText } = await conflicted();
    typeText("mine, more");
    await pause(20);
    expect(disk.files.get("f")).toBe("theirs");
  });

  it("an outside write the typing does not differ from is no conflict", async () => {
    const { disk, views, typeText, conflict } = setup({ autosave: true });
    await views.open({ id: "e", type: "ed" });
    typeText("same");
    disk.files.set("f", "same");
    await views.resourceChanged("f");
    expect(conflict()).toEqual([]);
  });

  it("keepMine writes the typing over theirs and ends the conflict", async () => {
    const { disk, views, conflict } = await conflicted();
    const out = await views.hub.run({ id: "e", action: "keepMine", by: "tab" });
    expect(out.accepted).toBe(true);
    expect(disk.files.get("f")).toBe("mine");
    expect(conflict()).toEqual([]);
    expect(views.snapshot()[0]).toMatchObject({ fields: {} });
  });

  it("takeTheirs drops the typing, shows theirs and ends the conflict", async () => {
    const { disk, views, conflict, typeText } = await conflicted();
    const out = await views.hub.run({ id: "e", action: "takeTheirs", by: "tab" });
    expect(out.accepted).toBe(true);
    expect(views.get("e")?.fields.text).toBe("theirs");
    expect(conflict()).toEqual([]);
    expect(views.snapshot()[0]).toMatchObject({ fields: {} });
    await pause(20);
    expect(disk.files.get("f")).toBe("theirs");
    // Autosave works again.
    typeText("theirs, edited");
    await pause(20);
    expect(disk.files.get("f")).toBe("theirs, edited");
  });

  it("closing during a conflict does not write the typing over theirs", async () => {
    const { disk, views } = await conflicted();
    await views.hub.run({ id: "e", action: "close", by: "tab" });
    expect(views.hub.get("e")).toBeUndefined();
    expect(disk.files.get("f")).toBe("theirs");
  });

  it("typing that starts while an outside write is loaded is a conflict too", async () => {
    const { disk, views, typeText, conflict } = setup({ autosave: true });
    await views.open({ id: "e", type: "ed" });
    disk.files.set("f", "theirs");
    const held = gate();
    disk.hold = held.done;
    const reloading = views.resourceChanged("f");
    await pause(1);
    typeText("mine");
    disk.hold = undefined;
    held.open();
    await reloading;
    expect(views.get("e")?.fields.text).toBe("mine");
    expect(conflict()).toEqual([{ message: expect.any(String) }]);
    await pause(20);
    expect(disk.files.get("f")).toBe("theirs");
  });

  it("a later outside write during the conflict keeps it; takeTheirs takes the latest", async () => {
    const { disk, views } = await conflicted();
    disk.files.set("f", "theirs, again");
    await views.resourceChanged("f");
    await views.hub.run({ id: "e", action: "takeTheirs", by: "tab" });
    expect(views.get("e")?.fields.text).toBe("theirs, again");
  });

  it("a restored draft whose file changed while asleep is a conflict, not a save", async () => {
    const { views, typeText } = setup({ autosave: true });
    await views.open({ id: "e", type: "ed" });
    typeText("mine");
    const snapshot: DeclarativeSnapshot = JSON.parse(JSON.stringify(views.snapshot()));
    const woken = setup({ autosave: true, text: "theirs, written while asleep" });
    await woken.views.restore(snapshot);
    await pause(20);
    expect(woken.disk.files.get("f")).toBe("theirs, written while asleep");
    expect(woken.views.get("e")?.fields.text).toBe("mine");
    expect(woken.conflict()).toEqual([{ message: expect.any(String) }]);
  });

  it("a snapshot taken during a conflict restores the conflict, not a save", async () => {
    const { views } = await conflicted();
    const snapshot: DeclarativeSnapshot = JSON.parse(JSON.stringify(views.snapshot()));
    const woken = setup({ autosave: true, text: "theirs" });
    await woken.views.restore(snapshot);
    await pause(20);
    expect(woken.disk.files.get("f")).toBe("theirs");
    expect(woken.views.get("e")?.fields.text).toBe("mine");
    expect(woken.conflict()).toEqual([{ message: expect.any(String) }]);
  });

  it("a takeTheirs whose load fails keeps the conflict and the typing unsaved", async () => {
    const { disk, views, conflict, typeText } = await conflicted();
    const failing = Promise.reject(new Error("io"));
    failing.catch(() => {});
    disk.hold = failing; // the next load throws
    // The hub passes the action's failure on (a connection gets it as a refusal).
    await expect(views.hub.run({ id: "e", action: "takeTheirs", by: "tab" })).rejects.toThrow("io");
    disk.hold = undefined;
    expect(views.get("e")?.fields.text).toBe("mine");
    expect(conflict()).toEqual([{ message: expect.any(String) }]);
    expect(views.snapshot()[0]).toMatchObject({ unsaved: true });
    typeText("mine!");
    await pause(20);
    expect(disk.files.get("f")).toBe("theirs");
  });

  it("a restored draft whose file did not change is saved as before", async () => {
    const { views, typeText } = setup({ autosave: true });
    await views.open({ id: "e", type: "ed" });
    typeText("mine");
    const snapshot: DeclarativeSnapshot = JSON.parse(JSON.stringify(views.snapshot()));
    const woken = setup({ autosave: true });
    await woken.views.restore(snapshot);
    await pause(20);
    expect(woken.disk.files.get("f")).toBe("mine");
    expect(woken.conflict()).toEqual([]);
  });

  it("a subscriber sees the banner and settles the conflict with its buttons", async () => {
    // Autosave waits longer than the network takes to deliver.
    const { disk, views, connect, settle } = setup({ autosave: true, autosaveMs: 200 });
    await views.open({ id: "e", type: "ed" });
    const tab = connect("tab");
    await settle();
    expect(tab.model("e").conflict).toEqual([]);
    void tab.write("e", "/text", "mine");
    await settle();
    disk.files.set("f", "theirs");
    await views.resourceChanged("f");
    await settle();
    expect(tab.model("e").conflict).toEqual([{ message: expect.any(String) }]);
    expect(tab.model("e").text).toBe("mine");
    const ids = tab.surface("e")?.components.map((c) => c.id) ?? [];
    expect(ids).toEqual(expect.arrayContaining(["conflictKeep", "conflictTake"]));
    // The subscriber cannot write the conflict away itself.
    const wrote = tab.write("e", "/conflict", []);
    await settle();
    expect((await wrote).accepted).toBe(false);
    const ran = tab.run("e", { name: "keepMine" });
    await settle();
    expect((await ran).accepted).toBe(true);
    expect(disk.files.get("f")).toBe("mine");
    expect(tab.model("e").conflict).toEqual([]);
  });

  it("the banner's texts can be bound to translated labels", () => {
    const parts = conflictBanner("c", {
      message: { "@path": "/labels/conflict" },
      keep: "Meine behalten",
      take: { "@path": "/labels/take" },
    });
    const byId = Object.fromEntries(parts.map((c) => [c.id, c]));
    expect(byId.cMessage?.text).toEqual({ "@path": "/labels/conflict" });
    expect(byId.cKeepLabel?.text).toBe("Meine behalten");
    expect(byId.cTakeLabel?.text).toEqual({ "@path": "/labels/take" });
    expect(conflictBanner("c").find((c) => c.id === "cMessage")?.text).toEqual({
      "@path": "message",
    });
  });

  it("a type without autosave has no conflict field", async () => {
    const { views } = setup();
    await views.open({ id: "e", type: "ed" });
    expect(views.hub.get("e")?.fields.conflict).toBeUndefined();
  });
});
