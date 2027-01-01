# @statewalker/webrun-views-react

## 0.7.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/webrun-views crosses a breaking line

### Patch Changes

- Updated dependencies [0eef758]
  - @statewalker/webrun-views@0.5.0

## 0.6.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/webrun-views crosses a breaking line

### Patch Changes

- 0c2db2f: README rewritten from the code: what the package is and when to use it, an example the tests compile and run, and every public module with every name it exports.
- 930bbc1: A surface re-renders only when it is created or deleted, not on every write's or run's outcome, and its context value stays the same between renders: a typed value re-renders only the components bound to it, never the whole form (statewalker/webrun-views#25).
  
  `useTransfers(mirror, surfaceId)` is exported, beside `useOutcomes`: an app's component that reads `mirror.transfers`, `mirror.preview` or `mirror.runOutcome` through `SurfaceCtx` subscribes with them, since the surface no longer re-renders on those changes.
- ff19cac: On `@a2ui/web_core` 0.18 (from 0.15), still A2UI 1.0 (statewalker/statewalker-root#923). A component's `props.checks` still holds its check rules as the surface states them, though web_core 0.18 drops them from the props it resolves, so a required field keeps its `*`.
- Updated dependencies [82b35b2]
- Updated dependencies [8a63cff]
- Updated dependencies [338156e]
- Updated dependencies [0c2db2f]
- Updated dependencies [5490ec7]
- Updated dependencies [ff19cac]
- Updated dependencies [2108d19]
  - @statewalker/webrun-views@0.4.0

## 0.5.0

### Minor Changes

- 572a2a8: `Button` shows a failed run to its runner in the handler's words (`the disk is full`, not `unhandled: the handler failed: the disk is full`), through the new export `runProblem(error)`; other refusals (`stale: …`) stay as they are. A borderless button is drawn as a row's action: compact, left-aligned, regular weight.

## 0.4.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/webrun-views crosses a breaking line

### Patch Changes

- 6301a4e: A surface's Card pads its content once: shadcn's Card adds `py-6` of its own, which stacked on the content's `p-4` and left an empty band above and below every surface.
- Updated dependencies [6d7441e]
  - @statewalker/webrun-views@0.3.0

## 0.3.1

### Patch Changes

- Release of the changes since the last published version:
  
  - @statewalker/webrun-views ^0.2.0 -> ^0.2.1

## 0.3.0

### Minor Changes

- ec7a9d7: `SurfaceCtx` and `SurfaceContext` are public: an app's own component reads the surface it draws in (its mirror, for run outcomes and transfers; its client, surface id and registry) with `useContext(SurfaceCtx)`, as the basic Button does.

## 0.2.0

### Minor Changes

- f715389: One component builder for A2UI 1.0: `ui.divider`, `ui.image`, `ui.component` (any type, an app's own included), list templates and layout props on `ui.row` / `ui.column`, and a `variant` and `context` on `ui.button`; the `Bound` and `ButtonVariant` types. The renderer draws Divider (shadcn Separator) and Image.
- 691b4e6: Draw surfaces with shadcn/ui on Tailwind v4, as the FSM debugger does: the basic components, the empty state, refusals, unsupported components, transfers and file previews. An app adds the package's `src` to Tailwind's `@source` and gives a shadcn/ui theme. `PanelSurfaces` draws a surface's outer Card flat inside a panel; `ViewsSurfaces`' `empty` replaces the empty state.

### Patch Changes

- 2ccc2f9: A component bound to a record re-renders when a value inside that record changes: the mirror writes each changed top-level key of a surface's data whole, never a path inside it, which web_core would write in place into the object an earlier binding holds as its snapshot (statewalker/statewalker-fsm#219).
- Updated dependencies [09558bf]
- Updated dependencies [44c9e89]
- Updated dependencies [f715389]
- Updated dependencies [8fe1b66]
  - @statewalker/webrun-views@0.2.0

## 0.1.0

### Minor Changes

- f32a332: First release, moved from statewalker-shared, where they were `@statewalker/shared-views` and `@statewalker/shared-views-react` (never published): view objects served as A2UI surfaces through the statewalker A2UI profile (`@statewalker/webrun-views`), and their React renderer (`@statewalker/webrun-views-react`). Includes the reviewed public names, `AccessPolicy.canRun` and `ServeOptions.clientId`. The hub snapshot's format id is now `statewalker.webrun-views.hub`.
