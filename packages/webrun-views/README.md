# @statewalker/webrun-views

View objects an app publishes, served to every subscriber (a renderer, a CLI, an agent) as A2UI
surfaces through the statewalker A2UI profile. Subscribers never see the objects: one object is one
surface. Decided in statewalker-root's ADRs `ui-objects-and-shared-views` and
`a2ui-profile-the-one-wire`; the terms are in this repository's `GLOSSARY.md`.

```sh
pnpm add @statewalker/webrun-views
```

## Usage

```ts
import {
  ClientStub,
  defineViewType,
  serve,
  ui,
  ViewHub,
  ViewObject,
} from "@statewalker/webrun-views";

class Note extends ViewObject {
  override type = "Note";
  constructor(id: string, text: string) {
    super(id);
    this.data = { text };
  }
}

const NoteType = defineViewType<Note>({
  type: "Note",
  create: (id) => new Note(id, ""),
  a2ui: {
    fields: {},
    data: (note) => ({ text: note.data.text }),
    components: () => [ui.card("root", "text"), ui.text("text", { "@path": "/text" })],
  },
});

const hub = new ViewHub({ Note: NoteType });
const { port1, port2 } = new MessageChannel();
serve(hub, port1); // the server stub, one per connection
const client = new ClientStub("cli-1").connect(port2); // says hello, then receives surfaces
hub.publish(new Note("note", "Hello")); // createSurface + updateComponents + updateDataModel
hub.remove("note"); // deleteSurface
```

## Declarative view types

`@statewalker/webrun-views/declarative` runs view types described as plain data, for objects
reloaded from a resource (an editor). `defineViewType` stays the way for objects with their own
state (a run, a request). Both run on one `ViewHub`.

```ts
import { type DeclarativeType, DeclarativeViews } from "@statewalker/webrun-views/declarative";

const Note: DeclarativeType<Ctx> = {
  type: "note",
  fields: ["text"], // subscribers write these (drafts)
  data: ["title"], // only the app writes these
  load: async (view, ctx) => {
    view.data.title = await ctx.title(view.params.uri);
  },
  components: () => [ui.column("root", ["title", "text"]) /* … */],
  actions: {
    save: async ({ object, context }) => context.save(object.params.uri, object.fields.text),
  },
  watches: (view, uri) => uri === view.params.uri,
  autosave: "save",
};
const views = new DeclarativeViews({
  types: (t) => (t === "note" ? Note : undefined),
  context: ctx,
});
await views.open({ id: "n1", type: "note", params: { uri } });
serve(views.hub, port);
```

- `load` and the actions work on a plain copy `{ id, type, params, data, fields }`; what they
  change is written back by "app", so every connection gets only the changed paths. Every action
  reloads the object after it runs; "close" is every object's action.
- `C` is the host's context (`context`, or `actionContext(by)` per run). Nothing of the host is
  known here.
- `readOnly(clientId)`: subscribers that write no field and run no action.
- `autosave`: the action runs once a subscriber's typing pauses (`autosaveMs`); until then, a
  reload keeps what was typed, and "close" saves first.
- `resourceChanged(uri)` reloads the objects whose `watches` match; `snapshot()` / `restore()` keep
  the refs and the subscriber fields, and each object reloads its data when reopened. An
  `autosave` object keeps its fields only while they hold unsaved typing (then autosaved after the
  restore): saved fields are read again by `load`, so a write to the resource made meanwhile stays.
- `subscribeSnapshot(listener)` calls `listener` whenever what `snapshot()` returns may have changed,
  a save that covered typing included (it changes no field): a host that stores the snapshot to
  survive a sleep stores it there, not on the hub's events alone.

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
  someone else since the writer's `base`).
- **Versioned** fields: the first write against a version wins. The client stub sends the
  version it shows (at the profile's `versionPath`, `/meta/version`) as `base`; the hub refuses
  the write `stale` when someone else (another client, or another session of the same client)
  changed the object after it. The writer's own earlier writes never make it stale. A versioned
  `setData` without a base is refused `stale`; the app's own writes (`hub.write` without a base)
  are not checked. An app write derived from a subscriber's write names it as its `cause`
  (`{ by, session }`, both on the `field` event of `ViewHubEvent`), and counts as that writer's own change. The
  hub's change log (see "Restart and reconnect") remembers who made each change; a base older
  than the log is refused `stale`, conservatively.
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

- `hub.run` refuses `gone` (no such object or action, or one its runner may not see), `disabled`, `stale` (changed by someone
  else since `base`, checked like a versioned write), `unhandled` (no handler for the object's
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
  reached first (by `Date.now`: fake timers in tests). It serves the stale check (who changed the
  object since a base; a base older than the oldest kept entry is refused `stale`) and duplicate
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

## Folders

- `objects`: `ViewObject`, `Field`, `Action`, `defineViewType`.
- `hub`: `ViewHub`, which publishes and removes objects, checks and applies writes and runs
  actions, in one ordered sequence.
- `wire`: the server stub `serve` and the `ClientStub`, over a MessagePort-like `Port`; a
  frame's text is `frameText` / `parseFrameText`, sent with `sendFrame` and read with `onFrames`
  (for an adapter that rewrites frames between a port and a stub).
- `a2ui`: the profile's constants and frames, the `ui.*` component helpers (their ids are always
  UAX #31 identifiers), the generic fallback form of an object with no declared view type, and
  the DOM-free surface tree resolver with the checks' evaluation, and the text rendering.
- `forms`: `formFromSchema`, `inputSchema`, `toInput`, `fromInput`: schema forms.
- `bindings`: `ContinuousBinding` and `bindSurfaceValue`, the DOM-free binding of a widget to a
  continuous field.
