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
//   - an `autosave` action runs once a subscriber's typing pauses; until it has run, a reload
//     keeps what was typed;
//   - the snapshot (refs and subscriber fields; for an autosave object, only unsaved typing)
//     reopens the objects, each reloading its data.

import type { A2uiForm } from "../a2ui/form.js";
import type { A2uiComponent } from "../a2ui/profile.js";
import { ViewHub } from "../hub/view-hub.js";
import { ViewObject } from "../objects/view-object.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's values are whatever JSON its type keeps
type Json = Record<string, any>;

/** How to open a view object: what a snapshot stores to bring it back. */
export interface ViewRef {
  id: string;
  type: string;
  params?: Json;
}

/** The plain copy a type's `load` and actions work on. */
export interface ViewCopy {
  readonly id: string;
  readonly type: string;
  readonly params: Json;
  /** Shown, written by the app only (`DeclarativeType.data` names the keys). */
  data: Json;
  /** Written by subscribers too (`DeclarativeType.fields` names the keys). */
  fields: Json;
}

export interface DeclarativeActionContext<C> {
  object: ViewCopy;
  /** The action's context (A2UI `action.context`), its bindings resolved by the client. */
  input: Json;
  /** The client id that ran it ("app" for an autosave). */
  by: string;
  context: C;
}

export interface DeclarativeType<C> {
  type: string;
  /** The fields subscribers may write (drafts: the last writer wins), each at `/<name>`. */
  fields?: readonly string[];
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
  /** The action a subscriber's writes run by themselves once typing pauses (an editor's `save`). */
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

/** What brings the objects back. An `autosave` object keeps its fields only while they hold
 * typing not yet saved (`unsaved`): saved ones are read again by `load`, so a write made to the
 * resource meanwhile is not overwritten. */
export type DeclarativeSnapshot = (ViewRef & { fields: Json; unsaved?: boolean })[];

/** An opened object: a ViewObject that remembers its params. */
class DeclaredObject extends ViewObject {
  params: Json = {};

  declareField(name: string, value: unknown, policy: "draft" | "continuous") {
    this.addField(name, {}, value ?? null, policy);
  }

  declareAction(name: string) {
    this.addAction(name, name);
  }
}

const APP = "app";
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
    this.hub = new ViewHub(forms, {
      access: {
        canWrite: (clientId, object, field) =>
          clientId === APP ||
          (!readOnly(clientId) && !!options.types(object.type)?.fields?.includes(field)),
        canRun: (clientId) => !readOnly(clientId),
      },
    });
    this.hub.subscribe((event) => {
      if (event.kind === "field" && event.by !== APP) this.#edited(event.id);
      if (event.kind === "removed") {
        clearTimeout(this.#edits.get(event.id)?.timer);
        this.#edits.delete(event.id);
      }
    });
  }

  #form(type: DeclarativeType<C>): A2uiForm<ViewObject> {
    let form = this.#forms.get(type);
    if (!form) {
      const keys = [...(type.fields ?? []), ...type.data];
      // The profile keeps the version and action statuses under /meta.
      if (keys.includes("meta")) throw new Error(`View type "${type.type}": "meta" is reserved`);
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
    const pick = (keys: readonly string[] = []) =>
      Object.fromEntries(keys.map((k) => [k, structuredClone(o.fields[k]?.value ?? undefined)]));
    return {
      id: o.id,
      type: o.type,
      params: (o as DeclaredObject).params ?? {},
      data: pick(type?.data),
      fields: pick(type?.fields),
    };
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

  /** Writes back what changed in `view` since `before`, as the app. */
  #sync(view: ViewCopy, before: ViewCopy, cause?: string) {
    for (const part of ["data", "fields"] as const)
      for (const [field, value] of Object.entries(view[part]))
        if (!same(value, before[part][field]))
          this.hub.write({
            id: view.id,
            field,
            value: value ?? null,
            by: APP,
            ...(cause ? { cause: { by: cause } } : {}),
          });
  }

