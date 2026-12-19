// The server stub: serves a hub's objects to one connection as A2UI surfaces, one per object,
// through each object's view type's form (or the generic form).
//
//   hello            → every published object the client sees (`hub.canSee`) opened; a surface
//                      its `knownSurfaces` names is resumed instead (updateComponents ·
//                      updateDataModel "/", never createSurface again), or deleted when its
//                      object is gone or hidden
//   hub "published"  → createSurface (with the profile) · updateComponents · updateDataModel "/"
//   hub "field"      → updateDataModel at the field's path, then at /meta/version; or, when the
//                      change hides the object from this client, deleteSurface (and when it
//                      shows it, the surface opened)
//   hub "removed"    → deleteSurface
//   callAgentFunction setData → hub.write → agentFunctionResponse (to this connection only)
//   action → hub.run → updateDataModel /meta/actions/<event> (while the surface is shown) and
//            agentFunctionResponse to its actionId, both to this connection only
//
// Size (ADR surface-data-and-editor-races, decision 2; `size.ts`): a value above WIRE_WARN_BYTES
// goes with a warning; above WIRE_MAX_BYTES, a client's write or run is refused `too-large` to it,
// and an app's value is not sent (its version still is). Each is reported to `onOversize`. A value
// withheld from a connection is read-only there when its surface opens, and a write to it is
// refused `stale`: the writer never saw what it would replace. A surface whose values fit one by
// one but not in one frame opens in a frame per value, its version last. A value is a top-level
// entry of the data model; a field inside a withheld one, or holding one, is withheld with it.
//
// Access, per connection (its `hello.clientId`): a hidden object is never sent; the fields the
// client may not write (`hub.canWrite`) are left out of its profile's policies and their
// components are marked read-only. Both are decided when the surface opens.

import {
  type A2uiForm,
  actionFor,
  fieldAt,
  genericFormFor,
  markReadOnly,
  pathOf,
  surfaceDataModel,
  surfaceMetadata,
} from "../a2ui/form.js";
import { escapeKey, setPath } from "../a2ui/paths.js";
import {
  A2UI_VERSION,
  type ActionFrame,
  type ActionProfile,
  type ActionStatus,
  actionStatusPath,
  type CallAgentFunction,
  type ClientFrame,
  PROFILE_KEY,
  parseCallId,
  SET_DATA,
  type ServerFrame,
  VERSION_PATH,
  VIEWS_CATALOG_ID,
} from "../a2ui/profile.js";
import type { Outcome, ViewHub, ViewHubEvent } from "../hub/view-hub.js";
import type { JsonObject, ViewObject } from "../objects/view-object.js";
import { onFrames, type Port, sendFrame } from "./port.js";
import {
  logOversize,
  type OversizeReport,
  tooLargeDetail,
  valueBytes,
  WIRE_MAX_BYTES,
  WIRE_WARN_BYTES,
} from "./size.js";

export interface ServeOptions {
  /** The catalog the surfaces name (default: `VIEWS_CATALOG_ID`). */
  catalogId?: string;
  /** Every frame in and out of this connection (for logs). */
  onFrame?(direction: "in" | "out", frame: unknown): void;
  /** Who the connection is, from the id its `hello` claims: the server's own answer (an
   * authenticated user's), so a client cannot take another's id. Default: the claimed id. A
   * result that is not a non-empty string refuses the connection: nothing more is served on it. */
  clientId?(claimed: string): string;
  /** Each value above `WIRE_WARN_BYTES` this connection met, sent with a warning or refused
   * (default: logged to the console, a refusal as an error). */
  onOversize?(report: OversizeReport): void;
}

