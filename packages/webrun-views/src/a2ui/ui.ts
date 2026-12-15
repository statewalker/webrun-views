// Builders of A2UI 1.0 basic-catalog components. Every id they emit, their own and the ids they
// refer to, goes through `ui.id`, so it is a UAX #31 identifier: web_core refuses a whole surface
// over one other id.

import type { FieldSchema } from "../objects/schema.js";
import {
  type A2uiComponent,
  type Bound,
  type ButtonVariant,
  bind,
  type DataBinding,
  type FunctionCall,
  PROFILE_KEY,
  VERSION_PATH,
} from "./profile.js";

type Props = Record<string, unknown>;

const ID_START = /^[\p{XID_Start}_]$/u;
const ID_CONTINUE = /^\p{XID_Continue}$/u;

/** `raw` as a UAX #31 identifier: each other character becomes `_`, and `_` goes first when
 * the first character cannot start one. A valid identifier is returned unchanged. */
function id(raw: string): string {
  const chars = Array.from(raw, (ch) => (ID_CONTINUE.test(ch) ? ch : "_"));
  const first = chars[0];
  if (first === undefined || !ID_START.test(first)) chars.unshift("_");
  return chars.join("");
}

const c = (componentId: string, component: string, props: Props): A2uiComponent => ({
  id: id(componentId),
  component,
  ...props,
});

/** A container's children: component ids, or a template drawn once per item of the array at
 * `path` (its bindings relative to the item). */
export type Children = string[] | { componentId: string; path: string };

const children = (list: Children) =>
  Array.isArray(list) ? list.map(id) : { ...list, componentId: id(list.componentId) };

export const ui = {
  id,
  /** Any component by type, an app's own included (a TreeRow, a map). */
  component: (componentId: string, type: string, props: Props = {}) => c(componentId, type, props),
  card: (cardId: string, child: string) => c(cardId, "Card", { child: id(child) }),
  /** A Column; `props` are its layout (`align`, `justify`). */
  column: (columnId: string, list: Children, props: Props = {}) =>
    c(columnId, "Column", { children: children(list), ...props }),
  /** A Row; `props` are its layout (`align`, `justify`). */
  row: (rowId: string, list: Children, props: Props = {}) =>
    c(rowId, "Row", { children: children(list), ...props }),
  divider: (dividerId: string) => c(dividerId, "Divider", {}),
  image: (imageId: string, url: Bound<string>, props: Props = {}) =>
    c(imageId, "Image", { url, ...props }),
  /** Text is Markdown in A2UI 1.0 (headings with `##`). */
  text: (textId: string, text: string | DataBinding | FunctionCall, props: Props = {}) =>
    c(textId, "Text", { text, ...props }),
  /** A caption renderers show as a notice line (an error tone in the component's metadata). */
  notice: (noticeId: string, path: string) =>
    c(noticeId, "Text", {
      text: bind(path),
      variant: "caption",
      metadata: { extensions: { [PROFILE_KEY]: { tone: "error" } } },
    }),
  /** A TextField bound to a field's path, the field's schema turned into A2UI `checks`. */
  textField: (
    fieldId: string,
    path: string,
    label: string,
    schema: FieldSchema,
    opts: { required?: boolean; long?: boolean; placeholder?: string } = {},
  ) =>
    c(fieldId, "TextField", {
      label,
      value: bind(path),
      variant: opts.long
        ? "longText"
        : schema.type === "number" || schema.type === "integer"
          ? "number"
          : "shortText",
      ...(opts.placeholder ? { placeholder: opts.placeholder } : {}),
      checks: checksFor(path, label, schema, opts.required),
    }),
  /** A ChoicePicker bound to a field holding a list of strings (A2UI 1.0's value of a choice):
   * one of the options (a list of one), or several with `multiple`. */
  choicePicker: (
    pickerId: string,
    path: string,
    label: string,
    options: Array<{ value: string; label?: string }>,
    opts: { multiple?: boolean; required?: boolean } = {},
  ) =>
    c(pickerId, "ChoicePicker", {
      label,
      variant: opts.multiple ? "multipleSelection" : "mutuallyExclusive",
      options: options.map((o) => ({ label: o.label ?? o.value, value: o.value })),
      value: bind(path),
      ...(opts.required
        ? {
            checks: [
              {
                condition: { "@call": "required", args: { value: bind(path) } },
                message: `${label} is required`,
              },
            ],
          }
        : {}),
    }),
  /** A CheckBox bound to a boolean field. */
  checkBox: (boxId: string, path: string, label: string) =>
    c(boxId, "CheckBox", { label, value: bind(path) }),
  /** An A2UI action running `event` with `context` (an app component's `action`). */
  action: (event: string, context: Props = {}) => ({ event: { name: event, context } }),
  /** A Button and its label (two components); its event carries `context` and, unless `base` is
   * false, the object version it was pressed on, as `base` (a view object's action checks it). */
  button: (
    buttonId: string,
    label: Bound<string>,
    event: string,
    opts: { primary?: boolean; variant?: ButtonVariant; context?: Props; base?: boolean } = {},
  ) => {
    const labelId = id(`${id(buttonId)}Label`);
    const context =
      opts.base === false ? { ...opts.context } : { ...opts.context, base: bind(VERSION_PATH) };
    return [
      c(buttonId, "Button", {
        child: labelId,
        variant: opts.variant ?? (opts.primary ? "primary" : "default"),
        action: ui.action(event, context),
      }),
      c(labelId, "Text", { text: label }),
    ];
  },
  /** A Button whose action calls one of the profile's client functions (`openFile`,
   * `uploadFile`) with `args`, and its label (two components). */
  callButton: (buttonId: string, label: string, call: string, args: Props) => {
    const labelId = id(`${id(buttonId)}Label`);
    return [
      c(buttonId, "Button", { child: labelId, action: { functionCall: { call, args } } }),
      c(labelId, "Text", { text: label }),
    ];
  },
};

/** A field's schema as A2UI 1.0 checks (`required`, `numeric`, `length`): what a renderer shows
 * as validation, and what an agent reads as the field's schema. */
function checksFor(path: string, label: string, schema: FieldSchema, required?: boolean): Props[] {
  const value = bind(path);
  const checks: Props[] = [];
  if (required) {
    checks.push({
      condition: { "@call": "required", args: { value } },
      message: `${label} is required`,
    });
  }
  if (schema.type === "number" || schema.type === "integer") {
    const { minimum: min, maximum: max } = schema;
    if (min !== undefined || max !== undefined) {
      checks.push({
        condition: {
          "@call": "numeric",
          args: {
            value,
            ...(min !== undefined ? { min } : {}),
            ...(max !== undefined ? { max } : {}),
          },
        },
        message:
          min === undefined
            ? `${label} must be a number up to ${max}`
            : max === undefined
              ? `${label} must be a number from ${min}`
              : `${label} must be a number from ${min} to ${max}`,
      });
    }
  }
  if (schema.type === "string" && (schema.minLength || schema.maxLength)) {
    const { minLength: min, maxLength: max } = schema;
    checks.push({
      condition: {
        "@call": "length",
        args: { value, ...(min ? { min } : {}), ...(max ? { max } : {}) },
      },
      message: !min
        ? `${label} must be at most ${max} characters`
        : !max
          ? `${label} must be at least ${min} characters`
          : `${label} must be ${min} to ${max} characters`,
    });
  }
  return checks;
}
