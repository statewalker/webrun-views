// Declarative view types: a view object described as plain data over a copy of its values, for
// objects reloaded from a resource (an editor), run on a ViewHub. `defineViewType` stays the way
// for objects with their own state. The host's context `C` (what `load` and the actions read
// their resources with) is the host's own: nothing of it is known here.
//
//   - an opened object is a ViewObject with its `params`, one field per key the type names:
//     `fields` (subscribers write them, drafts) and `data` (only the app writes them);
//   - `load` and the actions work on a plain copy, `{ id, type, params, data, fields }`; what they
//     changed is written back through `hub.write` by "app", so every connection gets that path;
//   - every action is bound with `hub.handle`, and "close" removes the object;
//   - the app's writes are compare-and-set: a key lands only if the object still holds the value
//     the action or reload started from, so a subscriber's write made meanwhile stands;
//   - an `autosave` action runs once a subscriber's typing pauses; until it has run, a reload
//     keeps what was typed;
//   - when a reload finds the resource changed while typing is unsaved, autosave stops and the
//     object shows a conflict at `/conflict` (`conflictBanner` draws it), settled by its
//     "keepMine" or "takeTheirs" action;
//   - the snapshot (refs and subscriber fields; for an autosave object, only unsaved typing and
//     what it was typed over) reopens the objects, each reloading its data;
//   - a connection view (`of` and `client` in its ref) is one connection's state of a shared
//     object (the window of a long list it scrolls): only that connection sees it, it reloads
//     after every change of its object, goes with the object and with the connection
//     (`disconnected`), and is never in the snapshot.

import type { A2uiForm } from "../a2ui/form.js";
import { type A2uiComponent, type Bound, bind, PROFILE_KEY } from "../a2ui/profile.js";
import { ui } from "../a2ui/ui.js";
import { ViewHub } from "../hub/view-hub.js";
import { ViewObject } from "../objects/view-object.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's values are whatever JSON its type keeps
type Json = Record<string, any>;

/** How to open a view object: what a snapshot stores to bring it back. */
export interface ViewRef {
  id: string;
  type: string;
  params?: Json;
  /** A connection view: the shared object it belongs to (with `client`; its id is
   * `connectionViewId(of, client)`). */
  of?: string;
  /** A connection view: the client id of the one connection it is for. Only that connection
   * sees, writes and runs it; it is never in the snapshot. */
  client?: string;
}

/** The separator of a connection view's id: `<object id>@<client id>`. */
const AT = "@";

/** The id of the view of object `of` for the connection `client`: the per-connection state of
 * `of` (what that connection shows of it), kept apart from the fields every connection shares. */
export function connectionViewId(of: string, client: string): string {
  return `${of}${AT}${client}`;
}

/** The object and client a connection view's id names (split at the first `@`, so an object id
 * holds none), or undefined for another id. A page finds its own view of a surface by it: it is
 * sent only the connection views of its own client. */
export function connectionViewOf(id: string): { of: string; client: string } | undefined {
  const at = id.indexOf(AT);
  return at > 0 && at < id.length - 1
    ? { of: id.slice(0, at), client: id.slice(at + 1) }
    : undefined;
}

/** The plain copy a type's `load` and actions work on. */
export interface ViewCopy {
  readonly id: string;
  readonly type: string;
  readonly params: Json;
  /** A connection view's object (its `ViewRef.of`). */
  readonly of?: string;
  /** A connection view's client id (its `ViewRef.client`). */
  readonly client?: string;
  /** Shown, written by the app only (`DeclarativeType.data` names the keys). */
  data: Json;
  /** Written by subscribers too (`DeclarativeType.fields` and `continuous` name the keys). */
  fields: Json;
}

export interface DeclarativeActionContext<C> {
  object: ViewCopy;
  /** The action's context (A2UI `action.context`), its bindings resolved by the client. */
  input: Json;
  /** The client id that ran it ("app" for an autosave). */
  by: string;
  context: C;
  /** Publishes what the action changed in `object` so far, while it still runs (`busy`, a
   * partial result): every subscriber gets it now, not when the action ends. Compare-and-set as
   * the end's writes are; once the action has ended it writes nothing. */
  flush(): Promise<void>;
}

