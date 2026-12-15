// statewalker-platform's core.a2ui builders (copied below as their output, ids made identifiers)
// have one `ui` counterpart each, producing the same A2UI 1.0 JSON (statewalker-root#803).
import { describe, expect, it } from "vitest";
import { type A2uiComponent, type Bound, bind, ui, VERSION_PATH } from "../src/index.js";

describe("the ui builders cover core.a2ui's", () => {
  it("text, with a variant", () => {
    expect(ui.text("t", bind("/title"), { variant: "caption" })).toEqual({
      id: "t",
      component: "Text",
      text: { "@path": "/title" },
      variant: "caption",
    });
  });

  it("row and column, with layout properties", () => {
    expect(ui.row("r", ["a", "b"], { align: "center" })).toEqual({
      id: "r",
      component: "Row",
      children: ["a", "b"],
      align: "center",
    });
    expect(ui.column("c", ["a"], { justify: "start" })).toEqual({
      id: "c",
      component: "Column",
      children: ["a"],
      justify: "start",
    });
  });

  it("list: a column of one template per item of an array", () => {
    expect(ui.column("l", { componentId: "item", path: "/items" })).toEqual({
      id: "l",
      component: "Column",
      children: { componentId: "item", path: "/items" },
    });
  });

  it("divider and image (A2UI 1.0 basic components)", () => {
    expect(ui.divider("d")).toEqual({ id: "d", component: "Divider" });
    expect(ui.image("i", bind("/url"))).toEqual({
      id: "i",
      component: "Image",
      url: { "@path": "/url" },
    });
  });

  it("act: a button running an action with its context and a variant", () => {
    const [button, label] = ui.button("go", "Go", "open", {
      variant: "borderless",
      context: { path: bind("/path") },
    });
    expect(button).toEqual({
      id: "go",
      component: "Button",
      child: "goLabel",
      variant: "borderless",
      action: {
        event: {
          name: "open",
          context: { path: { "@path": "/path" }, base: { "@path": VERSION_PATH } },
        },
      },
    });
    expect(label).toEqual({ id: "goLabel", component: "Text", text: "Go" });
  });

  it("an app component (TreeRow, Heading) by type", () => {
    const depth: Bound<number> = bind("/depth");
    const row: A2uiComponent = ui.component("row", "TreeRow", { label: "a", depth });
    expect(row).toEqual({
      id: "row",
      component: "TreeRow",
      label: "a",
      depth: { "@path": "/depth" },
    });
  });
});
