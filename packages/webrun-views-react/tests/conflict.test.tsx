// An editor's conflict (statewalker-root#906): drawn only while there is one, its message and
// "Keep mine" / "Take theirs" buttons, which settle it.
import { ui } from "@statewalker/webrun-views";
import {
  conflictBanner,
  type DeclarativeType,
  DeclarativeViews,
} from "@statewalker/webrun-views/declarative";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createRegistry, SurfaceMirror, ViewsSurfaces } from "../src/index.js";
import { setup } from "./support.js";

afterEach(cleanup);

const files = new Map<string, string>();
const Editor: DeclarativeType<null> = {
  type: "ed",
  fields: ["text"],
  data: [],
  load: async (v) => {
    v.fields.text = files.get("f");
  },
  components: () => [
    ui.column("root", ["conflict", "body"]),
    ...conflictBanner("conflict"),
    ui.textField("body", "/text", "Text", { type: "string" }, { long: true }),
  ],
  actions: { save: async ({ object }) => void files.set("f", String(object.fields.text)) },
  watches: (_v, uri) => uri === "f",
  autosave: "save",
};

async function conflicted() {
  files.set("f", "v1");
  const views = new DeclarativeViews<null>({
    types: (t) => (t === "ed" ? Editor : undefined),
    context: null,
    autosaveMs: 60_000,
  });
  await views.open({ id: "e", type: "ed" });
  const env = setup(views.hub);
  const tab = env.connect("tab");
  render(<ViewsSurfaces mirror={new SurfaceMirror(tab.client, createRegistry())} />);
  await env.settle();
  expect(screen.queryByRole("button", { name: "Keep mine" })).toBeNull();
  views.hub.write({ id: "e", field: "text", value: "mine", by: "tab" });
  files.set("f", "theirs");
  await views.resourceChanged("f");
  await env.settle();
  return { views, settle: env.settle };
}

describe("conflictBanner", () => {
  it("shows the conflict and keeps mine", async () => {
    const { views, settle } = await conflicted();
    expect(screen.getByText(/Changed elsewhere/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep mine" }));
    await settle();
    await settle();
    expect(files.get("f")).toBe("mine");
    expect(views.get("e")?.fields.text).toBe("mine");
    expect(screen.queryByRole("button", { name: "Keep mine" })).toBeNull();
  });

  it("takes theirs", async () => {
    const { views, settle } = await conflicted();
    fireEvent.click(screen.getByRole("button", { name: "Take theirs" }));
    await settle();
    await settle();
    expect(files.get("f")).toBe("theirs");
    expect(views.get("e")?.fields.text).toBe("theirs");
    expect(screen.queryByRole("button", { name: "Take theirs" })).toBeNull();
  });
});
