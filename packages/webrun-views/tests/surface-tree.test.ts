import { describe, expect, it } from "vitest";
import { evaluateCheck, resolveSurface, type SurfaceNode, ui, walkTree } from "../src/index.js";
import { FORM_ID, startedHub } from "./fixtures/app.js";
import { setup } from "./support.js";

const byId = (root: SurfaceNode | undefined, id: string) =>
  [...walkTree(root)].find((n) => n.id === id);

describe("resolveSurface (DOM-free)", () => {
  it("resolves the component tree from the root, bindings read from the data model", () => {
    const root = resolveSurface({
      components: [
        ui.card("root", "body"),
        ui.column("body", ["title", "name", "missing", "save"]),
        ui.text("title", "## Hello"),
        ui.textField("name", "/name", "Name", { type: "string", maxLength: 3 }, { required: true }),
        ...ui.button("save", "Save", "store", { primary: true }),
      ],
      dataModel: { name: "Zurich", meta: { version: 7 } },
    });
    expect(root?.component).toBe("Card");
    expect([...walkTree(root)].map((n) => n.id)).toEqual([
      "root",
      "body",
      "title",
      "name",
      "save",
      "saveLabel",
    ]);
    expect(byId(root, "title")?.props.text).toBe("## Hello");
    const name = byId(root, "name");
    expect(name?.props).toMatchObject({ label: "Name", value: "Zurich", variant: "shortText" });
    expect(name?.paths).toEqual({ value: "/name" });
    expect(name?.checks).toEqual([
      { call: "required", args: { value: "Zurich" }, valid: true, message: "Name is required" },
      {
        call: "length",
        args: { value: "Zurich", max: 3 },
        valid: false,
        message: "Name must be at most 3 characters",
      },
    ]);
    expect(name?.problems).toEqual(["Name must be at most 3 characters"]);
    const save = byId(root, "save");
    expect(save?.action).toEqual({ name: "store", context: { base: 7 } });
    expect(save?.props.variant).toBe("primary");
  });

  it("resolves formatString and keeps the profile's component hints", () => {
    const root = resolveSurface({
      components: [
        ui.column("root", ["line", "status"]),
        ui.text("line", {
          "@call": "formatString",
          args: { value: "at \u0024{/lat}, \u0024{/lng}!" },
        }),
        ui.notice("status", "/meta/actions/submit/error"),
      ],
      dataModel: { lat: 1.5, lng: 2, meta: { actions: { submit: { error: "stale" } } } },
    });
    expect(byId(root, "line")?.props.text).toBe("at 1.5, 2!");
    expect(byId(root, "status")?.props.text).toBe("stale");
    expect(byId(root, "status")?.hints).toEqual({ tone: "error" });
  });

  it("no root, or a cycle, resolves without failing", () => {
    expect(resolveSurface({ components: [], dataModel: {} })).toBeUndefined();
    const root = resolveSurface({
      components: [ui.card("root", "loop"), ui.card("loop", "root")],
      dataModel: {},
    });
    expect([...walkTree(root)].map((n) => n.id)).toEqual(["root", "loop"]);
  });

  it("resolves a client stub's surface, its pending writes shown", async () => {
    const { net, connect } = setup(startedHub());
    const { client } = connect("a");
    await net.flush();
    void client.write(FORM_ID, "/lat", "120");
    const surface = client.surface(FORM_ID);
    if (!surface) throw new Error("no form");
    const lat = byId(resolveSurface(surface), "lat");
    expect(lat?.props.value).toBe("120");
    expect(lat?.problems).toEqual(["Latitude must be a number from -90 to 90"]);
  });
});

describe("evaluateCheck: the profile's checks, as web_core evaluates them", () => {
  it("required: not absent, null, empty text or an empty list", () => {
    for (const value of [undefined, null, "", []]) {
      expect(evaluateCheck("required", { value })).toBe(false);
    }
    for (const value of ["a", 0, false, [1]])
      expect(evaluateCheck("required", { value })).toBe(true);
  });

  it("numeric: a number (or text that reads as one) within min and max", () => {
    expect(evaluateCheck("numeric", { value: 10, min: 5, max: 15 })).toBe(true);
    expect(evaluateCheck("numeric", { value: "48.", min: -90, max: 90 })).toBe(true);
    expect(evaluateCheck("numeric", { value: 3, min: 5 })).toBe(false);
    expect(evaluateCheck("numeric", { value: 16, max: 15 })).toBe(false);
    expect(evaluateCheck("numeric", { value: "north" })).toBe(false);
  });

  it("length: text or a list within min and max", () => {
    expect(evaluateCheck("length", { value: "abc", min: 2 })).toBe(true);
    expect(evaluateCheck("length", { value: "abc", max: 2 })).toBe(false);
    expect(evaluateCheck("length", { value: [1], min: 2 })).toBe(false);
  });

  it("an unknown check is undefined", () => {
    expect(evaluateCheck("email", { value: "x" })).toBeUndefined();
  });
});