  #bind(type: DeclarativeType<C>) {
    for (const action of [...Object.keys(type.actions ?? {}), "close"]) {
      const key = `${type.type}/${action}`;
      if (this.#handled.has(key)) continue;
      this.#handled.add(key);
      this.hub.handle(type.type, action, ({ object, input, by }) =>
        this.#serial(object.id, async () => {
          if (action === "close") {
            // What was typed and not yet saved is saved before the object goes.
            const edits = this.#edits.get(object.id);
            const save = this.#o.types(object.type)?.autosave;
            if (save && edits && edits.n > edits.saved) await this.#act(object, save, {}, APP);
            this.hub.remove(object.id);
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
    const before = structuredClone(view);
    const context = this.#o.actionContext?.(by) ?? this.#o.context;
    await run({ object: view, input, by, context });
    const saving = action === type.autosave;
    if (edits && saving && covered > edits.saved) {
      edits.saved = covered;
      // The typing is saved now: the snapshot drops it, whether or not a field changes, and
      // even if the reload below fails.
      this.#snapshotChanged();
    }
    // Another action reloads too: typing not yet saved stays, as in `reload`.
    const typed =
      !saving && edits && edits.n > edits.saved ? structuredClone(view.fields) : undefined;
    await type.load(view, this.#o.context);
    if (typed) view.fields = typed;
    if (this.hub.get(object.id) === object) this.#sync(view, before, by);
  }

  /** A subscriber wrote a field: an `autosave` object runs its action once typing pauses. */
  #edited(id: string) {
    const object = this.hub.get(id);
    const save = object && this.#o.types(object.type)?.autosave;
    if (!object || !save) return;
    const edits = this.#edits.get(id) ?? { n: 0, saved: 0 };
    this.#edits.set(id, edits);
    edits.n++;
    // Saved until now: the snapshot keeps the typing from here (a restored draft included).
    if (edits.n === edits.saved + 1) this.#snapshotChanged();
    clearTimeout(edits.timer);
    edits.timer = setTimeout(() => {
      void this.#serial(id, async () => {
        if (this.hub.get(id) !== object || edits.saved >= edits.n) return;
        await this.#act(object, save, {}, APP);
      }).catch((e) => console.warn(`autosave ${id}: ${(e as Error)?.message ?? e}`));
    }, this.#o.autosaveMs ?? 500);
  }

  /** Publishes the object `ref` names, loading it first (`fields` over what `load` set); an open
   * object is returned as it is. */
  async open(ref: ViewRef, fields: Json = {}): Promise<string> {
    if (this.hub.get(ref.id)) return ref.id;
    const type = this.#o.types(ref.type);
    if (!type) throw new Error(`No view type "${ref.type}"`);
    const view: ViewCopy = {
      id: ref.id,
      type: ref.type,
      params: ref.params ?? {},
      data: {},
      fields: { ...fields },
    };
    await type.load(view, this.#o.context);
    Object.assign(view.fields, fields); // restored drafts win over what load set
    if (this.hub.get(ref.id)) return ref.id; // opened meanwhile
    const object = new DeclaredObject(ref.id);
    object.type = ref.type;
    object.params = view.params;
    for (const name of type.fields ?? []) object.declareField(name, view.fields[name], "draft");
    for (const name of type.data) object.declareField(name, view.data[name], "continuous");
    for (const action of [...Object.keys(type.actions ?? {}), "close"])
      object.declareAction(action);
    this.#bind(type);
    this.hub.publish(object);
    // Restored drafts are unsaved typing: autosaved, and kept by a reload until then.
    if (Object.keys(fields).length) this.#edited(ref.id);
    return ref.id;
  }

  remove(id: string): void {
    this.hub.remove(id);
  }

  /** An open object's current values (a plain copy). */
  get(id: string): ViewCopy | undefined {
    const object = this.hub.get(id);
    return object && this.#copy(object);
  }

  /** Reloads an object's data from its params; unsaved typing stays. A failing load keeps what
   * the object showed. */
  reload(id: string): Promise<void> {
    return this.#serial(id, async () => {
      const object = this.hub.get(id);
      const type = object && this.#o.types(object.type);
      if (!object || !type) return;
      const view = this.#copy(object);
      const before = structuredClone(view);
      const edits = this.#edits.get(id);
      const typed = edits && edits.n > edits.saved ? before.fields : undefined;
      try {
        await type.load(view, this.#o.context);
        if (typed) view.fields = structuredClone(typed);
      } catch (e) {
        console.warn(`reload ${id}: ${(e as Error)?.message ?? e}`);
        return;
      }
      if (this.hub.get(id) === object) this.#sync(view, before);
    });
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
    const off = this.hub.subscribe(() => this.#call(listener));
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

  /** Refs and subscriber fields: what brings the objects back (JSON). */
  snapshot(): DeclarativeSnapshot {
    return this.hub.list().map((o) => {
      const ref = { id: o.id, type: o.type, params: (o as DeclaredObject).params };
      if (!this.#o.types(o.type)?.autosave) return { ...ref, fields: this.#copy(o).fields };
      const edits = this.#edits.get(o.id);
      return edits && edits.n > edits.saved
        ? { ...ref, fields: this.#copy(o).fields, unsaved: true }
        : { ...ref, fields: {} };
    });
  }

  /** Opens every object of a snapshot; one that no longer loads is dropped. */
  async restore(snapshot: DeclarativeSnapshot): Promise<void> {
    for (const { fields, unsaved, ...ref } of snapshot) {
      // An autosave object's fields come back only as unsaved typing; otherwise `load` wins.
      const drafts = !this.#o.types(ref.type)?.autosave || unsaved ? fields : {};
      await this.open(ref, drafts).catch(() => {});
    }
  }
}
