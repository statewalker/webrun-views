# @statewalker/webrun-views

## 0.5.0

### Minor Changes

- 0eef758: Declarative views: `continuous` names the fields subscribers write many times a second (a map's center and zoom, a pointer). They are in `view.fields` beside the drafts, and the client keeps one write of each in flight, sending only the newest after it. They are no typing: no write of one starts an autosave or makes a conflict, and an autosave object's snapshot keeps them. A change of a connection view no longer calls `subscribeSnapshot`'s listeners, as no snapshot holds it. A type that uses a reserved name, or a continuous field's name for something else too, is now refused by `open` (statewalker/statewalker-root#1325).

## 0.4.0

### Minor Changes

- 82b35b2: Declarative views: an action can publish while it runs with `await flush()` (on `DeclarativeActionContext`), so `busy` and partial output reach every subscriber before it ends; the writes are compare-and-set, as the end's are, and a flush kept past the action's end writes nothing (statewalker/statewalker-root#908).
- 8a63cff: Declarative views: connection views, per-connection state of a shared object (the window a tab scrolls of a long list). A view opened with `of` and `client` (its id `connectionViewId(of, client)`) is seen, written and run only by that connection, reloads after every change of its object, goes with the object and with `disconnected(client)`, and is never in the snapshot; `connectionViewOf(id)` names its object and client. The README documents the window-plus-scroll convention for long lists, with its cap of 1000 rows per window (statewalker/statewalker-root#909).
- 338156e: Declarative views no longer lose editor text silently (statewalker-root#906). The app's writes
  are compare-and-set: a reload's or an action's value of a key lands only if the object still
  holds the value it started from, so a subscriber's write made meanwhile stands. When a reload
  finds an autosave object's resource changed while typing is unsaved, autosave stops and the
  object shows a conflict at `/conflict` (drawn by the new `conflictBanner`), settled by its
  `keepMine` or `takeTheirs` action; a restored draft whose resource changed while asleep is a
  conflict too (the snapshot keeps what the typing was made over, as `base`).
- 5490ec7: A submit is no longer refused `stale` because someone typed in the form. Only changes to
  `versioned` fields (and a republish, or an action handler's writes) since the writer's base make
  a write or a run stale; edits of `draft` and `continuous` fields merge per field, the last writer
  winning, so another member's typing, or the same member's second tab, no longer conflicts. The
  change log records each write's field policy, and the snapshot keeps each object's last
  conflicting change, so drafts evicted from the log no longer make an old base stale. Snapshot
  entries written before this version count as conflicts, conservatively.
- 2108d19: A size guard on the wire (statewalker/statewalker-root#907). The stubs measure each value as its JSON text in UTF-8 bytes (`valueBytes`).
  
  - Above `WIRE_WARN_BYTES` (256 KiB) a value goes through, and the server stub reports it to `ServeOptions.onOversize` (by default as a console warning).
  - Above `WIRE_MAX_BYTES` (960 KiB, below the 1 MiB WebSocket frame of Cloudflare Workers) a value never goes on the wire. A client's write or run is refused with the new refusal `too-large`, which reaches its writer: the client stub refuses before sending, and the server stub refuses when another client sends one. An app's value is left out of the surface and reported.

### Patch Changes

- 0c2db2f: README rewritten from the code: what the package is and when to use it, an example the tests compile and run, and every public module with every name it exports.
- ff19cac: On `@a2ui/web_core` 0.18 (from 0.15), still A2UI 1.0 (statewalker/statewalker-root#923). A component's `props.checks` still holds its check rules as the surface states them, though web_core 0.18 drops them from the props it resolves, so a required field keeps its `*`.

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
