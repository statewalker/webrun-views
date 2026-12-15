// Test fixture (ported from the views-a2ui prototype's agent): a subscriber that knows A2UI and
// nothing else. From a surface's resolved components it finds what it can answer (TextFields with
// a bound `value`: their label, variant and checks are the field's schema) and what it can run
// (Buttons; the primary one submits). It checks its answers with the surface's own checks, writes
// them through the client stub, presses the button and reads the run's outcome.

import {
  type ClientStub,
  evaluateCheck,
  type RunOutcome,
  resolveSurface,
  type SurfaceNode,
  type WriteOutcome,
  walkTree,
} from "../../src/index.js";

export interface AgentInput {
  componentId: string;
  label: string;
  path: string;
  kind: "text" | "longText" | "number";
  required: boolean;
  min?: number;
  max?: number;
  maxLength?: number;
  value: unknown;
  node: SurfaceNode;
}

export interface AgentAction {
  componentId: string;
  event: string;
  label: string;
  primary: boolean;
  node: SurfaceNode;
}

export interface SurfaceDescription {
  surfaceId: string;
  title: string;
  inputs: AgentInput[];
  actions: AgentAction[];
}

const textOf = (n: SurfaceNode): string =>
  [typeof n.props.text === "string" ? n.props.text : "", ...n.children.map(textOf)]
    .filter(Boolean)
    .join(" ");

function inputOf(n: SurfaceNode): AgentInput | undefined {
  const path = n.paths.value;
  if (n.component !== "TextField" || path === undefined) return undefined;
  const arg = (call: string, key: string) => {
    const v = n.checks.find((c) => c.call === call)?.args[key];
    return typeof v === "number" ? v : undefined;
  };
  const variant = n.props.variant;
  return {
    componentId: n.id,
    label: String(n.props.label ?? n.id),
    path,
    kind: variant === "number" ? "number" : variant === "longText" ? "longText" : "text",
    required: n.checks.some((c) => c.call === "required"),
    min: arg("numeric", "min"),
    max: arg("numeric", "max"),
    maxLength: arg("length", "max"),
    value: n.props.value,
    node: n,
  };
}

/** What a surface asks for and offers, from its A2UI alone. */
export function describeSurface(
  client: ClientStub,
  surfaceId: string,
): SurfaceDescription | undefined {
  const surface = client.surface(surfaceId);
  if (!surface) return undefined;
  const d: SurfaceDescription = { surfaceId, title: "", inputs: [], actions: [] };
  for (const n of walkTree(resolveSurface(surface))) {
    const text = n.props.text;
    if (!d.title && n.component === "Text" && typeof text === "string" && /^#+\s/.test(text)) {
      d.title = text.replace(/^#+\s+/, "");
    }
    const input = inputOf(n);
    if (input) d.inputs.push(input);
    if (n.component === "Button" && n.action) {
      d.actions.push({
        componentId: n.id,
        event: n.action.name,
        label: textOf(n),
        primary: n.props.variant === "primary",
        node: n,
      });
    }
  }
  return d;
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === "";

/** The first of an input's own checks `value` fails (its message), if any. */
export function problemOf(input: AgentInput, value: unknown): string | undefined {
  const checks = input.node.checks;
  if (isEmpty(value)) {
    return checks.find((c) => c.call === "required" && !evaluateCheck(c.call, { value }))?.message;
  }
  return checks.find((c) => evaluateCheck(c.call, { ...c.args, value }) === false)?.message;
}

/** The agent's knowledge: an answer per input label (case-insensitive), or undefined. */
export type Answerer = (input: AgentInput, surface: SurfaceDescription) => unknown;

export const answerFrom =
  (facts: Record<string, unknown>): Answerer =>
  (input) => {
    const key = Object.keys(facts).find((k) => k.toLowerCase() === input.label.toLowerCase());
    return key === undefined ? undefined : facts[key];
  };

export interface AgentReport {
  surfaceId: string;
  title: string;
  wrote: Array<{ label: string; value: unknown; outcome: WriteOutcome }>;
  missing: string[];
  pressed?: string;
  outcome?: RunOutcome;
}

/** Runs a Button's event, as pressing it does. */
export function press(client: ClientStub, surfaceId: string, button: SurfaceNode) {
  if (!button.action) throw new Error(`${button.id} has no action`);
  return client.run(surfaceId, { ...button.action, sourceComponentId: button.id });
}

/** Finds a surface it can complete (inputs and a primary action), fills it in and submits. */
export async function completeForm(
  client: ClientStub,
  answer: Answerer,
): Promise<AgentReport | undefined> {
  for (const surfaceId of client.surfaceIds()) {
    const d = describeSurface(client, surfaceId);
    const primary = d?.actions.find((a) => a.primary);
    if (!d?.inputs.length || !primary) continue;
    const report: AgentReport = { surfaceId, title: d.title, wrote: [], missing: [] };
    const writes: Promise<void>[] = [];
    for (const input of d.inputs) {
      const value = answer(input, d);
      const problem = problemOf(input, value ?? input.value);
      if (problem) {
        report.missing.push(problem);
        continue;
      }
      if (value === undefined || value === input.value) continue;
      writes.push(
        client.write(surfaceId, input.path, value).then((outcome) => {
          report.wrote.push({ label: input.label, value, outcome });
        }),
      );
    }
    await Promise.all(writes);
    if (report.missing.length) return report;
    // Pressed on the surface as it is now: its version is the one its writes made.
    const button = describeSurface(client, surfaceId)?.actions.find(
      (a) => a.componentId === primary.componentId,
    );
    if (!button) return report;
    report.pressed = button.event;
    report.outcome = await press(client, surfaceId, button.node);
    return report;
  }
  return undefined;
}
