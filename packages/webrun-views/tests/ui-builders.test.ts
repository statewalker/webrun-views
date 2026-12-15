// statewalker-platform's core.a2ui builders (packages/core.a2ui/src/messages.ts) have one `ui`
// counterpart each (statewalker-root#803). Each fixture is the JSON core.a2ui's builder produces
// for the call in its title; the `ui` call reproduces it. Intended differences, stated where they
// apply: ids are UAX #31 identifiers (`go.label` → `goLabel`), a TextField carries its `checks`
// (none here), and a profile button's context carries `base` unless `base: false`.
import { describe, expect, it } from "vitest";
import { type A2uiComponent, type Bound, bind, ui } from "../src/index.js";

describe("the ui builders reproduce core.a2ui's", () => {
  it('text("t", bind("/title"))', () => {
    const core = { id: "t", component: "Text", text: { "@path": "/title" }, variant: "body" };
    expect(ui.text("t", bind("/title"), { variant: "body" })).toEqual(core);
  });

  it('text("h", "Title", "h2"): a Heading, an app component', () => {
    const core = { id: "h", component: "Heading", text: "Title", level: 2 };
    expect(ui.component("h", "Heading", { text: "Title", level: 2 })).toEqual(core);
  });

  it('column("c", ["a"]) and row("r", ["a", "b"])', () => {
    expect(ui.column("c", ["a"])).toEqual({ id: "c", component: "Column", children: ["a"] });
    const core = { id: "r", component: "Row", children: ["a", "b"], align: "center" };
    expect(ui.row("r", ["a", "b"], { align: "center" })).toEqual(core);
  });

  it('card("k", "body") and divider("d")', () => {
    expect(ui.card("k", "body")).toEqual({ id: "k", component: "Card", child: "body" });
    expect(ui.divider("d")).toEqual({ id: "d", component: "Divider" });
  });

  it('list("l", "item", "/items"): a column of one template per item', () => {
    const core = {
      id: "l",
      component: "Column",
      children: { componentId: "item", path: "/items" },
    };
    expect(ui.column("l", { componentId: "item", path: "/items" })).toEqual(core);
  });

  it('field("f", "Name", bind("/name")): a TextField, its checks added', () => {
    const core = {
      id: "f",
      component: "TextField",
      label: "Name",
      value: { "@path": "/name" },
      variant: "shortText",
    };
    expect(ui.textField("f", "/name", "Name", { type: "string" })).toEqual({ ...core, checks: [] });
  });

  it('image("i", bind("/url"))', () => {
    const core = { id: "i", component: "Image", url: { "@path": "/url" } };
    expect(ui.image("i", bind("/url"))).toEqual(core);
  });

  it('act("go", "Go", "open", { path: bind("/p") }, "borderless") and a command button', () => {
    // core.a2ui's `button(…, command, context)` is the same JSON with the command's id as name.
    const core = [
      {
        id: "go",
        component: "Button",
        child: "go.label",
        variant: "borderless",
        action: { event: { name: "open", context: { path: { "@path": "/p" } } } },
      },
      { id: "go.label", component: "Text", text: "Go", variant: "body" },
    ];
    const [button, label] = ui.button("go", "Go", "open", {
      variant: "borderless",
      context: { path: bind("/p") },
      base: false,
    });
    expect(button).toEqual({ ...core[0], child: "goLabel" });
    expect(label).toEqual({ id: "goLabel", component: "Text", text: "Go" });
  });

  it("a profile button sends the version it was pressed on as base", () => {
    const [button] = ui.button("go", "Go", "open", { context: { path: bind("/p") } });
    expect(button?.action).toEqual({
      event: {
        name: "open",
        context: { path: { "@path": "/p" }, base: { "@path": "/meta/version" } },
      },
    });
  });

  it("treeRow: an app component with an action", () => {
    const depth: Bound<number> = bind("/depth");
    const core = {
      id: "row",
      component: "TreeRow",
      label: "a",
      depth: { "@path": "/depth" },
      icon: "file",
      selected: false,
      action: { event: { name: "select", context: { path: "/a" } } },
    };
    const row: A2uiComponent = ui.component("row", "TreeRow", {
      label: "a",
      depth,
      icon: "file",
      selected: false,
      action: ui.action("select", { path: "/a" }),
    });
    expect(row).toEqual(core);
  });
});