export interface DeclarativeType<C> {
  type: string;
  /** The fields subscribers may write (drafts: the last writer wins), each at `/<name>`. */
  fields?: readonly string[];
  /** Fields subscribers write many times a second (a map's center and zoom), each one value at
   * `/<name>`. In `view.fields` beside the others, but no typing: the client keeps one write in
   * flight and sends only the newest after it, and no write starts an autosave or a conflict. */
  continuous?: readonly string[];
  /** The values only the app writes, each at `/<name>`. */
  data: readonly string[];
  /** Fills `data` (and field defaults) from `params`: on open, on restore, after each action,
   * and when a resource it watches changes. */
  load(view: ViewCopy, context: C): Promise<void>;
  /** Read when a connection opens the surface. */
  components(view: ViewCopy): (A2uiComponent | A2uiComponent[])[];
  actions?: Readonly<Record<string, (ctx: DeclarativeActionContext<C>) => Promise<void>>>;
  /** Whether a change of this resource reloads the object (default: never). */
  watches?(view: ViewCopy, uri: string): boolean;
  /** The action a subscriber's writes run by themselves once typing pauses (an editor's `save`).
   * Such a type also gets the `conflict` value and the "keepMine" and "takeTheirs" actions. */
  autosave?: string;
}

export interface DeclarativeViewsOptions<C> {
  /** The types, looked up live (a host's types may come and go). */
  types: (type: string) => DeclarativeType<C> | undefined;
  context: C;
  /** The context an action of `by` runs with (default: `context`). */
  actionContext?: (by: string) => C;
  /** Client ids that only read: they write no field and run no action. */
  readOnly?: (clientId: string) => boolean;
  /** How long typing pauses before an `autosave` action runs (default 500 ms). */
  autosaveMs?: number;
}

/** What brings the objects back. An `autosave` object keeps its drafts only while they hold
 * typing not yet saved (`unsaved`): saved ones are read again by `load`, so a write made to the
 * resource meanwhile is not overwritten. */
export type DeclarativeSnapshot = (ViewRef & {
  fields: Json;
  unsaved?: boolean;
  /** With `unsaved`: the fields as `load` last read them, what the typing was made over. A
   * restore that reads something else finds a conflict instead of saving over it. */
  base?: Json;
})[];

/** An autosave object's conflict, at `/conflict`: empty, or one item while the resource changed
 * under typing not yet saved (a list, so a template draws the banner only then). */
export type DeclarativeConflict = { message: string }[];

/** The value, actions and message of a conflict. */
const CONFLICT = "conflict";
const KEEP_MINE = "keepMine";
const TAKE_THEIRS = "takeTheirs";
const CONFLICT_MESSAGE =
  "Changed elsewhere while you were typing. Keep your version, or take theirs?";

/** The banner of an autosave object's conflict, drawn only while there is one: its message and
 * the "Keep mine" and "Take theirs" buttons. Put `id` among a container's children; `labels`
 * replace the English texts (a binding to a translated label, for one). */
export function conflictBanner(
  id = "conflict",
  labels: { message?: Bound<string>; keep?: Bound<string>; take?: Bound<string> } = {},
): A2uiComponent[] {
  const n = (part: string) => `${ui.id(id)}${part}`;
  const message = labels.message ?? bind("message");
  return [
    ui.column(id, { componentId: n("Item"), path: `/${CONFLICT}` }),
    ui.card(n("Item"), n("Body")),
    ui.column(n("Body"), [n("Message"), n("Actions")]),
    ui.text(n("Message"), message, {
      variant: "caption",
      metadata: { extensions: { [PROFILE_KEY]: { tone: "error" } } },
    }),
    ui.row(n("Actions"), [n("Keep"), n("Take")]),
    ...ui.button(n("Keep"), labels.keep ?? "Keep mine", KEEP_MINE, { primary: true, base: false }),
    ...ui.button(n("Take"), labels.take ?? "Take theirs", TAKE_THEIRS, { base: false }),
  ];
}

/** An opened object: a ViewObject that remembers its params. */
class DeclaredObject extends ViewObject {
  params: Json = {};
  /** A connection view's object and client. */
  connection?: { of: string; client: string };