/** Serves `hub` over `port`, from the client's `hello` on; returns the function that stops. */
export function serve(hub: ViewHub, port: Port, options: ServeOptions = {}): () => void {
  const version = A2UI_VERSION;
  /** The surfaces this connection shows. */
  const shown = new Set<string>();
  /** Per surface: this connection's last run outcome of each event (its own, never sent to
   * another connection). */
  const runs = new Map<string, Record<string, ActionStatus>>();
  /** Who is connected, from its `hello`. */
  let clientId = "";
  let offHub: (() => void) | undefined;
  /** Set when the server's `clientId` gave no id: the connection is served nothing more. */
  let refused = false;

  const send = (frame: ServerFrame) => {
    options.onFrame?.("out", frame);
    sendFrame(port, frame);
  };

  const report = options.onOversize ?? logOversize;
  /** Per surface: the paths of the values above the cap this connection was not sent. A write to
   * one is refused `stale` (its writer never saw the value it would replace), and when the surface
   * opens with one it is read-only there. */
  const withheld = new Map<string, Set<string>>();
  /** Whether a path's value was not sent whole here: it, a value it lies in, or one inside it is
   * withheld. */
  const isHeld = (surfaceId: string, path: string): boolean => {
    for (const p of withheld.get(surfaceId) ?? []) {
      if (path === p || path.startsWith(`${p}/`) || p.startsWith(`${path}/`)) return true;
    }
    return false;
  };
  /** Whether a value may go on the wire: reported above the warning, false above the cap. */
  const fits = (surfaceId: string, path: string, value: unknown, by?: string): boolean => {
    const bytes = valueBytes(value);
    if (bytes <= WIRE_WARN_BYTES) return true;
    const refused = bytes > WIRE_MAX_BYTES;
    report({ surfaceId, path, bytes, refused, ...(by ? { by } : {}) });
    return !refused;
  };

  const formOf = (object: ViewObject): A2uiForm =>
    hub.types[object.type]?.a2ui ?? genericFormFor(object);

  /** Sends the surface of `object`; `resume`: the client already has it (it said so in its
   * `hello`), so only its components and its whole data model are sent. */
  const open = (object: ViewObject, resume = false) => {
    const form = formOf(object);
    const surfaceId = object.id;
    shown.add(surfaceId);
    // the values are the model's top-level entries (a field's path may lie inside one); a value
    // above the cap is left out (and reported), not sent in a frame that cannot arrive
    // a fresh object: its own top-level entries can be left out
    const model = surfaceDataModel(form, object);
    const keys = Object.keys(model).filter((k) => k !== "meta");
    const held = new Set<string>();
    for (const key of keys) {
      if (fits(surfaceId, `/${escapeKey(key)}`, model[key])) continue;
      delete model[key];
      held.add(`/${escapeKey(key)}`);
    }
    withheld.set(surfaceId, held);
    const writable = (field: string) =>
      hub.canWrite(clientId, object, field) && !isHeld(surfaceId, pathOf(form, field) ?? "");
    const readOnly = new Set(
      Object.entries(form.fields)
        .filter(([, field]) => !writable(field))
        .map(([path]) => path),
    );
    if (!resume) {
      send({
        version,
        createSurface: {
          surfaceId,
          catalogId: options.catalogId ?? VIEWS_CATALOG_ID,
          metadata: surfaceMetadata(form, object, writable),
        },
      });
    }
    const components = markReadOnly(form.components(object), readOnly);
    send({ version, updateComponents: { surfaceId, components } });
    let shownModel: JsonObject = model;
    for (const [event, status] of Object.entries(runs.get(surfaceId) ?? {})) {
      shownModel = setPath(shownModel, actionStatusPath(event), status);
    }
    if (valueBytes(shownModel) <= WIRE_MAX_BYTES) {
      send({ version, updateDataModel: { surfaceId, path: "/", value: shownModel } });
      return;
    }
    // each value fits, but not all of them in one frame: the rest without the version first, then
    // one frame per value, and the version last, so no write is based on it before every value
    // arrived
    const { meta = {}, ...values } = shownModel as { meta?: JsonObject } & JsonObject;
    const { version: seen, ...rest } = meta as JsonObject;
    send({ version, updateDataModel: { surfaceId, path: "/", value: { meta: rest } } });
    for (const [key, value] of Object.entries(values)) {
      send({ version, updateDataModel: { surfaceId, path: `/${escapeKey(key)}`, value } });
    }
    send({ version, updateDataModel: { surfaceId, path: VERSION_PATH, value: seen ?? null } });
  };

  const close = (surfaceId: string) => {
    runs.delete(surfaceId);
    withheld.delete(surfaceId);
    if (shown.delete(surfaceId)) send({ version, deleteSurface: { surfaceId } });
  };

  const onEvent = (event: ViewHubEvent) => {
    if (event.kind === "published") {
      const object = hub.get(event.id);
      if (object && hub.canSee(clientId, object)) open(object);
    } else if (event.kind === "field") {
      const object = hub.get(event.id);
      if (!object) return;
      // The change may hide the object from this client, or show it.
      const visible = hub.canSee(clientId, object);
      if (!visible) return close(event.id);
      if (!shown.has(event.id)) return open(object);
      const surfaceId = event.id;
      const path = pathOf(formOf(object), event.field);
      if (path) {
        const held = withheld.get(surfaceId) ?? new Set<string>();
        withheld.set(surfaceId, held);
        if (fits(surfaceId, path, event.value, event.by)) {
          // a value that fits replaces what was held at its path and below it
          for (const p of held) if (p === path || p.startsWith(`${path}/`)) held.delete(p);
          send({ version, updateDataModel: { surfaceId, path, value: event.value } });
        } else held.add(path);
      }
      // The write's own number: by delivery time, a derived write may have moved the version on.
      send({ version, updateDataModel: { surfaceId, path: VERSION_PATH, value: event.seq } });
    } else if (event.kind === "removed") {
      close(event.id);
    }
  };

  const respond = (functionCallId: string, outcome: Outcome) =>
    send({
      version,
      agentFunctionResponse: outcome.accepted
        ? {
            functionCallId,
            value: { seq: outcome.seq, ...(outcome.duplicate ? { duplicate: true } : {}) },
          }
        : {
            functionCallId,
            error: { code: outcome.refusal, message: outcome.detail ?? outcome.refusal },
          },
    });

  /** A `setData` call: the hub checks and orders it; the answer goes to this connection only,
   * after the updates the write caused. */
  const call = ({ callAgentFunction: c }: CallAgentFunction) => {
    const id = c.functionCallId;
    const fn = (c.callFunction ?? {}) as { "@call"?: string; call?: string; args?: unknown };
    const name = fn["@call"] ?? fn.call;
    const args = (fn.args ?? {}) as Partial<Record<string, unknown>>;
    const object = hub.get(c.surfaceId);
    if (name !== SET_DATA || typeof args.path !== "string" || !("value" in args)) {
      const detail = name === SET_DATA ? "setData needs a path and a value" : `no function ${name}`;
      return respond(id, { accepted: false, refusal: "invalid", detail });
    }
    if (!object || !shown.has(c.surfaceId) || !hub.canSee(clientId, object))
      return respond(id, { accepted: false, refusal: "gone" });
    const field = fieldAt(formOf(object), args.path);
    if (!field) {
      return respond(id, { accepted: false, refusal: "not-writable", detail: args.path });
    }
    if (isHeld(c.surfaceId, pathOf(formOf(object), field) ?? "")) {
      const detail = `${args.path} holds a value above the wire's cap, never sent here`;
      return respond(id, { accepted: false, refusal: "stale", detail });
    }
    const bytes = valueBytes(args.value);
    if (!fits(c.surfaceId, args.path, args.value, clientId)) {
      return respond(id, {
        accepted: false,
        refusal: "too-large",
        detail: tooLargeDetail(args.path, bytes),
      });
    }
    const callId = parseCallId(id);
    const before = hub.seq;
    let outcome: Outcome;
    try {
      outcome = hub.write({
        id: c.surfaceId,
        field,
        value: args.value,
        by: clientId,
        ...(callId ? { session: callId.session, writeId: callId.n } : {}),
        ...(typeof args.base === "number" ? { base: args.base } : {}),
        requireBase: true,
      });
    } catch (error) {
      // A hub listener threw after the write was applied (as its number `before + 1`): the
      // writer is still answered.
      if (hub.seq > before) respond(id, { accepted: true, seq: before + 1 });
      throw error;
    }
    respond(id, outcome);
  };

  /** An action: the hub runs the action its event maps to. The outcome goes to this connection
   * only: at `/meta/actions/<event>` while the surface is still shown, and as the
   * `agentFunctionResponse` to its actionId (when it has one), so a run whose handler removed
   * its own surface still reports. A run without a `base` is not checked for staleness, except a
   * submit's, which the hub refuses `stale` (`requireBase`, after its other checks). */
  const act = async ({ action: a }: ActionFrame) => {
    const extensions = (a.metadata?.extensions ?? {}) as JsonObject;
    const actionId = (extensions[PROFILE_KEY] as Partial<ActionProfile> | undefined)?.actionId;
    const { base, ...input } = (a.context ?? {}) as JsonObject;
    const object = hub.get(a.surfaceId);
    const name =
      object && shown.has(a.surfaceId) ? actionFor(formOf(object), object, a.name) : undefined;
    let outcome: Outcome;
    const statusPath = actionStatusPath(a.name);
    if (name && !fits(a.surfaceId, statusPath, a.context ?? {}, clientId)) {
      const detail = tooLargeDetail(statusPath, valueBytes(a.context ?? {}));
      outcome = { accepted: false, refusal: "too-large", detail };
    } else if (!name) outcome = { accepted: false, refusal: "gone", detail: `no action ${a.name}` };
    else {
      const runId = typeof actionId === "string" ? parseCallId(actionId) : undefined;
      try {
        outcome = await hub.run({
          id: a.surfaceId,
          action: name,
          by: clientId,
          ...(typeof base === "number" ? { base } : {}),
          input,
          requireBase: true,
          ...(runId ? { session: runId.session } : {}),
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        outcome = {
          accepted: false,
          refusal: "unhandled",
          detail: `the handler failed: ${detail}`,
        };
      }
    }
    const status: ActionStatus = {
      status: outcome.accepted ? "done" : "failed",
      error: outcome.accepted
        ? ""
        : `${outcome.refusal}${outcome.detail ? `: ${outcome.detail}` : ""}`,
      actionId: typeof actionId === "string" ? actionId : "",
    };
    if (shown.has(a.surfaceId)) {
      runs.set(a.surfaceId, { ...runs.get(a.surfaceId), [a.name]: status });
      const path = actionStatusPath(a.name);
      send({ version, updateDataModel: { surfaceId: a.surfaceId, path, value: status } });
    }
    if (typeof actionId === "string" && actionId) respond(actionId, outcome);
  };

  const offFrames = onFrames(port, (raw) => {
    options.onFrame?.("in", raw);
    const frame = raw as ClientFrame;
    if (refused || !frame || typeof frame !== "object") return;
    if ("callAgentFunction" in frame) return call(frame);
    if ("action" in frame) return void act(frame);
    if ("hello" in frame) {
      // A server that decides the id never falls back to the claimed one: no id, no service.
      const id = options.clientId ? options.clientId(frame.hello.clientId) : frame.hello.clientId;
      offHub?.();
      offHub = undefined;
      if (typeof id !== "string" || !id) {
        refused = true;
        clientId = "";
        return;
      }
      clientId = id;
      // The client's surfaces are what it says it has, not what this connection sent before.
      const known = new Set(
        Array.isArray(frame.hello.knownSurfaces)
          ? frame.hello.knownSurfaces.filter((id) => typeof id === "string")
          : [],
      );
      shown.clear();
      runs.clear();
      withheld.clear();
      for (const object of hub.list()) {
        if (hub.canSee(clientId, object)) open(object, known.has(object.id));
      }
      for (const surfaceId of known) {
        if (!shown.has(surfaceId)) send({ version, deleteSurface: { surfaceId } });
      }
      offHub = hub.subscribe(onEvent);
    }
  });

  return () => {
    offHub?.();
    offFrames();
  };
}
