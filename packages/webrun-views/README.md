# @statewalker/webrun-views

Serves the view objects an app publishes to every subscriber (a React renderer, a CLI, an agent)
as A2UI surfaces over one wire, the statewalker A2UI profile: use it when the same UI must be
shown, edited concurrently and run by people and agents alike, whatever renders it.

Subscribers never see the objects: one object is one surface, and the hub checks, orders and
broadcasts every write and action. It depends on no engine, platform or renderer; the React
renderer is `@statewalker/webrun-views-react`. Used by statewalker-platform (`core.a2ui` and the
platform prototype) and statewalker-fsm. Decided in statewalker-root's ADRs
`ui-objects-and-shared-views` and `a2ui-profile-the-one-wire`; the terms are in this repository's
`GLOSSARY.md`.

```sh
pnpm add @statewalker/webrun-views
```

## Example

A view object, its view type, a hub serving it, and a client stub that writes, runs the action and
reads the surface as text (this is `tests/readme-example.test.ts`, compiled and run by the tests):

```ts
import {
  ClientStub,
  defineViewType,
  serve,
  surfaceText,
  ui,
  ViewHub,
  ViewObject,
} from "@statewalker/webrun-views";
import { afterAll, expect, it } from "vitest";

// A view object: a field people type in, one only the app writes, and an action.
class Greeting extends ViewObject {
  override type = "Greeting";
  constructor(id: string) {
    super(id);
    this.addField("name", { type: "string", title: "Name" }, "");
    this.addField("greeting", { type: "string" }, "");
    this.addAction("greet", "Greet");
  }
}

// Its view type: how to create one, and the A2UI surface it is served as.
const GreetingType = defineViewType<Greeting>({
  type: "Greeting",
  create: (id) => new Greeting(id),
  a2ui: {
    fields: { "/name": "name", "/greeting": "greeting" }, // data path → field
    components: () => [
      ui.card("root", "body"),
      ui.column("body", ["name", "greet", "text"]),
      ui.textField("name", "/name", "Name", { type: "string" }),
      ...ui.button("greet", "Greet", "greet", { primary: true }),
      ui.text("text", { "@path": "/greeting" }),
    ],
  },
});

const hub = new ViewHub(
  { Greeting: GreetingType },
  { access: { canWrite: (by, _object, field) => by === "app" || field !== "greeting" } },
);
hub.handle("Greeting", "greet", ({ hub, object }) => {
  const value = `Hello, ${object.value("name")}!`;
  hub.write({ id: object.id, field: "greeting", value, by: "app" });
  return undefined; // or { refusal: "invalid", detail }
});
hub.publish(new Greeting("hello"));

const { port1, port2 } = new MessageChannel(); // or a Worker, or a wrapped WebSocket
serve(hub, port1); // the server stub, one per connection
const client = new ClientStub("cli-1").connect(port2); // says hello, then receives the surface
await client.write("hello", "/name", "Ada"); // { accepted: true, seq }
await client.run("hello", { name: "greet", context: {} }); // { accepted: true, seq }
console.log(surfaceText(client, "hello"));
// ┌─ hello
// │ Name: [Ada]
// │ [▶ Greet]
// │ Hello, Ada!
// └─
```

- `serve(hub, port)` is the server stub, one per connection; the `ClientStub` is a subscriber's
  end. Both talk over any `Port` (a MessagePort, a Worker, a wrapped WebSocket).
- `hub.publish` sends `createSurface`, `updateComponents` and `updateDataModel` to every
  connection whose subscriber may see the object; `hub.remove` sends `deleteSurface`.
- A view type's `components` and `data` are read when a surface opens. Later changes reach
  subscribers as field writes: a subscriber's (`client.write`) or the app's (`hub.write`, as in
  the handler above).

## Two styles of view type

**`defineViewType`**, for objects with their own state (a run, a request, a form): a class
extending `ViewObject` declares its fields (`addField(name, schema, value, policy)`, the policy
`draft`, `versioned` or `continuous`) and actions (`addAction(name, label, enabled, { submit })`),
and the view type gives `create(id)` and its A2UI form: `fields` (data path → field), `data`
(read-only values beside them), `components` and `events` (A2UI event → action; by default an
event runs the action of its name). An object whose type is not in the hub's types is served with
a generic form (a TextField per field, a Button per action).

**Declarative view types** (`@statewalker/webrun-views/declarative`), for objects reloaded from a
resource (an editor): plain data over a copy of the object's values. Both styles run on one
`ViewHub`. This is `tests/readme-declarative.test.ts`:

