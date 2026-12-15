import { describe, expect, it } from "vitest";
import { Form } from "./fixtures/form.js";
import { MapView } from "./fixtures/map-view.js";

describe("view objects", () => {
  it("declare fields with a schema, a label and a policy, and actions with a label", () => {
    const map = new MapView("m");
    expect(map.fields.view).toMatchObject({ name: "view", label: "View", policy: "continuous" });
    expect(map.fields.picked).toMatchObject({ label: "Picked point", policy: "versioned" });
    expect(map.value("picked")).toBeNull();
    const form = new Form("f");
    expect(form.fields.name).toMatchObject({ policy: "draft", value: "" });
    expect(form.fields.name?.schema).toEqual({ title: "Name", type: "string", maxLength: 60 });
    expect(form.actions.submit).toMatchObject({ name: "submit", label: "Submit", enabled: true });
  });

  it("are observable: notify reaches onUpdate listeners until they unsubscribe", () => {
    const form = new Form("f");
    let calls = 0;
    const off = form.onUpdate(() => calls++);
    form.title = "Changed";
    form.notify();
    off();
    form.notify();
    expect(calls).toBe(1);
  });
});
