// The basic components: Card, Column, Row, Divider, Image, Text (Markdown-lite, a notice tone), TextField,
// ChoicePicker, CheckBox and Button, rendered from A2UI 1.0's basic catalog with shadcn/ui on
// Tailwind (src/ui, added with the shadcn CLI), as the FSM debugger draws them. Forms compose
// Field and FieldSet.

import { ResolvedBinding } from "@a2ui/web_core";
import { type ActionStatus, actionStatusPath, type JsonObject } from "@statewalker/webrun-views";
import { CircleAlertIcon } from "lucide-react";
import {
  createContext,
  createElement,
  Fragment,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useState,
} from "react";
import { A2uiNode, childNodes, SurfaceCtx, useClientChanges, useOutcomes } from "./node.js";
import { type ComponentMap, type ComponentProps, ComponentRegistry } from "./registry.js";
import { Alert, AlertDescription } from "./ui/alert.js";
import { Button as UiButton } from "./ui/button.js";
import { CardContent, Card as UiCard } from "./ui/card.js";
import { Checkbox } from "./ui/checkbox.js";
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "./ui/field.js";
import { Input } from "./ui/input.js";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group.js";
import { Separator } from "./ui/separator.js";
import { Spinner } from "./ui/spinner.js";
import { Textarea } from "./ui/textarea.js";
import { cn } from "./ui/utils.js";

const str = (v: unknown) =>
  v === undefined || v === null ? "" : typeof v === "string" ? v : String(v);

/** Markdown-lite: a `#` heading line, `**bold**`, nothing else (text stays text). */
function markdown(text: string): ReactNode {
  const lines = text.split("\n").map((line) => {
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    const parts = (h ? (h[2] ?? "") : line).split(/\*\*(.*?)\*\*/g);
    const inline = parts.map((p, j) => (j % 2 ? createElement("b", null, p) : p));
    return createElement(h ? "h3" : "div", h ? { className: "font-semibold" } : null, ...inline);
  });
  return createElement(Fragment, null, ...lines);
}

function Text({ props, hints }: ComponentProps) {
  const t = str(props.text);
  if (!t) return null;
  // An error notice is a callout: an Alert (its role is alert).
  if (hints.tone === "error") {
    return (
      <Alert variant="destructive">
        <CircleAlertIcon />
        <AlertDescription className="whitespace-pre-wrap">{markdown(t)}</AlertDescription>
      </Alert>
    );
  }
  const caption = props.variant === "caption";
  return (
    <div
      className={cn("whitespace-pre-wrap", caption && "text-xs text-muted-foreground")}
      data-variant={str(props.variant) || undefined}
    >
      {markdown(t)}
    </div>
  );
}

function TextField({ props, write, pathOf, client, surfaceId, readOnly }: ComponentProps) {
  useClientChanges(client, surfaceId);
  const id = useId();
  const variant = props.variant;
  const value = str(props.value);
  const path = pathOf("value");
  const pending = path ? client.hasPending(surfaceId, path) : false;
  const errors = (props.validationErrors as string[] | undefined) ?? [];
  const onText = (t: string) => {
    // a number field writes a number when the text reads back as the same number
    const n = Number(t.trim());
    void write("value", variant === "number" && t.trim() !== "" && String(n) === t.trim() ? n : t);
  };
  const required = ((props.checks as Array<{ condition?: { "@call"?: string } }>) ?? []).some(
    (c) => c.condition?.["@call"] === "required",
  );
  const invalid = value !== "" && errors.length > 0;
  const common = {
    id,
    value,
    disabled: readOnly || !path,
    "aria-invalid": invalid || undefined,
    "data-pending": pending || undefined,
    placeholder: str(props.placeholder) || undefined,
  };
  return (
    <Field
      data-invalid={invalid || undefined}
      data-disabled={common.disabled || undefined}
      className="min-w-[min(12rem,100%)] flex-1"
    >
      <FieldLabel htmlFor={id}>
        {str(props.label)}
        {required ? "*" : ""}
      </FieldLabel>
      {variant === "longText" ? (
        <Textarea {...common} onChange={(e) => onText(e.target.value)} />
      ) : (
        <Input
          {...common}
          type={variant === "obscured" ? "password" : "text"}
          inputMode={variant === "number" ? "decimal" : undefined}
          onChange={(e) => onText(e.target.value)}
        />
      )}
      {invalid ? <FieldError role="status">{errors[0]}</FieldError> : null}
    </Field>
  );
}

const getAt = (model: JsonObject, path: string): unknown =>
  path
    .split("/")
    .slice(1)
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"))
    .reduce<unknown>(
      (v, key) => (v && typeof v === "object" ? (v as Record<string, unknown>)[key] : undefined),
      model,
    );