  declareField(name: string, value: unknown, policy: "draft" | "continuous") {
    this.addField(name, {}, value ?? null, policy);
  }

  declareAction(name: string) {
    this.addAction(name, name);
  }
}

const APP = "app";
/** The names subscribers may write. */
const written = (type?: Pick<DeclarativeType<never>, "fields" | "continuous">) => [
  ...(type?.fields ?? []),
  ...(type?.continuous ?? []),
];
const pick = (values: Json, keys: readonly string[] = []): Json =>
  Object.fromEntries(keys.filter((k) => k in values).map((k) => [k, values[k]]));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Declarative view types run on a ViewHub (serve `hub` to connections as usual). */
export class DeclarativeViews<C> {
  readonly hub: ViewHub;
  readonly #o: DeclarativeViewsOptions<C>;
  readonly #forms = new WeakMap<DeclarativeType<C>, A2uiForm<ViewObject>>();
  readonly #handled = new Set<string>();
  readonly #chains = new Map<string, Promise<unknown>>();
  readonly #snapshotListeners = new Set<() => void>();
  /** A subscriber's writes to an object, and how many of them the last autosave covered. */
  readonly #edits = new Map<
    string,
    { n: number; saved: number; timer?: ReturnType<typeof setTimeout> }
  >();
  /** An autosave object's fields as `load` last read them: what typing not yet saved is over. */
  readonly #loaded = new Map<string, Json>();
  /** The objects whose connection views reload once the current changes are written. */
  readonly #changedBases = new Set<string>();