```ts
import { serve, ui } from "@statewalker/webrun-views";
import { type DeclarativeType, DeclarativeViews } from "@statewalker/webrun-views/declarative";
import { expect, it } from "vitest";

// The host's context: what `load` and the actions read and write resources with.
interface Files {
  read(uri: string): Promise<string>;
  write(uri: string, text: string): Promise<void>;
}

const Editor: DeclarativeType<Files> = {
  type: "editor",
  fields: ["text"], // subscribers write these (drafts)
  data: ["title"], // only the app writes these
  async load(view, files) {
    view.data.title = view.params.uri;
    view.fields.text = await files.read(view.params.uri);
  },
  components: () => [
    ui.column("root", ["title", "text"]),
    ui.text("title", { "@path": "/title" }),
    ui.textField("text", "/text", "Text", { type: "string" }, { long: true }),
  ],
  actions: {
    save: ({ object, context }) => context.write(object.params.uri, object.fields.text),
  },
  watches: (view, uri) => uri === view.params.uri, // reloaded by `resourceChanged(uri)`
  autosave: "save", // runs once a subscriber's typing pauses
};

const store = new Map([["notes/a.md", "# A"]]);
const files: Files = {
  read: async (uri) => store.get(uri) ?? "",
  write: async (uri, text) => void store.set(uri, text),
};
const views = new DeclarativeViews({
  types: (type) => (type === "editor" ? Editor : undefined),
  context: files,
});
await views.open({ id: "a", type: "editor", params: { uri: "notes/a.md" } });
const { port1 } = new MessageChannel();
serve(views.hub, port1); // a ViewHub like any other
const saved = views.snapshot(); // [{ id: "a", type: "editor", params, fields: {} }]: store it,
// and `views.restore(saved)` reopens the objects after a restart
```

- `load` and the actions work on a plain copy `{ id, type, params, data, fields }`; what they
  change is written back by "app", so every connection gets only the changed paths. Those writes
  are compare-and-set: a key lands only if the object still holds the value the action or reload
  started from, so a subscriber's write made while it ran stands. Every action reloads the object
  after it runs; "close" is every object's action.
- An action publishes while it runs with `await flush()`: what it changed so far (`busy`, a
  partial result) reaches every subscriber now, compare-and-set like the end's writes. A long
  run (an agent's turn) streams this way: throttled writes (about every 100 ms) of a small value
  at its own path (`current`), never the growing list itself, which is written once at the end.
  After the action ends, a kept `flush` writes nothing.
- `C` is the host's context (`context`, or `actionContext(by)` per run). Nothing of the host is
  known here.
- `readOnly(clientId)`: subscribers that write no field and run no action.
- `autosave`: the action runs once a subscriber's typing pauses (`autosaveMs`, 500 ms by default);
  until then, a reload keeps what was typed, and "close" saves first. When a reload finds the
  resource changed under typing not yet saved, autosave stops and the object shows a conflict
  (`/conflict`, drawn by `conflictBanner`): `keepMine` saves the typing over the change,
  `takeTheirs` drops it. "close" during a conflict saves nothing.
- `continuous: ["camera"]` names the fields subscribers write many times a second (a map's center
  and zoom, a slider while it is dragged), each one value at `/<name>`. They are in `view.fields`
  beside the drafts, but they are no typing: the client keeps one write of each in flight and
  sends only the newest after it, and no write of one starts an autosave or makes a conflict. A
  value that is one connection's own, as what it looks at, belongs in its connection view (see
  below).
- `resourceChanged(uri)` reloads the objects whose `watches` match; `prune()` removes the objects
  whose type is gone; `snapshot()` / `restore()` keep the refs and the subscriber fields, and each
  object reloads its data when reopened. An `autosave` object keeps its drafts only while they
  hold unsaved typing (then autosaved after the restore, or a conflict when the resource changed
  while asleep): saved fields are read again by `load`, so a write to the resource made meanwhile
  stays.
- `subscribeSnapshot(listener)` calls `listener` whenever what `snapshot()` returns may have
  changed, a save that covered typing included (it changes no field): a host that stores the
  snapshot to survive a sleep stores it there, not on the hub's events alone. A change of a
  connection view, which no snapshot holds, calls nobody.

## Long lists and per-connection state

A long list (a folder of 100 000 files) is never sent whole, and what one connection shows of a
shared object is never a field of that object, which every connection shares: two tabs would
scroll each other. The convention (statewalker-root's ADR `surface-data-and-editor-races`,
decision 6):

- **A window plus `scroll`.** The app keeps the whole list (computed once and cached until what it
  is made of changes); the surface holds a window of it: `rows` from `offset`, of `total`. The
  page draws a list as tall as `total`, only the rows on screen, and runs a `scroll {start, count}`
  action when what it shows leaves the window it holds. It asks for what it shows and some around
  it (a few dozen rows), never the whole list.
