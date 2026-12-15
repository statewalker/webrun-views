import { isValidUax31Identifier } from "@a2ui/web_core";
import { describe, expect, it } from "vitest";
import { genericFormFor } from "../src/a2ui/index.js";
import { type A2uiComponent, ui, ViewHub, ViewObject } from "../src/index.js";
import { checkFrames, setup, webCoreRefusals } from "./support.js";

/** An object whose type no view type declares. */
class Untyped extends ViewObject {
  override type = "Untyped";

  constructor(id: string) {
    super(id);
    this.title = "Untyped";
    this.data = { count: 3, "the note": "hi" };
    this.addField("first-name", { title: "First name", type: "string", maxLength: 20 }, "Ann");
    this.addField("age", { type: "number", minimum: 0 }, 5, "versioned");
    this.addField("first_name", { type: "string" }, "");
    this.addAction("send-it", "Send");
  }
}

/** Every id a component has or refers to. */
function idsOf(components: readonly A2uiComponent[]): string[] {
  return components.flatMap((c) => [
    c.id,
    ...(typeof c.child === "string" ? [c.child] : []),
    ...(Array.isArray(c.children) ? (c.children as string[]) : []),
  ]);
}

describe("generic fallback form", () => {
  it("renders an untyped object: data, each field at /fields/<name>, a button per action", async () => {
    const hub = new ViewHub();
    hub.publish(new Untyped("thing"));
    const { net, connect, frames } = setup(hub);
    const a = connect("a").client;
    await net.flush();
    expect(a.model("thing")).toEqual({
      data: { count: 3, "the note": "hi" },
      fields: { "first-name": "Ann", age: 5, first_name: "" },
      meta: { version: 1 },
    });
    expect(a.surface("thing")?.profile).toEqual({
      policies: {
        "/fields/first-name": "draft",
        "/fields/age": "versioned",
        "/fields/first_name": "draft",
      },
      versionPath: "/meta/version",
    });
    const components = a.surface("thing")?.components ?? [];
    const fields = components.filter((c) => c.component === "TextField");
    expect(fields.map((c) => [c.label, (c.value as { "@path": string })["@path"]])).toEqual([
      ["First name", "/fields/first-name"],
      ["age", "/fields/age"],
      ["first_name", "/fields/first_name"],
    ]);
    const buttons = components.filter((c) => c.component === "Button");
    expect(buttons.map((c) => (c.action as { event: { name: string } }).event.name)).toEqual([
      "send-it",
    ]);
    const ids = components.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of idsOf(components)) expect(isValidUax31Identifier(id), id).toBe(true);
    checkFrames(frames);
    expect(webCoreRefusals(frames)).toEqual([]);
  });
});

/** Resolves a JSON Pointer (RFC 6901), independently of the package's own paths. */
const resolve = (model: unknown, pointer: string) =>
  pointer
    .split("/")
    .slice(1)
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"))
    .reduce<unknown>((cur, key) => (cur as Record<string, unknown> | undefined)?.[key], model);

class Awkward extends ViewObject {
  constructor(id: string) {
    super(id);
    this.data = { "a/b": 1, "x~y": 2 };
    this.addField("p/q", { type: "string" }, "slash");
    this.addField("t~u", { type: "string" }, "tilde");
  }
  static withField(name: string) {
    return new (class extends ViewObject {
      constructor() {
        super("bad");
        this.addField(name, {});
      }
    })();
  }
}

describe("generic form paths", () => {
  it("escape keys with / and ~ (JSON Pointer), so every binding finds its value", async () => {
    const hub = new ViewHub();
    hub.publish(new Awkward("awkward"));
    const { net, connect, frames } = setup(hub);
    const a = connect("a").client;
    await net.flush();
    const model = a.model("awkward");
    expect(model).toEqual({
      data: { "a/b": 1, "x~y": 2 },
      fields: { "p/q": "slash", "t~u": "tilde" },
      meta: { version: 1 },
    });
    expect(Object.keys(a.surface("awkward")?.profile?.policies ?? {})).toEqual([
      "/fields/p~1q",
      "/fields/t~0u",
    ]);
    const bound = (a.surface("awkward")?.components ?? []).flatMap((c) => {
      const b = (c.text ?? c.value) as { "@path"?: string } | undefined;
      return b?.["@path"] ? [b["@path"]] : [];
    });
    expect(bound).toEqual(["/data/a~1b", "/data/x~0y", "/fields/p~1q", "/fields/t~0u"]);
    expect(bound.map((p) => resolve(model, p))).toEqual([1, 2, "slash", "tilde"]);
    checkFrames(frames);
    expect(webCoreRefusals(frames)).toEqual([]);
  });

  it("a field needs a name", () => {
    expect(() => Awkward.withField("")).toThrow(/field name/);
  });
});

describe("ui helpers", () => {
  const raw = ["submit-label", "1st", "", "a b", "x.y/z", "naïve", "😀"];

  it("never emit an id web_core would refuse", () => {
    const components = raw.flatMap((id) => [
      ui.card(id, id),
      ui.column(id, [id, "ok"]),
      ui.row(id, [id]),
      ui.text(id, "t"),
      ui.notice(id, "/p"),
      ui.textField(id, "/p", "P", { type: "number", minimum: 0, maximum: 1 }),
      ...ui.button(id, "Go", "go"),
    ]);
    for (const id of idsOf(components)) expect(isValidUax31Identifier(id), id).toBe(true);
  });

  it("keep valid ids as they are", () => {
    for (const id of ["root", "submit", "submitLabel", "_x", "naïve"]) expect(ui.id(id)).toBe(id);
    expect(ui.button("submit", "Submit", "submit").map((c) => c.id)).toEqual([
      "submit",
      "submitLabel",
    ]);
  });

  it("an id such as submit-label makes web_core refuse the surface (why the helpers exist)", () => {
    const surfaceId = "s";
    const frame = (body: object) => ({ dir: "in" as const, clientId: "a", frame: body });
    const refusals = webCoreRefusals([
      frame({
        version: "1.0",
        createSurface: {
          surfaceId,
          catalogId: "https://statewalker.dev/a2ui/views/v1/catalog.json",
        },
      }),
      frame({
        version: "1.0",
        updateComponents: {
          surfaceId,
          components: [
            {
              id: "root",
              component: "Button",
              child: "submit-label",
              action: { event: { name: "go" } },
            },
            { id: "submit-label", component: "Text", text: "Go" },
          ],
        },
      }),
    ]);
    expect(refusals.length).toBeGreaterThan(0);
  });
});

describe("generic fallback form: required fields", () => {
  it("a required field's TextField carries a required check", () => {
    class Named extends ViewObject {
      constructor(id: string) {
        super(id);
        this.addField("name", { title: "Name", type: "string" }, "", "draft", { required: true });
      }
    }
    const hub = new ViewHub();
    hub.publish(new Named("n"));
    const form = genericFormFor(hub.get("n") as ViewObject);
    const field = form
      .components(hub.get("n") as ViewObject)
      .find((c) => c.component === "TextField");
    expect(field?.checks).toEqual([
      {
        condition: { "@call": "required", args: { value: { "@path": "/fields/name" } } },
        message: "Name is required",
      },
    ]);
  });
});