  constructor(options: DeclarativeViewsOptions<C>) {
    this.#o = options;
    const readOnly = (id: string) => options.readOnly?.(id) ?? false;
    const forms = new Proxy({} as Record<string, never>, {
      get: (_, name) => {
        const type = typeof name === "string" ? options.types(name) : undefined;
        return (
          type && { type: type.type, create: () => new DeclaredObject(), a2ui: this.#form(type) }
        );
      },
    });
    // A connection view is its connection's alone (and the app's).
    const mine = (clientId: string, object: ViewObject) => {
      const client = (object as DeclaredObject).connection?.client;
      return client === undefined || clientId === client || clientId === APP;
    };
    this.hub = new ViewHub(forms, {
      access: {
        canSee: mine,
        canWrite: (clientId, object, field) =>
          clientId === APP ||
          (!readOnly(clientId) && written(options.types(object.type)).includes(field)),
        canRun: (clientId) => !readOnly(clientId),
      },
    });
    this.hub.subscribe((event) => {
      if (event.kind === "field" && event.by !== APP) this.#edited(event.id, event.field);
      if (event.kind === "field") this.#baseChanged(event.id);
      if (event.kind === "removed") {
        clearTimeout(this.#edits.get(event.id)?.timer);
        this.#edits.delete(event.id);
        this.#loaded.delete(event.id);
        for (const view of this.#connectionViews((c) => c.of === event.id))
          this.hub.remove(view.id);
      }
    });
  }

  #form(type: DeclarativeType<C>): A2uiForm<ViewObject> {
    let form = this.#forms.get(type);
    if (!form) {
      const keys = [...written(type), ...type.data];
      const twice = type.continuous?.find((k) => keys.indexOf(k) !== keys.lastIndexOf(k));
      if (twice !== undefined)
        throw new Error(`View type "${type.type}": "${twice}" is continuous and something else`);
      // The profile keeps the version and action statuses under /meta.
      if (keys.includes("meta")) throw new Error(`View type "${type.type}": "meta" is reserved`);
      if (type.autosave) {
        if (keys.includes(CONFLICT))
          throw new Error(`View type "${type.type}": "${CONFLICT}" is reserved`);
        keys.push(CONFLICT);
      }
      form = {
        fields: Object.fromEntries(keys.map((k) => [`/${k}`, k])),
        components: (o) => type.components(this.#copy(o)).flat(),
      };
      this.#forms.set(type, form);
    }
    return form;
  }

  #copy(o: ViewObject): ViewCopy {
    const type = this.#o.types(o.type);
    const values = (keys: readonly string[] = []) =>
      Object.fromEntries(keys.map((k) => [k, structuredClone(o.fields[k]?.value ?? undefined)]));
    const connection = (o as DeclaredObject).connection;
    return {
      id: o.id,
      type: o.type,
      params: (o as DeclaredObject).params ?? {},
      ...(connection ? { of: connection.of, client: connection.client } : {}),
      data: values(type?.data),
      fields: values(written(type)),
    };
  }

  /** The open connection views whose connection passes `test`. */
  #connectionViews(test: (c: { of: string; client: string }) => boolean): ViewObject[] {
    return this.hub.list().filter((o) => {
      const c = (o as DeclaredObject).connection;
      return !!c && test(c);
    });
  }

  /** A field of `id` changed: its connection views reload, once, after the writes of this turn
   * (a sync writes several keys at once). */
  #baseChanged(id: string) {
    if (this.#changedBases.has(id)) return;
    if (!this.#connectionViews((c) => c.of === id).length) return;
    this.#changedBases.add(id);
    queueMicrotask(() => {
      this.#changedBases.delete(id);
      for (const view of this.#connectionViews((c) => c.of === id)) void this.reload(view.id);
    });
  }

  /** Runs `work` after the object's earlier loads and actions. */
  #serial<T>(id: string, work: () => Promise<T>): Promise<T> {
    const next = (this.#chains.get(id) ?? Promise.resolve()).then(work, work);
    this.#chains.set(
      id,
      next.catch(() => {}),
    );
    return next;
  }

  /** Writes back what changed in `view` since `before`, as the app: compare-and-set, so a key
   * someone wrote since `before` keeps that write. */
  #sync(view: ViewCopy, before: ViewCopy, cause?: string) {
    const object = this.hub.get(view.id);
    if (!object) return;
    for (const part of ["data", "fields"] as const)
      for (const [field, value] of Object.entries(view[part]))
        if (
          !same(value, before[part][field]) &&
          same(object.fields[field]?.value ?? null, before[part][field] ?? null)
        )
          this.hub.write({
            id: view.id,
            field,
            value: value ?? null,
            by: APP,
            ...(cause ? { cause: { by: cause } } : {}),
          });
  }

  /** An action's `flush`: writes what changed in `view` since `before`, and returns what the
   * object holds now for the next one to compare with (a key someone else wrote meanwhile keeps
   * the value the action started from, so the end does not write over it either). */
  #flushed(view: ViewCopy, before: ViewCopy, by: string): ViewCopy {
    this.#sync(view, before, by);
    const object = this.hub.get(view.id);
    const next = structuredClone(before);
    if (!object) return next;
    for (const part of ["data", "fields"] as const)
      for (const [field, value] of Object.entries(view[part]))
        if (same(object.fields[field]?.value ?? null, value ?? null))
          next[part][field] = structuredClone(value);
    return next;
  }

