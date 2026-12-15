// A form generated from a JSON Schema object (statewalker/statewalker-root#802): an input per
// property, bound under a base data path, with the field schema its input holds and the value
// conversions both ways. Ported from statewalker-fsm's request surfaces
// (fsm.process/src/views/surfaces.ts), which keep only their request envelope.
import { describe, expect, it } from "vitest";
import {
  type FormProperty,
  type FormSchema,
  formFromSchema,
  fromInput,
  inputSchema,
  toInput,
  ui,
} from "../src/index.js";

const byId = (components: { id: string }[]) => new Map(components.map((c) => [c.id, c]));

const schema: FormSchema = {
  type: "object",
  properties: {
    color: { type: "string", title: "Color", enum: ["red", "green"] },
    agree: { type: "boolean", title: "I agree" },
    count: { type: "integer", title: "Count", minimum: 1, maximum: 5 },
    name: { type: "string", title: "Name", description: "Your name", maxLength: 20 },
    "a/b": { type: "string" },
    files: { type: "array", title: "Files", minItems: 1, items: { type: "object" } },
  },
  required: ["color", "name"],
};

describe("formFromSchema", () => {
  const form = formFromSchema(schema, {
    path: "/draft",
    labels: { red: "Red" },
    files: { maxFiles: 2, maxSize: 1000, accept: ["application/pdf"] },
  });
  const c = byId(form.components);

  it("lists an input id per property, in the schema's order", () => {
    expect(form.ids).toEqual([
      "input_color",
      "input_agree",
      "input_count",
      "input_name",
      "input_a_b",
      "input_files",
    ]);
    expect(form.ids.every((id) => c.has(id))).toBe(true);
  });

  it("a string enum is a ChoicePicker of one, labelled, required when the schema says", () => {
    expect(c.get("input_color")).toMatchObject({
      component: "ChoicePicker",
      label: "Color",
      variant: "mutuallyExclusive",
      options: [
        { label: "Red", value: "red" },
        { label: "green", value: "green" },
      ],
      value: { "@path": "/draft/color" },
      checks: [{ message: "Color is required" }],
    });
  });

  it("a boolean is a CheckBox; a number or a string a TextField with the schema's checks", () => {
    expect(c.get("input_agree")).toMatchObject({
      component: "CheckBox",
      value: { "@path": "/draft/agree" },
    });
    expect(c.get("input_count")).toMatchObject({
      component: "TextField",
      variant: "number",
      checks: [{ condition: { "@call": "numeric", args: { min: 1, max: 5 } } }],
    });
    expect(c.get("input_name")).toMatchObject({
      component: "TextField",
      variant: "shortText",
      placeholder: "Your name",
      checks: [{ message: "Name is required" }, { condition: { "@call": "length" } }],
    });
  });

  it("escapes a key in its data path and makes an identifier of it", () => {
    expect(c.get("input_a_b")).toMatchObject({ value: { "@path": "/draft/a~1b" } });
  });

  it("an array of files is a Button calling uploadFile on its path, with the limits", () => {
    expect(c.get("input_files")).toMatchObject({
      component: "Button",
      child: "input_filesLabel",
      action: {
        functionCall: {
          call: "uploadFile",
          args: { field: "/draft/files", maxFiles: 2, maxSize: 1000, accept: ["application/pdf"] },
        },
      },
    });
    expect(c.get("input_filesLabel")).toMatchObject({ text: "Upload files" });
  });

  it("long text, another id prefix, and the root path", () => {
    const f = formFromSchema(
      { type: "object", properties: { text: { type: "string", title: "Document" } } },
      { long: true, idPrefix: "f_" },
    );
    expect(f.components[0]).toMatchObject({
      id: "f_text",
      variant: "longText",
      value: { "@path": "/text" },
    });
  });
});

describe("an input's value", () => {
  const p = schema.properties as Record<
    "color" | "agree" | "count" | "name" | "files",
    FormProperty
  >;

  it("the field schema its input holds", () => {
    expect(inputSchema(p.color)).toEqual({ type: "array", title: "Color" });
    expect(inputSchema(p.files)).toEqual({ type: "array", title: "Files" });
    expect(inputSchema(p.count)).toEqual({
      type: "integer",
      title: "Count",
      minimum: 1,
      maximum: 5,
    });
    expect(inputSchema(p.name)).toEqual({ type: "string", title: "Name", maxLength: 20 });
  });

  it("toInput: a choice as a list of one, a boolean as a boolean, nothing as empty text", () => {
    expect(toInput(p.color, "red")).toEqual(["red"]);
    expect(toInput(p.color, undefined)).toEqual([]);
    expect(toInput(p.agree, undefined)).toBe(false);
    expect(toInput(p.name, null)).toBe("");
    expect(toInput(p.count, 3)).toBe(3);
    expect(toInput(p.files, undefined)).toEqual([]);
  });

  it("fromInput: a list's item, a number's text as a number, an empty input absent", () => {
    expect(fromInput(p.color, ["green"])).toBe("green");
    expect(fromInput(p.color, "")).toBeUndefined();
    expect(fromInput(p.count, "4")).toBe(4);
    expect(fromInput(p.count, "4x")).toBe("4x");
    expect(fromInput(p.count, " ")).toBeUndefined();
    expect(fromInput(p.agree, "true")).toBe(true);
    expect(fromInput(p.name, "")).toBeUndefined();
    expect(fromInput(p.name, undefined)).toBeUndefined();
  });

  it("fromInput: staged uploads become references to them", () => {
    const staged = [{ upload: "u1", name: "a.pdf", size: 3, type: "application/pdf" }, "u2"];
    expect(fromInput(p.files, staged)).toEqual([{ upload: "u1" }, { upload: "u2" }]);
    expect(fromInput(p.files, [])).toBeUndefined();
  });
});

describe("ui.callButton", () => {
  it("a Button whose action calls a client function, and its label", () => {
    const [button, label] = ui.callButton("open 1", "Open", "openFile", { uri: "run:a" });
    expect(button).toEqual({
      id: "open_1",
      component: "Button",
      child: "open_1Label",
      action: { functionCall: { call: "openFile", args: { uri: "run:a" } } },
    });
    expect(label).toEqual({ id: "open_1Label", component: "Text", text: "Open" });
  });
});
