// Test fixture (ported from the views-a2ui prototype): a display-only object, data and no fields.

import { bind, defineViewType, ui, ViewObject } from "../../src/index.js";

export class Note extends ViewObject {
  override type = "Note";

  constructor(id: string, title = "Note", text = "") {
    super(id);
    this.title = title;
    this.data = { text };
  }
}

export const NoteType = defineViewType<Note>({
  type: "Note",
  create: (id) => new Note(id),
  a2ui: {
    fields: {},
    data: (n) => ({ text: n.data.text }),
    components: (n) => [
      ui.card("root", "body"),
      ui.column("body", ["title", "text"]),
      ui.text("title", `## ${n.title}`),
      ui.text("text", bind("/text"), { variant: "caption" }),
    ],
  },
});
