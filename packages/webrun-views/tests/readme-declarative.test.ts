// The README's declarative example, compiled by the typecheck and run here (tests/readme.test.ts
// checks that the README shows the region verbatim).

// #region readme
import { serve, ui } from "@statewalker/webrun-views";
import { type DeclarativeType, DeclarativeViews } from "@statewalker/webrun-views/declarative";
import { expect, it } from "vitest";

// The host's context: what `load` and the actions read and write resources with.
interface Files {
  read(uri: string): Promise<string>;
  write(uri: string, text: string): Promise<void>;
}

const Editor: DeclarativeType<Files> = {
  type: "editor",
  fields: ["text"], // subscribers write these (drafts)
  data: ["title"], // only the app writes these
  async load(view, files) {
    view.data.title = view.params.uri;
    view.fields.text = await files.read(view.params.uri);
  },
  components: () => [
    ui.column("root", ["title", "text"]),
    ui.text("title", { "@path": "/title" }),
    ui.textField("text", "/text", "Text", { type: "string" }, { long: true }),
  ],
  actions: {
    save: ({ object, context }) => context.write(object.params.uri, object.fields.text),
  },
  watches: (view, uri) => uri === view.params.uri, // reloaded by `resourceChanged(uri)`
  autosave: "save", // runs once a subscriber's typing pauses
};

const store = new Map([["notes/a.md", "# A"]]);
const files: Files = {
  read: async (uri) => store.get(uri) ?? "",
  write: async (uri, text) => void store.set(uri, text),
};
const views = new DeclarativeViews({
  types: (type) => (type === "editor" ? Editor : undefined),
  context: files,
});
await views.open({ id: "a", type: "editor", params: { uri: "notes/a.md" } });
const { port1 } = new MessageChannel();
serve(views.hub, port1); // a ViewHub like any other
const saved = views.snapshot(); // [{ id: "a", type: "editor", params, fields: {} }]: store it,
// and `views.restore(saved)` reopens the objects after a restart
// #endregion

it("runs the README's declarative example", async () => {
  expect(views.get("a")?.fields.text).toBe("# A");
  expect(saved).toEqual([{ id: "a", type: "editor", params: { uri: "notes/a.md" }, fields: {} }]);
  store.set("notes/a.md", "# B");
  await views.resourceChanged("notes/a.md");
  expect(views.get("a")?.data.title).toBe("notes/a.md");
  expect(views.get("a")?.fields.text).toBe("# B");
  port1.close();
});
