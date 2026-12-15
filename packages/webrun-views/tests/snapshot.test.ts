import { describe, expect, it, vi } from "vitest";
import { defineViewType, Field, ViewHub, ViewObject } from "../src/index.js";
import { FORM_ID, MAP_ID, startedHub, viewTypes } from "./fixtures/app.js";
import { Form, FormType } from "./fixtures/form.js";
import type { MapView } from "./fixtures/map-view.js";

describe("ViewObject.toJSON / fromJSON", () => {
  it("round-trips fields (values included) and actions as plain JSON", () => {
    const form = new Form("f");
    Object.assign(form.fields.name ?? {}, { value: "Zurich" });
    Object.assign(form.actions.submit ?? {}, { enabled: false });
    const json = JSON.parse(JSON.stringify(form));
    expect(json.fields.name).toEqual({
      name: "name",
      label: "Name",
      schema: { title: "Name", type: "string", maxLength: 60 },
      policy: "draft",
      required: true,
      value: "Zurich",
    });
    expect(json.actions.submit).toEqual({
      name: "submit",
      label: "Submit",
      enabled: false,
      submit: true,
    });
    const copy = new Form("f").fromJSON(json);
    expect(copy.fields.name).toBeInstanceOf(Field);
    expect(copy.value("name")).toBe("Zurich");
    expect(copy.actions.submit?.enabled).toBe(false);
    expect(copy.toJSON()).toEqual(form.toJSON());
  });

  it("keeps the fields a snapshot does not name; adds the ones it does; notifies once", () => {
    const form = new Form("f");
    const listener = vi.fn();
    form.onUpdate(listener);
    form.fromJSON({ title: "Old", fields: { extra: { label: "Extra", value: 1 } } });
    expect(form.title).toBe("Old");
    expect(form.value("name")).toBe("");
    expect(form.fields.extra).toMatchObject({ name: "extra", label: "Extra", value: 1 });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("ViewHub.serialize / restore", () => {
  it("restores every object with its view type's create: drafts, data, versions, the seq", () => {
    const hub = startedHub();
    hub.write({ id: FORM_ID, field: "name", value: "48.", by: "a" });
    hub.write({ id: MAP_ID, field: "picked", value: { lat: 1, lng: 2 }, by: "a" });
    const create = vi.spyOn(FormType, "create");
    const restored = ViewHub.restore(hub.serialize(), viewTypes);
    expect(create).toHaveBeenCalledWith(FORM_ID);
    create.mockRestore();
    expect(restored.seq).toBe(hub.seq);
    expect(restored.list().map((o) => o.id)).toEqual([MAP_ID, FORM_ID]);
    const form = restored.get(FORM_ID);
    expect(form).toBeInstanceOf(Form);
    expect(form?.value("name")).toBe("48.");
    expect(form?.version).toBe(hub.get(FORM_ID)?.version);
    expect((restored.get(MAP_ID) as MapView).data).toEqual(hub.get(MAP_ID)?.data);
    expect(restored.get(MAP_ID)?.value("picked")).toEqual({ lat: 1, lng: 2 });
    expect(restored.serialize()).toBe(hub.serialize());
  });

  it("an object of a type not given restores as a plain ViewObject with its fields", () => {
    const hub = startedHub();
    const restored = ViewHub.restore(hub.serialize(), {});
    const form = restored.get(FORM_ID);
    expect(form?.constructor).toBe(ViewObject);
    expect(form?.type).toBe("Form");
    expect(Object.keys(form?.fields ?? {})).toEqual(["name", "description", "lat", "lng"]);
    expect(restored.write({ id: FORM_ID, field: "name", value: "x", by: "a" })).toMatchObject({
      accepted: true,
    });
  });

  it("passes the options (the access policy) to the restored hub", () => {
    const restored = ViewHub.restore(startedHub().serialize(), viewTypes, {
      access: { canSee: () => false },
    });
    expect(restored.write({ id: FORM_ID, field: "name", value: "x", by: "a" })).toMatchObject({
      refusal: "gone",
    });
  });

  it("names its format and format version; an unknown version throws and builds nothing", () => {
    const text = startedHub().serialize();
    const snapshot = JSON.parse(text);
    expect(snapshot).toMatchObject({ format: "statewalker.webrun-views.hub", formatVersion: 1 });
    const create = vi.fn((id: string) => new Form(id));
    const types = { Form: defineViewType<Form>({ ...FormType, create }) };
    expect(() => ViewHub.restore(JSON.stringify({ ...snapshot, formatVersion: 2 }), types)).toThrow(
      "hub snapshot: unknown format version 2 (this hub reads version 1)",
    );
    expect(() => ViewHub.restore(JSON.stringify({ ...snapshot, format: "x" }), types)).toThrow(
      /unknown format "x"/,
    );
    expect(() => ViewHub.restore("{", types)).toThrow(/not JSON/);
    expect(() => ViewHub.restore(JSON.stringify({ ...snapshot, log: undefined }), types)).toThrow(
      /malformed/,
    );
    expect(create).not.toHaveBeenCalled();
  });
});