- **The cap.** One window holds at most **1000 rows**: the app cuts a `scroll` that asks for more,
  so no subscriber can make it send the whole list. A first window, before any scroll, is a page or
  two (the explorer's: 200 rows).
- **Per connection.** The window is one connection's: it lives in a **connection view**, a view
  object of that connection's own beside the shared one, opened with `of` (the shared object) and
  `client` (the connection's client id), its id `connectionViewId(of, client)`
  (`<object>@<client>`). Only that connection sees, writes and runs it; it reloads after every
  change of its object (so its rows follow a shared filter or selection), goes with the object and
  with the connection (`disconnected(client)`, which a host calls when the client's last
  connection ends), and is never in the snapshot. The shared object's own `scroll` opens it on a
  connection's first scroll (its `by` is the client id), and passes on a later one sent before the
  page had its view; a page finds it among its surfaces by `connectionViewOf(id)?.of`, since it is
  sent only its own, and runs the next scrolls on it.

This is `tests/connection-views.test.ts`, where two subscribers scroll one list independently:

```ts
/** The most rows one window holds, whatever a subscriber asks for. */
const MAX_WINDOW = 1000;
/** The window a scroll asks for, cut to the cap. */
const windowOf = (input: { start?: unknown; count?: unknown }) => ({
  start: Math.max(0, Math.floor(Number(input.start) || 0)),
  count: Math.max(1, Math.min(MAX_WINDOW, Math.floor(Number(input.count) || 0))),
});

/** The shared list: its length, a filter every connection shares. */
const List: DeclarativeType<Ctx> = {
  type: "list",
  fields: ["filter"],
  data: ["total"],
  async load(view, ctx) {
    view.fields.filter ??= "";
    view.data.total = ctx.items.filter((i) => i.includes(view.fields.filter)).length;
  },
  components: () => [ui.text("root", { "@path": "/total" })],
  actions: {
    // The page's first scroll, before it has a view of its own: opens it.
    async scroll({ object, input, by, context }) {
      const id = connectionViewId(object.id, by);
      // a later scroll, sent before the page had its own view: run there
      if (context.views?.get(id)) {
        await context.views.hub.run({ id, action: "scroll", by, input });
        return;
      }
      await context.views?.open(
        { id, type: "list-window", of: object.id, client: by },
        { window: windowOf(input) },
      );
    },
  },
};

/** One connection's window of the list: what it asked for, and those rows. */
const ListWindow: DeclarativeType<Ctx> = {
  type: "list-window",
  fields: ["window"],
  data: ["offset", "rows"],
  async load(view, ctx) {
    view.fields.window ??= { start: 0, count: 2 };
    const list = view.of ? ctx.views?.get(view.of) : undefined;
    const filter = String(list?.fields.filter ?? "");
    const { start, count } = view.fields.window;
    view.data.offset = start;
    view.data.rows = ctx.items.filter((i) => i.includes(filter)).slice(start, start + count);
  },
  components: () => [ui.text("root", { "@path": "/offset" })],
  actions: {
    async scroll({ object, input }) {
      object.fields.window = windowOf(input);
    },
  },
};
```

## Writes

A client writes a field's whole value at its data-model path; the hub checks and orders it, and
answers the writer only:

```ts
const outcome = await client.write("form", "/name", "Zurich");
// → { accepted: true, seq }  or  { accepted: false, refusal, detail }
```

- On the wire a write is `callAgentFunction` of the catalog function `setData` with
  `{ path, value, base? }`, its call id `<session>-<n>`. The answer is `agentFunctionResponse`:
  `{ seq, duplicate? }`, or an error whose `code` is the refusal.
- Every subscriber, the writer included, receives the new value at the field's path and then the
  object's new version at `/meta/version`.
- Refusals: `gone` (no such object, or a surface this connection does not show), `not-writable`
  (the path is not a field's own path), `invalid` (the value does not fit the field's schema, or
  the call is not a `setData` with a path and a value), `stale` (a versioned field changed by
  someone else since the writer's `base`), `too-large` (the value is above the wire's cap; see
  "Size on the wire").
- **Versioned** fields: the first write against a version wins. The client stub sends the
  version it shows (at the profile's `versionPath`, `/meta/version`) as `base`; the hub refuses
  the write `stale` when someone else (another client, or another session of the same client)
  changed a versioned field of the object after it, published it again, or changed it from an
  action's handler. Edits of drafts and continuous fields never make anything stale: they merge
  per field, the last writer winning. The writer's own earlier writes never make it stale. A versioned
  `setData` without a base is refused `stale`; the app's own writes (`hub.write` without a base)
  are not checked. An app write derived from a subscriber's write names it as its `cause`
  (`{ by, session }`, both on the `field` event of `ViewHubEvent`), and counts as that writer's own change. The
  hub's change log (see "Restart and reconnect") remembers who made each change and under which
  policy; a base older than the log is refused `stale`, conservatively, unless no change that
  counts happened since it.
- **Drafts**: the last writer wins. A draft holds what is being
  typed, so only the kind of value is checked: the schema's type, any text for a scalar field
  (`48.` in a number field), or null. Ranges, lengths and required properties wait for a submit.
- **Continuous** fields (a map's center and zoom): one value written whole, so it never tears;
  the last writer wins. The hub checks the whole value against the schema (type, required
  properties, ranges); null only where the schema is nullable.
- A2UI 1.0 deletes the key an `updateDataModel` with a null value names, so a field whose value is
  null reads as absent (undefined) on the client: treat null and absent alike.
- The client stub shows its own write at once, as a pending layer over the server's value, until
  the answer arrives. Updates that arrive before the answer are older than the write (one ordered
  connection), so they stay hidden. A refused write drops its layer and is kept in
  `client.refusals`, for that client only. `client.hasPending(surfaceId?, path?)`,
  `client.serverModel(surfaceId)`.
- On a continuous path the client stub keeps one write in flight: a newer write waits behind it
  and goes out when its answer arrives, and a write that replaces the waiting one resolves it at
  once as `{ accepted: true, seq: 0, coalesced: true }` (never sent).
- A re-sent call id of a writer session at or below its last applied one is answered `duplicate`
  and not applied again, while that write is in the change log (also across a restart).

## Actions

```ts
hub.handle("Form", "submit", ({ hub, object, input, by }) => {
  hub.remove(object.id); // a handler may remove its own object: its runner still hears
  hub.publish(new Result("r"));
  return undefined; // or { refusal: "invalid" | "stale", detail }
});
await hub.run({ id: "form", action: "submit", by: "app" }); // → Outcome
```

- `hub.run` refuses `gone` (no such object or action, or one its runner may not see), `disabled`, `stale` (a versioned field changed by someone
  else since `base`, checked like a versioned write: another member's typing in a draft never
  refuses a submit), `unhandled` (no handler for the object's
  type), and `invalid`: an action added with `{ submit: true }` runs only when every field's value
  fits its full schema (required, ranges, lengths, types; a number field takes text that reads as
  a number), and a handler may refuse. Runs of one object run one at a time (handlers may be
  async), so of two runs on the same version the first wins and the second sees its changes.
- The server stub passes `requireBase` with a subscriber's writes and runs: a versioned write or
  a submit without a `base` is refused `stale`, after the access, field, enabling and handler
  checks (so a read-only field still answers `not-writable`, a disabled submit `disabled`).
- On the wire an action is a standard A2UI `action`. `defineViewType`'s `a2ui.events` maps events
  to actions (by default an event runs the action of its name). `ui.button` puts
  `base: {"@path": "/meta/version"}` in its event's context; the other context values are the
  handler's `input`. A run without a `base` (a plain A2UI button) is not checked for staleness,
  except a submit, which is refused `stale`. The client stub's `run(surfaceId, { name, context })` adds an `actionId`
  (`<session>-<n>`) in `metadata.extensions.sw_views` and shows the run `running` at
  `/meta/actions/<event>` until its outcome arrives.
- The outcome goes to the runner only: at `/meta/actions/<event>` (`{ status, error, actionId }`,
  shown by `ui.notice`) while the surface is still there, and as the `agentFunctionResponse` to its
  actionId, so a run that removed its own surface still reports. `client.lastRun(surfaceId, event)`.
- `ui.textField` turns a field's schema into A2UI `checks` (`required`, `numeric(min, max)`,
  `length(min, max)`) and a variant (`number`, `longText`): people's renderers show them, agents
  read them as the field's schema.
- `ui.choicePicker(id, path, label, options, { multiple?, required? })` binds a ChoicePicker to a
  field holding a list of strings (one, or several with `multiple`); `ui.checkBox(id, path,
  label)` a CheckBox to a boolean field. `ui.callButton(id, label, call, args)` is a Button whose
  action calls a client function (`openFile`, `uploadFile`).
- Layout and display: `ui.card`, `ui.row` and `ui.column` (their children a list of ids, or a
  template `{ componentId, path }` drawn once per item of an array; layout `props` such as
  `align`), `ui.text`, `ui.divider`, `ui.image(id, url, props?)`; `ui.button(id, label, event, {
  variant?, context?, base? })` sends `context` with `base` (unless `base: false`), `ui.action(event,
  context)` is an app component's action; `ui.component(id, type, props)` builds any
  other component, an app's own included. The types are A2UI 1.0's: `A2uiComponent`,
  `DataBinding`, `Bound<T>`, `ButtonVariant`, `ServerFrame`, `ActionFrame`.

## Schema forms

`formFromSchema(schema, { path, idPrefix?, labels?, long?, files? })` generates an input per
property of a JSON Schema object, bound at `<path>/<key>` (the key escaped), with id
`<idPrefix><key>` (`input_` by default): a string enum is a ChoicePicker of one, a boolean a
CheckBox, a string or a number a TextField with the schema's checks (`long`: long text; the
property's `description` its placeholder), and an array of files a Button calling `uploadFile` on
the path with the `files` limits. It returns `{ ids, components }`: place the ids in a container of
your own, around the app's other components (a heading, buttons, notices).

```ts
const form = formFromSchema(answerSchema, { path: "/draft" });
const components = [ui.card("root", "body"), ui.column("body", [...form.ids, "buttons"]), ...form.components, …];
```

What an input holds is not always the property's value, so the fields under `path` are typed by
`inputSchema(property)` (a list for a choice or files), and values cross with
`toInput(property, value)` and `fromInput(property, raw)` (a choice's list as its item, a number's
text as a number, staged uploads as `{ upload }` references, an empty input as undefined).

## Restart and reconnect

```ts
const text = hub.serialize(); // one JSON string
const hub2 = ViewHub.restore(text, viewTypes, { access });
handleActions(hub2); // handlers are code: bind them again
client.connect(newPort); // hello with its surfaces, then re-sends
```

- The snapshot holds every object (its fields' values, drafts included, its actions, data and
  version), the hub's sequence and its change log. `restore` creates each object with its view
  type's `create(id)` and assigns the snapshot with `ViewObject.fromJSON` (fields and actions the
  snapshot does not name keep the defaults `create` gave them); an object whose type is not in
  `types` restores as a plain `ViewObject` with its fields and actions, served with the generic
  form. Action handlers and the access policy are not in the snapshot.
- **The change log** keeps the hub's last changes, 15 minutes or 1000 entries, whichever is
  reached first (by `Date.now`: fake timers in tests). It serves the stale check (who changed a
  versioned field of the object since a base; a base older than the oldest kept entry is refused
  `stale` when a change that counts happened since it) and duplicate
  re-sends (a writer session's last applied write id). An evicted write no longer deduplicates: a
  re-send after it is applied again.
- **Reconnect.** `client.connect(port)` again (a new port) keeps the client's surfaces and says
  `hello` with them as `knownSurfaces`. The server stub resumes each one still there and visible
  with `updateComponents` and `updateDataModel` `/` (never `createSurface` again: web_core refuses
  a surface id it already has), sends `deleteSurface` for each one gone or now hidden, and creates
  the new ones. The client then re-sends its writes still waiting for an answer with their
  original call ids: one the hub already applied is answered `duplicate`, one it never received is
  applied once. Runs still waiting for their outcome are not re-sent (runs are not idempotent):
  each settles at once as `{ accepted: false, interrupted: true, detail }` (client-side only,
  never on the wire), its `running` status is dropped, and the action may or may not have run. A
  surface's profile (its policies) is the one sent when it was created.
- **Snapshot format, migration and rollback.** The snapshot is a new storage format:
  `{ format: "statewalker.webrun-views.hub", formatVersion: 1, seq, objects, log }`. Restoring
  another format, an unknown format version or a malformed snapshot throws a clear error
  (`hub snapshot: unknown format version 2 (this hub reads version 1)`) and builds nothing. No
  earlier format exists, so no migration is needed. Rollback means discarding the snapshot: the
  app's publishers rebuild the UI, and subscribers reconnect as late subscribers.

## Reading surfaces without a renderer

`resolveSurface(client.surface(id))` resolves a surface's component tree from its components and
data model alone (no DOM, no web_core): bound props resolved (`paths` keeps where each is bound),
`formatString` applied, a Button's `action` with its resolved context, and each component's
`checks` evaluated as web_core evaluates `required`, `numeric` and `length` (`problems` lists the
failing messages). `evaluateCheck(call, args)` evaluates one check. CLIs and agents read surfaces
with it.

## Text rendering

`clientText(client, options?)` prints every surface a client shows, `surfaceText(client,
surfaceId, options?)` one of them, as text for CLIs and logs: from the surface's components and
data model alone (`resolveSurface`; no DOM, no web_core). One box per surface:

```
┌─ form
│ ▌ Describe a place
│ Name*: [Louvre]
│ Latitude* (-90..90): [120] ~  ⚠ Latitude must be a number from -90 to 90
│ [▶ Submit]   [ Reset view ]
│ ! invalid: lat must be from -90 to 90
└─
```

- Headings (`## …`) print `▌ …`; `*` marks a required field, `(min..max)` a numeric range, `~` a
  write of this client waiting for its answer, `⚠` the first failing check of a non-empty value,
  `(read-only)` a component marked read-only. A Row prints on one line.
- Buttons print `[ label ]`, the primary one `[▶ label]`. A notice prints `! …` for the `error`
  tone (a run's refusal, which only its runner's surface holds), `[tone] …` for another tone.
- `options.components` prints an app's own components (or replaces a built-in printer):
  `{ Map: (node, ctx) => string[] }`, with `ctx.render(child)` and `ctx.pending(path)`. A
  component with no printer prints a generic line `<Type id>`, then its children.
- The client is any `TextClient` (`surfaceIds`, `surface`, `hasPending`): the `ClientStub` is one.
  A write refused to this client (`client.refusals`) is not printed: only what the surface's data
  model holds is.

## Continuous binding

`bindSurfaceValue` binds any widget (no DOM needed) to a continuous field of a surface:

```ts
const { binding, dispose } = bindSurfaceValue<MapViewState>(client, "map", "/view", {
  apply: (v) => widget.setView(v), // shows a value; the widget's events during it are ignored
  equals: (a, b) => sameView(a, b), // default: equal JSON
  throttleMs: 50, // the default
});
widget.on("movestart", () => binding.begin());
widget.on("move", () => binding.move(widget.getView()));
widget.on("moveend", () => binding.end(widget.getView()));
```

- It is fed the value as shown (the server's, with this client's pending writes over it), so the
  client's own writes never come back as a remote change, and applying a value never writes it.
- During a gesture, remote values are deferred. If the gesture wrote, its final value wins: the
  deferred value is dropped, and the final value is written again when it equals the gesture's
  last write but a different remote value arrived after it (so it is later in the hub's order).
  If the gesture wrote nothing, the deferred value is applied.
- Moves are written at most once per `throttleMs` (the trailing one included); `end` writes the
  final value at once. Timing uses `Date.now` and `setTimeout` (fake timers in tests).
- `binding.setFollow(false)` unlinks the widget (a local view, never published);
  `setFollow(true)` jumps back to the shared value. `binding.quiet(fn)` runs other programmatic
  changes of the widget without writing.

## Access

The hub takes an access policy, asked per subscriber (its `hello.clientId`) and per writer (a
write's `by`, the app's own writes included):

```ts
const hub = new ViewHub(types, {
  access: {
    canSee: (clientId, object) => object.id !== "ops-note" || clientId.startsWith("ops"),
    canWrite: (clientId, object, field) => !(clientId.startsWith("agent") && field === "view"),
  },
});
```

- **Default: without a policy (or without one of its checks) every subscriber sees every object
  and may write every field.**
- A hidden object is never sent to that subscriber. A write to it is refused `gone`, the same
  answer as for an object that does not exist (also from `hub.write`).
- A write `canWrite` forbids is refused `not-writable` (also from `hub.write`).
- A run `canRun(clientId, object, action)` forbids is refused `not-writable` and runs no handler
  (also from `hub.run`). The action's button is not yet marked disabled for that subscriber
  (statewalker/statewalker-shared#76).
- **Who a subscriber is** is its `hello.clientId` unless the server says otherwise:
  `serve(hub, port, { clientId: (claimed) => userOf(request) })` puts the server's own answer
  (an authenticated user's id) in its place, so a client cannot take another's id and its rights.
  A mapper that gives no id (not a non-empty string) refuses the connection.
- A field the subscriber may not write is left out of its surface's `sw_views` policies, and each
  component bound to the field's path is marked read-only, so people and agents do not try:
  `metadata.extensions.sw_views.readOnly: true`. A2UI 1.0's basic catalog has no read-only or
  disabled flag (its components are strict), so the mark rides in the extension point every
  component has; renderers show such a component disabled.
- The policy is asked again on each change of an object: an object a change hides is deleted from
  that connection (`deleteSurface`), and one a change shows is opened. What may be written is
  decided when a surface opens; a write is always checked when it arrives.

## Frames

A frame crosses a port as JSON text, and only `wire/port.ts` encodes and decodes it:
`frameText(frame)` and `parseFrameText(text)` (undefined for text that is not JSON),
`sendFrame(port, frame)` and `onFrames(port, handle)` (text that is not JSON is dropped). An
adapter that rewrites frames between a port and a stub (a relay, a recorder) uses these four
rather than its own `JSON.stringify`. The frames are A2UI 1.0's (`ServerFrame`, `ActionFrame`)
plus the profile's `hello` and `setData` calls (`ClientFrame`).

## Size on the wire

Values travel whole, so large or binary content goes **by reference**: a `uri` the app serves
(the platform's content route), never the bytes in the data model (ADR
surface-data-and-editor-races, decision 2). The stubs guard it, measuring each value as its JSON
text in UTF-8 bytes (`valueBytes`):

- above `WIRE_WARN_BYTES` (256 KiB) a value goes through, and the server stub reports it to
  `onOversize` (by default a console warning);
- above `WIRE_MAX_BYTES` (960 KiB, below the 1 MiB WebSocket frame of Cloudflare Workers) it never
  goes on the wire. A client's write or run is refused `too-large` to its writer: by the client
  stub before sending, and by the server stub when another client sends one. An app's value is
  left out of the surface (not sent; the object's version still is), and the server stub reports
  it (by default a console error), so the cap is never hit silently. A client never overwrites a
  value it was not sent: when the surface opens with one, that field is read-only for it, and a
  write to it is refused `stale` until a value that fits arrives.
- a value is a top-level entry of a surface's data model (a field's path may lie inside one): a
  field inside a withheld value, or holding one, is withheld with it. A surface whose values fit
  one by one but not in one frame opens with a frame per value, and its version last, so no write
  is based on it before every value arrived.

## Modules

Every name the package exports, by module (`src/<module>`). `tests/readme.test.ts` fails when this
list and the entry points (`src/index.ts`, `src/declarative/index.ts`) differ.

### `objects`

View objects and view types.

- `ViewObject` — a reactive, serializable object an app publishes: `id`, `type`, `version`,
  `title`, `data`, `fields`, `actions`; `addField`, `addAction`, `value(field)`, `toJSON`,
  `fromJSON`.
- `Field`, `Action` — a writable value (`name`, `label`, `schema`, `value`, `policy`,
  `required`) and a named act (`name`, `label`, `enabled`, `submit`).
- `FieldPolicy` — `"draft" | "versioned" | "continuous"`.
- `FieldSchema` — the subset of JSON Schema a field is typed by.
- `JsonObject` — a plain JSON object.
- `ViewType`, `ViewTypes`, `defineViewType` — a kind of view object (`type`, `create(id)`,
  `a2ui`), view types by name, and the typed identity that declares one.
- `draftProblem`, `submitProblem`, `continuousProblem` — why a value cannot be a field's draft,
  submitted value or continuous value (undefined when it can).
- `isEmptyValue` — absent, null or empty text.

### `hub`

The authority over published view objects.

- `ViewHub` — publishes and removes objects (`publish`, `remove`, `get`, `list`), checks and
  applies writes (`write`) and runs (`run`, `handle`) in one ordered sequence (`seq`), broadcasts
  them (`subscribe`), and serializes (`serialize`, `ViewHub.restore`).
- `ViewHubOptions` — `{ access }`.
- `ViewHubEvent` — a change: `published`, `field` (with its writer and `cause`), `removed`.
- `FieldWrite`, `ActionRun` — a write of one field's whole value, a run of an action.
- `Outcome`, `Refusal` — a write's or run's answer, and the refusal codes (`stale`, `invalid`,
  `not-writable`, `gone`, `disabled`, `unhandled`, `too-large`).
- `ActionHandler`, `ActionContext`, `ActionRefusal` — an action's handler, what it gets
  (`hub`, `object`, `input`, `by`), and how it refuses.
- `AccessPolicy` — `canSee`, `canWrite`, `canRun`, asked per subscriber and per writer.

### `wire`

The stubs and the frame codec.

- `serve`, `ServeOptions` — the server stub over a port: `clientId` puts the server's own id in
  place of the claimed one, `catalogId`, `onFrame` (every frame in and out, for logs),
  `onOversize` (each value above the warning, sent or refused; default: the console).
- `ClientStub`, `ClientStubOptions` — a subscriber's end: `connect`, `surfaceIds`, `surface`,
  `write`, `run`, `hasPending`, `serverModel`, `refusals`, `lastRun`, `onChange`.
- `ClientSurface`, `ClientChange` — a surface as the client stub holds it, and what changed.
- `WriteOutcome`, `RunOutcome`, `WriteRefusal` — a write's answer (`coalesced` when replaced
  before it was sent), a run's (`interrupted` by a reconnection), a refused write kept in
  `refusals`.
- `ActionEvent` — an A2UI event to run on a surface.
- `Port` — what the stubs talk over: `postMessage` and "message" events.
- `frameText`, `parseFrameText`, `sendFrame`, `onFrames` — the frame codec (see "Frames").
- `valueBytes`, `WIRE_WARN_BYTES`, `WIRE_MAX_BYTES`, `OversizeReport` — the size guard (see
  "Size on the wire"): a value's JSON text in UTF-8 bytes, the warning (256 KiB) and the cap
  (960 KiB), and what `onOversize` gets.

### `a2ui`

The A2UI profile: its constants and frames, the component builders, a view type's form, and
reading surfaces without a renderer.

- `ui` — the component builders: `card`, `row`, `column`, `text`, `divider`, `image`, `notice`,
  `textField`, `choicePicker`, `checkBox`, `button`, `callButton`, `action`, `component` (ids
  are always UAX #31 identifiers).
- `bind`, `DataBinding`, `Bound` — a binding `{ "@path": path }`, and a value or a binding.
- `Children` — a container's children: ids, or a template drawn once per item of an array.
- `A2uiComponent`, `ButtonVariant`, `FunctionCall` — A2UI 1.0's component, Button variants and a
  function call in a property.
- `A2uiForm` — a view type's A2UI form: `components`, `fields`, `data`, `events`.
- `A2UI_VERSION`, `VIEWS_CATALOG_ID`, `PROFILE_KEY`, `VERSION_PATH`, `SET_DATA` — the profile's
  constants: `"1.0"`, the catalog the surfaces name, `sw_views`, `/meta/version`, `setData`.
- `SurfaceProfile`, `ActionProfile` — the profile in a surface's and an action's metadata.
- `ServerFrame`, `ClientFrame`, `Hello`, `CallAgentFunction`, `ActionFrame` — the frames.
- `SetDataArgs`, `WriteAck`, `parseCallId` — a write's arguments and answer, and a call id
  `<session>-<n>`.
- `ActionStatus`, `actionStatusPath` — a run's outcome at `/meta/actions/<event>`.
- `resolveSurface`, `SurfaceContent`, `SurfaceNode`, `CheckResult`, `walkTree`,
  `evaluateCheck` — the DOM-free surface tree (see "Reading surfaces without a renderer").
- `surfaceText`, `clientText`, `TextClient`, `TextOptions`, `TextContext`, `ComponentText` — the
  text rendering (see "Text rendering").

### `forms`

Schema forms (see "Schema forms").

- `formFromSchema`, `FormOptions`, `SchemaForm` — the inputs of a JSON Schema object's
  properties, `{ ids, components }`.
- `FormSchema`, `FormProperty`, `FormValueProperty`, `FormFilesProperty` — the schema a form is
  generated from.
- `inputSchema`, `toInput`, `fromInput` — what an input holds, and a value to and from it.
- `formInputPath` — the data path of a property's input.

### `bindings`

The DOM-free binding of a widget to a continuous field (see "Continuous binding").

- `bindSurfaceValue`, `SurfaceBinding`, `SurfaceBindingOptions` — binds a widget to a surface's
  continuous field through a client stub.
- `ContinuousBinding`, `ContinuousBindingOptions` — the binding itself: `begin`, `move`, `end`,
  `remote`, `setFollow`, `quiet`.

### `declarative`

`@statewalker/webrun-views/declarative`: declarative view types (see "Two styles of view type").

- `DeclarativeViews`, `DeclarativeViewsOptions` — runs the types on its `hub`: `open`, `get`,
  `reload`, `resourceChanged`, `remove`, `disconnected`, `prune`, `snapshot`, `restore`,
  `subscribeSnapshot`.
- `DeclarativeType` — a type as data: `fields`, `data`, `load`, `components`, `actions`,
  `watches`, `autosave`.
- `DeclarativeActionContext` — what an action gets: `object`, `input`, `by`, `context`, and
  `flush()`, which publishes what it changed so far while it still runs.
- `ViewCopy`, `ViewRef`, `DeclarativeSnapshot` — the copy `load` and actions work on, how to open
  an object, and what brings the objects back.
- `connectionViewId`, `connectionViewOf` — a connection view's id (`<object>@<client>`), and the
  object and client an id names (see "Long lists and per-connection state"); `ViewRef.of` and
  `ViewRef.client` open one, `DeclarativeViews.disconnected(client)` removes a connection's.
- `conflictBanner`, `DeclarativeConflict` — an autosave type's conflict: when its resource changes
  while typing is unsaved, autosave stops and `/conflict` holds one item until the `keepMine`
  action saves the typing over it or `takeTheirs` drops the typing and reads it again;
  `conflictBanner(id, labels)` draws that item with "Keep mine" and "Take theirs" buttons (texts
  replaceable by `labels`, bindings included).
