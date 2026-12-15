// A form generated from a JSON Schema object: an input per property, bound under a base data
// path, with the field schema each input holds and the conversions of a value to and from it.
// Taken from statewalker-fsm's request surfaces (statewalker/statewalker-root#802), which keep
// only their request envelope. Inputs per property: a string enum is a ChoicePicker (its value a
// list of one string), a boolean a CheckBox, a string or a number a TextField with the schema's
// checks, an array of files a Button calling the profile's uploadFile on the property's path.

import { escapeKey } from "../a2ui/paths.js";
import type { A2uiComponent } from "../a2ui/profile.js";
import { ui } from "../a2ui/ui.js";
import type { FieldSchema } from "../objects/schema.js";

/** A scalar property of a form's schema. */
export interface FormValueProperty {
  type: "string" | "number" | "integer" | "boolean";
  title?: string;
  /** Shown as the input's placeholder. */
  description?: string;
  /** Strings only: the property is a choice of these. */
  enum?: string[];
  format?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  default?: unknown;
}

/** A property holding files: the uploads staged for it, as references (`{ upload }`). */
export interface FormFilesProperty {
  type: "array";
  title?: string;
  minItems?: number;
  maxItems?: number;
  items: { type: "object" };
}

/** A property of a form's schema. */
export type FormProperty = FormValueProperty | FormFilesProperty;

/** The JSON Schema object a form is generated from. */
export interface FormSchema {
  type: "object";
  properties: Record<string, FormProperty>;
  required?: string[];
  title?: string;
  description?: string;
}

export interface FormOptions {
  /** The data path the inputs are bound under (default: the root): a property's input binds
   * `<path>/<key>`, its key escaped. */
  path?: string;
  /** The prefix of each input's component id (default `input_`): `<prefix><key>`. */
  idPrefix?: string;
  /** Labels of enum values, by value (default: the value). */
  labels?: Record<string, string>;
  /** Text inputs are long text. */
  long?: boolean;
  /** The limits uploadFile checks before anything is sent, for a files property. */
  files?: { maxFiles?: number; maxSize?: number; accept?: string[] };
}

/** A generated form: its input ids in the schema's order (one per property, for a container's
 * children), and its components. */
export interface SchemaForm {
  ids: string[];
  components: A2uiComponent[];
}

/** The data path of a property's input under `path`. */
export const formInputPath = (path: string, key: string): string =>
  `${path === "/" ? "" : path}/${escapeKey(key)}`;

/** The inputs of `schema`'s properties, bound under `options.path`. */
export function formFromSchema(schema: FormSchema, options: FormOptions = {}): SchemaForm {
  const { path: base = "", idPrefix = "input_", labels = {}, long, files = {} } = options;
  const required = new Set(schema.required ?? []);
  const ids: string[] = [];
  const components: A2uiComponent[] = [];
  for (const [key, property] of Object.entries(schema.properties)) {
    const id = ui.id(`${idPrefix}${key}`);
    const path = formInputPath(base, key);
    const label = property.title ?? key;
    ids.push(id);
    if (property.type === "array") {
      components.push(
        ...ui.callButton(id, `Upload ${label.toLowerCase()}`, "uploadFile", {
          field: path,
          ...(files.maxFiles !== undefined ? { maxFiles: files.maxFiles } : {}),
          ...(files.maxSize !== undefined ? { maxSize: files.maxSize } : {}),
          ...(files.accept ? { accept: files.accept } : {}),
        }),
      );
    } else if (property.enum) {
      components.push(
        ui.choicePicker(
          id,
          path,
          label,
          property.enum.map((value) => ({ value, label: labels[value] ?? value })),
          { required: required.has(key) },
        ),
      );
    } else if (property.type === "boolean") {
      components.push(ui.checkBox(id, path, label));
    } else {
      components.push(
        ui.textField(id, path, label, inputSchema(property), {
          required: required.has(key),
          ...(long ? { long } : {}),
          ...(property.description ? { placeholder: property.description } : {}),
        }),
      );
    }
  }
  return { ids, components };
}

/** The field schema of what a property's input holds: a list for a choice or files, the
 * property's type and checks for the rest. */
export function inputSchema(property: FormProperty): FieldSchema {
  const title = property.title !== undefined ? { title: property.title } : {};
  if (property.type === "array" || property.enum) return { type: "array", ...title };
  const { type, minimum, maximum, minLength, maxLength } = property;
  return {
    type,
    ...title,
    ...(minimum !== undefined ? { minimum } : {}),
    ...(maximum !== undefined ? { maximum } : {}),
    ...(minLength !== undefined ? { minLength } : {}),
    ...(maxLength !== undefined ? { maxLength } : {}),
  };
}

/** A value as the input of its property holds it: a choice as a list of one, files as a list, a
 * boolean as a boolean, nothing as empty text. */
export function toInput(property: FormProperty, value: unknown): unknown {
  if (property.type === "array") return Array.isArray(value) ? value : [];
  if (property.enum) return value === undefined || value === null ? [] : [String(value)];
  if (property.type === "boolean") return value === true;
  return value === undefined || value === null ? "" : value;
}

/** An input's value as the property's: a choice's list as its item, a number input's text as a
 * number, staged uploads (`{ upload, name, size, type }`, as uploadFile gave them) as references
 * to them; an empty input is absent (undefined). */
export function fromInput(property: FormProperty, raw: unknown): unknown {
  if (raw === undefined || raw === null) return undefined;
  if (property.type === "array") {
    if (!Array.isArray(raw) || !raw.length) return undefined;
    return raw.map((f) =>
      typeof f === "string" ? { upload: f } : { upload: (f as { upload?: unknown })?.upload },
    );
  }
  if (property.enum) return Array.isArray(raw) ? raw[0] : raw === "" ? undefined : raw;
  if (property.type === "number" || property.type === "integer") {
    if (typeof raw === "number") return raw;
    if (typeof raw === "string" && raw.trim() !== "") {
      const n = Number(raw);
      return Number.isFinite(n) ? n : raw;
    }
    return undefined;
  }
  if (property.type === "boolean") return raw === true || raw === "true";
  return raw === "" ? undefined : raw;
}