/** A2UI's button variants as the kit's: primary filled, borderless a ghost, the rest outlined. */
const VARIANT = { primary: "default", borderless: "ghost", default: "outline" } as const;

/** What a failed run's status says to its runner: a handler's own error in its words (the hub
 * reports it as `unhandled: the handler failed: <message>`), any other refusal as it is (`stale: …`,
 * `forbidden: …`), since that is what the runner can act on. */
export function runProblem(error: string): string {
  const message = error.replace(/^unhandled: the handler failed: /, "");
  // a handler that failed without a message: the whole report, rather than nothing
  return message.trim() ? message : error;
}

/** A button: pressing it runs its event through web_core, which resolves the event's context
 * (the version shown, as `base`) and hands it to the client stub. While the run is out it shows
 * busy; a failed run shows its error to the runner, and so does a run interrupted by a reconnection
 * (its outcome is unknown). */
function Button({ props, node, client, surfaceId }: ComponentProps) {
  useClientChanges(client, surfaceId);
  const mirror = useContext(SurfaceCtx)?.mirror;
  useOutcomes(mirror, surfaceId);
  const raw = client.surface(surfaceId)?.components.find((c) => c.id === node.componentId) as
    | { action?: { event?: { name?: string } } }
    | undefined;
  const event = raw?.action?.event?.name;
  const status = event
    ? (getAt(client.model(surfaceId), actionStatusPath(event)) as ActionStatus | undefined)
    : undefined;
  const busy = status?.status === "running";
  // shown only for a run slower than 150 ms: a spinner that flashes reads as a glitch
  const spinner = useDelayed(busy, 150);
  const outcome = event && !busy ? mirror?.runOutcome(surfaceId, event) : undefined;
  const problem =
    status?.status === "failed" && status.error
      ? status.error
      : outcome && !outcome.accepted && "interrupted" in outcome
        ? `interrupted: ${outcome.detail}`
        : undefined;
  const variant = VARIANT[str(props.variant) as keyof typeof VARIANT] ?? "outline";
  return (
    <span className="inline-flex flex-col gap-1">
      <UiButton
        type="button"
        size="sm"
        variant={variant}
        // a borderless button is a row's action (a list, a menu): compact, left-aligned, regular
        className={cn(variant === "ghost" && "h-7 justify-start px-2 font-normal has-[>svg]:px-2")}
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={() => void (typeof props.action === "function" ? props.action() : undefined)}
      >
        {spinner ? <Spinner data-icon="inline-start" role="presentation" aria-hidden /> : null}
        <A2uiNode node={props.child} />
      </UiButton>
      {problem ? (
        <FieldError role="status" className="max-w-64">
          {runProblem(problem)}
        </FieldError>
      ) : null}
    </span>
  );
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(str) : v === undefined || v === null || v === "" ? [] : [str(v)];

/** A ChoicePicker: radio buttons (`mutuallyExclusive`, the default) or checkboxes
 * (`multipleSelection`). Its value is a list of strings, as A2UI 1.0 holds a choice; a pick writes
 * the whole list (a list of one for mutually exclusive options). */
function ChoicePicker({ props, write, pathOf, client, surfaceId, readOnly }: ComponentProps) {
  useClientChanges(client, surfaceId);
  const name = useId();
  const multiple = props.variant === "multipleSelection";
  const selected = strings(props.value);
  const path = pathOf("value");
  const disabled = readOnly || !path;
  const options = (props.options as Array<{ label?: unknown; value: string }> | undefined) ?? [];
  const errors = (props.validationErrors as string[] | undefined) ?? [];
  const pick = (value: string, on: boolean) => {
    const rest = selected.filter((v) => v !== value);
    void write("value", !multiple ? [value] : on ? [...rest, value] : rest);
  };
  return (
    <FieldSet
      className="min-w-0 gap-3"
      aria-label={multiple ? str(props.label) || undefined : undefined}
      data-pending={(path && client.hasPending(surfaceId, path)) || undefined}
      data-disabled={disabled || undefined}
    >
      {props.label ? <FieldLegend variant="label">{str(props.label)}</FieldLegend> : null}
      {multiple ? (
        <div data-slot="checkbox-group" className="flex flex-col gap-3">
          {options.map((o) => (
            <Field key={o.value} orientation="horizontal" data-disabled={disabled || undefined}>
              <Checkbox
                id={`${name}-${o.value}`}
                value={o.value}
                checked={selected.includes(o.value)}
                disabled={disabled}
                onCheckedChange={(on) => pick(o.value, on === true)}
              />
              <FieldLabel htmlFor={`${name}-${o.value}`} className="font-normal">
                {optionLabel(o)}
              </FieldLabel>
            </Field>
          ))}
        </div>
      ) : (
        <RadioGroup
          aria-label={str(props.label) || undefined}
          value={selected[0] ?? ""}
          disabled={disabled}
          onValueChange={(value) => pick(value, true)}
        >
          {options.map((o) => (
            <Field key={o.value} orientation="horizontal" data-disabled={disabled || undefined}>
              <RadioGroupItem id={`${name}-${o.value}`} value={o.value} />
              <FieldLabel htmlFor={`${name}-${o.value}`} className="font-normal">
                {optionLabel(o)}
              </FieldLabel>
            </Field>
          ))}
        </RadioGroup>
      )}
      {selected.length && errors.length ? <FieldError role="status">{errors[0]}</FieldError> : null}
    </FieldSet>
  );
}

const optionLabel = (o: { label?: unknown; value: string }) =>
  str(o.label instanceof ResolvedBinding ? o.label.value : (o.label ?? o.value));

/** A CheckBox: its value is a boolean. */
function CheckBox({ props, write, pathOf, client, surfaceId, readOnly }: ComponentProps) {
  useClientChanges(client, surfaceId);
  const id = useId();
  const path = pathOf("value");
  const disabled = readOnly || !path;
  return (
    <Field
      orientation="horizontal"
      data-pending={(path && client.hasPending(surfaceId, path)) || undefined}
      data-disabled={disabled || undefined}
    >
      <Checkbox
        id={id}
        checked={props.value === true}
        disabled={disabled}
        onCheckedChange={(on) => void write("value", on === true)}
      />
      <FieldLabel htmlFor={id} className="font-normal">
        {str(props.label)}
      </FieldLabel>
    </Field>
  );
}

const JUSTIFY: Record<string, string> = {
  start: "justify-start",
  center: "justify-center",
  end: "justify-end",
  spaceBetween: "justify-between",
  spaceAround: "justify-around",
  spaceEvenly: "justify-evenly",
};
const ALIGN: Record<string, string> = {
  start: "items-start",
  center: "items-center",
  end: "items-end",
  stretch: "items-stretch",
};

/** True once `on` has held for `ms` (false again at once when it ends). */
function useDelayed(on: boolean, ms: number): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!on) return setShown(false);
    const t = setTimeout(() => setShown(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return on && shown;
}

/**
 * How a surface's Card draws: as a card, or flat where the surface is already a panel of its
 * own (an explorer column, a debugger region), so a panel never shows a card in a card. A flat
 * Card's children draw as cards again.
 */
export const CardChrome = createContext<"card" | "flat">("card");

/** Surfaces inside it draw their outer Card flat: they are panels already. */
export function PanelSurfaces({ children }: { children: ReactNode }) {
  return <CardChrome.Provider value="flat">{children}</CardChrome.Provider>;
}

function SurfaceCard({ props }: ComponentProps) {
  const chrome = useContext(CardChrome);
  const child = (
    <CardChrome.Provider value="card">
      <A2uiNode node={props.child} />
    </CardChrome.Provider>
  );
  if (chrome === "flat") return <div className="flex min-w-0 flex-col gap-3">{child}</div>;
  return (
    // shadcn's Card pads itself (`py-6`); the content's `p-4` is the one padding of a surface.
    <UiCard className="gap-0 py-0">
      <CardContent className="p-4">{child}</CardContent>
    </UiCard>
  );
}

/** An Image: shadcn has none, so a plain `img`, its `description` as the alternative text. */
function Image({ props }: ComponentProps) {
  const url = str(props.url);
  if (!url) return null;
  const fit = str(props.fit);
  return (
    <img
      src={url}
      alt={str(props.description)}
      className={cn(
        "max-w-full rounded-md",
        fit === "cover" ? "object-cover" : fit === "fill" ? "object-fill" : "object-contain",
      )}
    />
  );
}

/** The basic components by type. */
export const basicComponents: ComponentMap = {
  Text,
  TextField,
  Button,
  ChoicePicker,
  CheckBox,
  Image,
  Divider: ({ props }) => (
    <Separator
      orientation={props.axis === "vertical" ? "vertical" : "horizontal"}
      // in a Row, a vertical line takes the row's height (shadcn's h-full resolves to auto there)
      className="data-[orientation=vertical]:h-auto self-stretch"
    />
  ),
  Card: SurfaceCard,
  Column: ({ props }) => (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-3",
        ALIGN[str(props.align)],
        JUSTIFY[str(props.justify)],
      )}
    >
      {childNodes(props.children)}
    </div>
  ),
  Row: ({ props }) => (
    <div
      className={cn(
        "flex flex-wrap gap-2",
        ALIGN[str(props.align)] ?? "items-center",
        JUSTIFY[str(props.justify)],
      )}
    >
      {childNodes(props.children)}
    </div>
  ),
};

/** A registry with the basic components and `extra` over them. */
export function createRegistry(extra: ComponentMap = {}): ComponentRegistry {
  return new ComponentRegistry(basicComponents).register(extra);
}
