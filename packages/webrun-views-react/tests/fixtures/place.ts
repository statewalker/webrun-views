// Test fixture: a place to describe. `name` is a required draft, `owner` is written by the app only
// (read-only for every subscriber), and Submit (checked against every field's schema) replaces the
// form by a note.

import { bind, defineViewType, ui, ViewHub, ViewObject } from "@statewalker/webrun-views";

export class Place extends ViewObject {
  override type = "Place";

  constructor(id: string) {
    super(id);
    this.title = "Describe a place";
    this.addField("name", { title: "Name", type: "string", maxLength: 60 }, "", "draft", {
      required: true,
    });
    this.addField("owner", { title: "Owner", type: "string" }, "app");
    this.addAction("submit", "Submit", true, { submit: true });
  }
}

export const PlaceType = defineViewType<Place>({
  type: "Place",
  create: (id) => new Place(id),
  a2ui: {
    fields: { "/name": "name", "/owner": "owner" },
    components: (place) => [
      ui.card("root", "body"),
      ui.column("body", ["title", "name", "owner", "submit", "submitStatus"]),
      ui.text("title", `## ${place.title}`),
      ui.textField("name", "/name", "Name", place.fields.name?.schema ?? {}, { required: true }),
      ui.textField("owner", "/owner", "Owner", place.fields.owner?.schema ?? {}),
      ...ui.button("submit", "Submit", "submit", { primary: true }),
      ui.notice("submitStatus", "/meta/actions/submit/error"),
    ],
  },
});

export class Note extends ViewObject {
  override type = "Note";
  constructor(id: string, text: string) {
    super(id);
    this.data = { text };
  }
}

export const NoteType = defineViewType<Note>({
  type: "Note",
  create: (id) => new Note(id, ""),
  a2ui: {
    fields: {},
    data: (note) => ({ text: note.data.text }),
    components: () => [ui.card("root", "text"), ui.text("text", bind("/text"))],
  },
});

/** A hub serving places and notes: `owner` is read-only for subscribers, `name` too while
 * `lock.name` is set (the surface is not re-sent when it changes), and a submit replaces the place
 * by a note naming it. */
export function placeHub(lock: { name?: boolean } = {}): ViewHub {
  const canWrite = (field: string) => field !== "owner" && !(field === "name" && lock.name);
  const hub = new ViewHub(
    { Place: PlaceType, Note: NoteType },
    { access: { canWrite: (_client, _object, field) => canWrite(field) } },
  );
  hub.handle("Place", "submit", ({ object, by }) => {
    hub.remove(object.id);
    hub.publish(new Note(`note-${object.id}`, `${object.value("name")} by ${by}`));
    return undefined;
  });
  return hub;
}