  #actions(type: DeclarativeType<C>): string[] {
    const own = [...Object.keys(type.actions ?? {}), "close"];
    return type.autosave ? [...new Set([...own, KEEP_MINE, TAKE_THEIRS])] : own;
  }

  #bind(type: DeclarativeType<C>) {
    for (const action of this.#actions(type)) {
      const key = `${type.type}/${action}`;
      if (this.#handled.has(key)) continue;
      this.#handled.add(key);
      this.hub.handle(type.type, action, ({ object, input, by }) =>
        this.#serial(object.id, async () => {
          if (action === "close") {
            // What was typed and not yet saved is saved before the object goes.
            const edits = this.#edits.get(object.id);
            // During a conflict, what was written elsewhere stands.
            const save = this.#o.types(object.type)?.autosave;
            if (save && edits && edits.n > edits.saved && !this.#inConflict(object.id))
              await this.#act(object, save, {}, APP);
            this.hub.remove(object.id);
          } else if (action === KEEP_MINE && type.autosave) {
            // The typing is written over theirs: the save runs, conflict or not.
            this.#setConflict(object.id, false);
            await this.#act(object, type.autosave, {}, by);
          } else if (action === TAKE_THEIRS && type.autosave) {
            // The typing is dropped, and the resource read again; a load that fails keeps both
            // the typing (unsaved) and the conflict.
            const edits = this.#edits.get(object.id);
            const saved = edits?.saved ?? 0;
            if (edits) {
              clearTimeout(edits.timer);
              edits.saved = edits.n;
            }
            try {
              await this.#reload(object.id, true);
            } catch (e) {
              if (edits) edits.saved = Math.min(saved, edits.saved);
              throw e;
            }
            this.#setConflict(object.id, false);
            this.#snapshotChanged();
          } else await this.#act(object, action, input, by);
          return undefined;
        }),
      );
    }
  }

  /** Runs an action, then reloads the object; inside its #serial chain. An `autosave` action,
   * however it was started, covers the writes made before it. */
  async #act(object: ViewObject, action: string, input: Json, by: string) {
    const type = this.#o.types(object.type);
    const run = type?.actions?.[action];
    if (!type || !run) throw new Error(`no action "${action}" on ${object.type}`);
    const edits = this.#edits.get(object.id);
    const covered = edits?.n ?? 0;
    const view = this.#copy(object);
    let before = structuredClone(view);
    const context = this.#o.actionContext?.(by) ?? this.#o.context;
    let running = true;
    const flush = async () => {
      if (!running || this.hub.get(object.id) !== object) return;
      before = this.#flushed(view, before, by);
    };
    try {
      await run({ object: view, input, by, context, flush });
    } finally {
      running = false;
    }
    const saving = action === type.autosave;
    if (edits && saving && covered > edits.saved) {
      edits.saved = covered;
      // The typing is saved now: the snapshot drops it, whether or not a field changes, and
      // even if the reload below fails.
      this.#snapshotChanged();
    }
    // Another action reloads too: typing not yet saved stays, as in `reload`.
    const kept = structuredClone(view.fields);
    await type.load(view, this.#o.context);
    if (this.hub.get(object.id) !== object) return;
    this.#loadedInto(object.id, type, view, kept, saving);
    this.#sync(view, before, by);
  }

  /** After `load` read the resource into `view`: an autosave object remembers what it read, and
   * keeps typing not yet saved (`kept`, what the object held before) over it. Then a resource
   * changed under the typing is a conflict; one that now reads as the typing ends it. After the
   * object's own save (`saved`), what `load` read is the object's own write. */
  #loadedInto(id: string, type: DeclarativeType<C>, view: ViewCopy, kept: Json, saved: boolean) {
    if (!type.autosave) return;
    const theirs = pick(view.fields, type.fields);
    const loaded = view.fields;
    const base = this.#loaded.get(id);
    const edits = this.#edits.get(id);
    if (saved || !edits || edits.n <= edits.saved) {
      this.#loaded.set(id, structuredClone(theirs));
      if (saved) this.#setConflict(id, false);
      return;
    }
    // The typing stays: what it was made over (`base`) stays too, so a snapshot taken now finds
    // the conflict again on restore.
    view.fields = { ...loaded, ...pick(kept, type.fields) };
    const object = this.hub.get(id);
    const mine = object ? this.#copy(object).fields : kept;
    const changed = Object.keys(theirs).some(
      (k) => !same(theirs[k], base?.[k]) && !same(theirs[k], mine[k]),
    );
    if (changed) this.#setConflict(id, true);
    else if (Object.keys(theirs).every((k) => same(theirs[k], mine[k]))) {
      if (this.#setConflict(id, false)) this.#schedule(id);
    }
  }

  #inConflict(id: string): boolean {
    const value = this.hub.get(id)?.fields[CONFLICT]?.value;
    return Array.isArray(value) && value.length > 0;
  }

  /** Shows or ends a conflict; returns whether that changed it. */
  #setConflict(id: string, on: boolean): boolean {
    if (!this.hub.get(id)?.fields[CONFLICT] || this.#inConflict(id) === on) return false;
    const value: DeclarativeConflict = on ? [{ message: CONFLICT_MESSAGE }] : [];
    this.hub.write({ id, field: CONFLICT, value, by: APP });
    if (on) clearTimeout(this.#edits.get(id)?.timer);
    return true;
  }

  /** A subscriber wrote a field: an `autosave` object runs its action once typing pauses. */
  #edited(id: string, field: string) {
    const object = this.hub.get(id);
    const type = object && this.#o.types(object.type);
    if (!type?.autosave || type.continuous?.includes(field)) return;
    const edits = this.#edits.get(id) ?? { n: 0, saved: 0 };
    this.#edits.set(id, edits);
    edits.n++;
    // Saved until now: the snapshot keeps the typing from here (a restored draft included).
    if (edits.n === edits.saved + 1) this.#snapshotChanged();
    this.#schedule(id);
  }

  /** Runs an autosave object's save once typing pauses, unless there is a conflict. */
  #schedule(id: string) {
    const object = this.hub.get(id);
    const save = object && this.#o.types(object.type)?.autosave;
    const edits = this.#edits.get(id);
    if (!object || !save || !edits) return;
    clearTimeout(edits.timer);
    if (this.#inConflict(id)) return;
    edits.timer = setTimeout(() => {
      void this.#serial(id, async () => {
        if (this.hub.get(id) !== object || edits.saved >= edits.n || this.#inConflict(id)) return;
        await this.#act(object, save, {}, APP);
      }).catch((e) => console.warn(`autosave ${id}: ${(e as Error)?.message ?? e}`));
    }, this.#o.autosaveMs ?? 500);
  }

  /** Publishes the object `ref` names, loading it first (`fields` over what `load` set); an open
   * object is returned as it is. */
  open(ref: ViewRef, fields: Json = {}): Promise<string> {
    return this.#open(ref, fields);
  }

  /** `open`; restored typing made over `base` (what `load` read then) is a conflict when `load`
   * reads something else now. */
  async #open(ref: ViewRef, fields: Json, base?: Json): Promise<string> {
    if (this.hub.get(ref.id)) return ref.id;
    const type = this.#o.types(ref.type);
    if (!type) throw new Error(`No view type "${ref.type}"`);
    this.#form(type); // a type with reserved or repeated names is refused here
    const connection =
      ref.of !== undefined || ref.client !== undefined
        ? { of: ref.of ?? "", client: ref.client ?? "" }
        : undefined;
    if (connection) {
      const id = connectionViewId(connection.of, connection.client);
      if (!connection.of || !connection.client || ref.id !== id)
        throw new Error(`A connection view's id is "${id}", not "${ref.id}"`);
      if (!this.hub.get(connection.of)) throw new Error(`No object "${connection.of}"`);
    }
    const view: ViewCopy = {
      id: ref.id,
      type: ref.type,
      params: ref.params ?? {},
      ...(connection ? { of: connection.of, client: connection.client } : {}),
      data: {},
      fields: { ...fields },
    };
    await type.load(view, this.#o.context);
    const loaded = structuredClone(pick(view.fields, type.fields));
    Object.assign(view.fields, fields); // restored drafts win over what load set
    if (this.hub.get(ref.id)) return ref.id; // opened meanwhile
    // Its object went while it loaded.
    if (connection && !this.hub.get(connection.of)) throw new Error(`No object "${connection.of}"`);
    const object = new DeclaredObject(ref.id);
    object.type = ref.type;
    object.params = view.params;
    if (connection) object.connection = connection;
    for (const name of type.fields ?? []) object.declareField(name, view.fields[name], "draft");
    for (const name of type.continuous ?? [])
      object.declareField(name, view.fields[name], "continuous");
    for (const name of type.data) object.declareField(name, view.data[name], "continuous");
    if (type.autosave) object.declareField(CONFLICT, [], "continuous");
    for (const action of this.#actions(type)) object.declareAction(action);
    this.#bind(type);
    this.hub.publish(object);
    if (type.autosave) this.#loaded.set(ref.id, loaded);
    const typed = Object.keys(pick(fields, type.fields));
    const changed =
      !!base && typed.some((k) => !same(loaded[k], base[k]) && !same(loaded[k], fields[k]));
    if (changed) this.#setConflict(ref.id, true);
    // Restored drafts are unsaved typing: autosaved, and kept by a reload until then.
    if (typed[0] !== undefined) this.#edited(ref.id, typed[0]);
    return ref.id;
  }

  remove(id: string): void {
    this.hub.remove(id);
  }

  /** The connection `client` ended (its last one, for a client id several hold): its connection
   * views go. */
  disconnected(client: string): void {
    for (const view of this.#connectionViews((c) => c.client === client)) this.hub.remove(view.id);
  }

  /** An open object's current values (a plain copy). */
  get(id: string): ViewCopy | undefined {
    const object = this.hub.get(id);
    return object && this.#copy(object);
  }

  /** Reloads an object's data from its params; unsaved typing stays. A failing load keeps what
   * the object showed. */
  reload(id: string): Promise<void> {
    return this.#serial(id, () => this.#reload(id));
  }

  /** `reload`, inside the object's #serial chain; `throws` lets a failing load reach the caller. */
  async #reload(id: string, throws = false): Promise<void> {
    const object = this.hub.get(id);
    const type = object && this.#o.types(object.type);
    if (!object || !type) return;
    const view = this.#copy(object);
    const before = structuredClone(view);
    try {
      await type.load(view, this.#o.context);
    } catch (e) {
      if (throws) throw e;
      console.warn(`reload ${id}: ${(e as Error)?.message ?? e}`);
      return;
    }
    if (this.hub.get(id) !== object) return;
    this.#loadedInto(id, type, view, structuredClone(before.fields), false);
    this.#sync(view, before);
  }

  /** A resource changed: reloads the objects that watch it. */
  async resourceChanged(uri: string): Promise<void> {
    await Promise.all(
      this.hub
        .list()
        .filter((o) => this.#o.types(o.type)?.watches?.(this.#copy(o), uri))
        .map((o) => this.reload(o.id)),
    );
  }

  /** Removes the objects whose type is gone. */
  prune(): void {
    for (const o of this.hub.list()) if (!this.#o.types(o.type)) this.hub.remove(o.id);
  }

  /** Calls `listener` whenever what `snapshot()` returns may have changed: an object opened or
   * removed, a field written, and a save that covered typing (which changes no field when the
   * reload reads back what was typed). A host that stores the snapshot stores it here. Returns
   * the function that stops it. */
  subscribeSnapshot(listener: () => void): () => void {
    this.#snapshotListeners.add(listener);
    const off = this.hub.subscribe((event) => {
      // A connection view is in no snapshot: what its page scrolls or moves stores nothing.
      if ((this.hub.get(event.id) as DeclaredObject | undefined)?.connection) return;
      this.#call(listener);
    });
    return () => {
      this.#snapshotListeners.delete(listener);
      off();
    };
  }

  /** A snapshot listener; one that throws is reported and does not stop the others. */
  #call(listener: () => void) {
    try {
      listener();
    } catch (e) {
      console.warn(`snapshot listener: ${(e as Error)?.message ?? e}`);
    }
  }

  #snapshotChanged() {
    for (const listener of this.#snapshotListeners) this.#call(listener);
  }

  /** Refs and subscriber fields: what brings the objects back (JSON). Connection views are left
   * out: their connections do not outlive a restart. */
  snapshot(): DeclarativeSnapshot {
    return this.hub
      .list()
      .filter((o) => !(o as DeclaredObject).connection)
      .map((o) => {
        const ref = { id: o.id, type: o.type, params: (o as DeclaredObject).params };
        const type = this.#o.types(o.type);
        const fields = this.#copy(o).fields;
        if (!type?.autosave) return { ...ref, fields };
        const edits = this.#edits.get(o.id);
        const base = this.#loaded.get(o.id);
        return edits && edits.n > edits.saved
          ? { ...ref, fields, unsaved: true, ...(base ? { base } : {}) }
          : { ...ref, fields: pick(fields, type.continuous) };
      });
  }

  /** Opens every object of a snapshot; one that no longer loads is dropped. */
  async restore(snapshot: DeclarativeSnapshot): Promise<void> {
    for (const { fields, unsaved, base, ...ref } of snapshot) {
      // An autosave object's drafts come back only as unsaved typing; otherwise `load` wins.
      const type = this.#o.types(ref.type);
      const drafts = !type?.autosave || unsaved ? fields : pick(fields, type.continuous);
      await this.#open(ref, drafts, unsaved ? base : undefined).catch(() => {});
    }
  }
}
