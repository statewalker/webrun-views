# @statewalker/webrun-views

## 0.3.0

### Minor Changes

- 6d7441e: `DeclarativeViews.subscribeSnapshot(listener)`: called whenever what `snapshot()` returns may have changed. That covers an object opened or removed, a field written, and a save that covered typing. A save changes no field when the reload reads back what was typed, so the hub's own events miss it. A host that stores the snapshot to survive a sleep stores it there. Storing on hub events alone kept typing that was already saved marked `unsaved`, so a wake autosaved it over a write made to the resource while asleep.

## 0.2.1

### Patch Changes

- 1f6c19c: `DeclarativeViews` restore no longer writes stale text back: an `autosave` object's snapshot keeps its fields only while they hold typing not yet saved (`unsaved: true`). Fields without unsaved typing, including those in snapshots written before this fix, are not restored: `load` reads them again. Before this, waking the runtime autosaved the snapshot's old text over a write made to the resource while it slept.

## 0.2.0

### Minor Changes

- 09558bf: `@statewalker/webrun-views/declarative`: declarative view types (`DeclarativeType`, `DeclarativeViews`), run on a `ViewHub`, generic in the host's context. They load from params, write back what changed, autosave, reload on watched resource changes, and snapshot and restore. Moved from the statewalker-platform prototype.
- 44c9e89: The wire's frame codec is public: `frameText` and `parseFrameText` (a frame as the text a port carries, and back), `sendFrame` and `onFrames`. Both stubs encode and decode through them, so an adapter that rewrites frames between a port and a stub (statewalker-fsm's A2UI frames) uses the same encoding.
- f715389: One component builder for A2UI 1.0: `ui.divider`, `ui.image`, `ui.component` (any type, an app's own included), list templates and layout props on `ui.row` / `ui.column`, and a `variant` and `context` on `ui.button`; the `Bound` and `ButtonVariant` types. The renderer draws Divider (shadcn Separator) and Image.
- 8fe1b66: Schema forms: `formFromSchema(schema, { path })` generates an input per property of a JSON Schema object (a string enum a ChoicePicker, a boolean a CheckBox, a string or a number a TextField with the schema's checks, an array of files a Button calling `uploadFile`), with `inputSchema`, `toInput` and `fromInput` for what the inputs hold. `ui.callButton(id, label, call, args)` builds a Button calling a client function. Taken from statewalker-fsm's request surfaces.

## 0.1.0

### Minor Changes

- f32a332: First release, moved from statewalker-shared, where they were `@statewalker/shared-views` and `@statewalker/shared-views-react` (never published): view objects served as A2UI surfaces through the statewalker A2UI profile (`@statewalker/webrun-views`), and their React renderer (`@statewalker/webrun-views-react`). Includes the reviewed public names, `AccessPolicy.canRun` and `ServeOptions.clientId`. The hub snapshot's format id is now `statewalker.webrun-views.hub`.
