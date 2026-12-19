# @statewalker/webrun-views-react

A React renderer of the surfaces a `@statewalker/webrun-views` client stub shows, on
`@a2ui/web_core` 1.0, with a component registry apps extend: use it to draw an app's view objects
in a React page, the basic A2UI components with shadcn/ui and the app's own (a map, an editor)
with its components.

It runs web_core's v1_0 `MessageProcessor` and `NodeResolver`, and draws with shadcn/ui on
Tailwind v4, as the FSM debugger does. Used by statewalker-platform (the platform prototype's
page) and statewalker-fsm (its explorer and debugger). Decided in statewalker-root's ADRs
`ui-objects-and-shared-views` and `a2ui-profile-the-one-wire`; the terms are in this repository's
`GLOSSARY.md`.

```sh
pnpm add @statewalker/webrun-views-react
```

## Example

An app's own component in the registry, and every surface of a client stub drawn with it (this is
`tests/readme-example.test.tsx`, compiled and run by the tests):

```tsx
import {
  ClientStub,
  defineViewType,
  serve,
  ui,
  ViewHub,
  ViewObject,
} from "@statewalker/webrun-views";
import {
  bindable,
  type ComponentProps,
  createRegistry,
  ViewsSurfaces,
} from "@statewalker/webrun-views-react";
import { act, screen, waitFor } from "@testing-library/react";
import { createRoot } from "react-dom/client";
import { afterAll, expect, it } from "vitest";

// An app's own component, rendered for the A2UI type "Gauge": `props` holds its bound value,
// `write` sends a new one through the client stub.
function Gauge({ props, write, readOnly }: ComponentProps) {
  const level = Number(props.value ?? 0);
  return (
    <button type="button" disabled={readOnly} onClick={() => write("value", level + 1)}>
      Level {level}
    </button>
  );
}

// Registered with its JSON schema, so that web_core resolves its binding.
const registry = createRegistry().registerComponent("Gauge", Gauge, {
  type: "object",
  properties: { component: { const: "Gauge" }, value: bindable({ type: "number" }) },
  required: ["component", "value"],
});

// The app's side: a view object whose surface shows a Gauge bound to its field.
class Meter extends ViewObject {
  override type = "Meter";
  constructor(id: string) {
    super(id);
    this.addField("level", { type: "number" }, 3);
  }
}
const hub = new ViewHub({
  Meter: defineViewType<Meter>({
    type: "Meter",
    create: (id) => new Meter(id),
    a2ui: {
      fields: { "/level": "level" },
      components: () => [
        ui.card("root", "gauge"),
        ui.component("gauge", "Gauge", { value: { "@path": "/level" } }),
      ],
    },
  }),
});
hub.publish(new Meter("meter"));
const { port1, port2 } = new MessageChannel();
serve(hub, port1);

// The subscriber's side: a client stub, its surfaces drawn with the registry.
const client = new ClientStub("me").connect(port2);
const root = createRoot(document.body.appendChild(document.createElement("div")));
root.render(<ViewsSurfaces client={client} registry={registry} />);
```

- `ViewsSurfaces` creates its own `SurfaceMirror` from `client`, or draws the `mirror` given.
- `components={{ Gauge: { render: Gauge, schema } }}` on `ViewsSurfaces` (or `useSurfaceMirror`)
  adds components without building a registry; a component alone (no schema) is enough for a
  type of A2UI's basic catalog.

## The component registry

A `ComponentRegistry` maps each A2UI component type to the React component that draws it.
`createRegistry(extra)` starts from `basicComponents` (Text, TextField, ChoicePicker, CheckBox,
Button, Image, Divider, Card, Column, Row) with `extra` over them; `registerComponent(type,
component, schema?)`, `register(map)` and `extend(map)` add or replace types. A type outside A2UI's
basic catalog needs its JSON schema (`bindable(schema)` for a property that takes a binding), so
that web_core resolves its bindings; without one, or with no component, it renders a visible
fallback ("Unsupported component: <type>"). The registry is read once, when a mirror is created.

A registered component gets `ComponentProps`: resolved `props`, the `node`, `client`,
`surfaceId`, `hints` (`sw_views` metadata: `readOnly`, `tone`), `readOnly`, `pathOf(prop)` and
`write(prop, value)`. `useContext(SurfaceCtx)` gives the surface it draws in (its `mirror`,
`client`, `surfaceId`, `registry`): run outcomes with `mirror.runOutcome` (re-rendered by
`useOutcomes`), transfers with `mirror.transfers` and `mirror.preview` (re-rendered by
`useTransfers`). The surface does not re-render on them: a component that reads them subscribes.
`A2uiNode` and `childNodes` draw a container's children.

## Styles

The components are shadcn/ui's (new-york, Radix), added as source under `src/ui` with the shadcn
CLI (`components.json`; `pnpm dlx shadcn@latest add <name>` in this package, imports then made
relative). They use shadcn's semantic tokens only (`bg-primary`, `text-muted-foreground`), so the
app gives the theme. An app on Tailwind v4 with a shadcn/ui theme adds the renderer's sources to
Tailwind's, so the utilities its components use are generated (the path is relative to the app's
stylesheet):

```css
@import "tailwindcss";
@source "../node_modules/@statewalker/webrun-views-react/src";
```

A surface's outer Card draws as a card; inside `PanelSurfaces` (a debugger region, an explorer
column) it draws flat, so a panel never shows a card in a card.

## How it works

- `SurfaceMirror` feeds the client stub's surfaces to a web_core `MessageProcessor`: their
  components, their profile (as `createSurface` metadata) and their data model as shown (the
  server's, with this client's pending writes and running actions over it), the data as the
  smallest set of `updateDataModel` changes. The stub stays the source of truth.
- Edits never use web_core's two-way binding (it writes only locally): a component's `write(prop,
  value)` sends the value of the bound path through `ClientStub.write`, which shows it at once,
  pending, and settles it with the hub's answer.
- A component bound to a field this subscriber may not write
  (`metadata.extensions.sw_views.readOnly`) gets `readOnly: true`; the basic TextField,
  ChoicePicker and CheckBox render disabled and their `write` does nothing.
- A ChoicePicker's value is a list of strings, as A2UI 1.0 holds a choice: radio buttons write a
  list of one (`mutuallyExclusive`, the default), checkboxes the whole list
  (`multipleSelection`). A CheckBox writes a boolean.
- A Button runs its event through web_core, which resolves the event's context (the version
  shown, as `base`), and the mirror hands it to `ClientStub.run`. The run shows busy while out;
  a failed run, or one interrupted by a reconnection (its outcome unknown), shows next to the
  button, to its runner only, a handler's failure in the handler's own words (`runProblem`). A
  borderless button is a row's action: compact and left-aligned.
- A refused write shows on its surface, to its writer only, until a later write there through the
  mirror (`SurfaceMirror.write`, what components' `write` does) is accepted, or it is dismissed.
- Validation is web_core's strict one, except that a component type the catalog lacks is
  accepted and renders the fallback (see "The component registry").

## Files: openFile and uploadFile

A Button whose action is `{ functionCall: { call: "openFile", args: { uri } } }` or `{ call:
"uploadFile", args: { field, maxFiles?, maxSize?, accept? } }` runs one of the profile's client
functions. The bytes never travel in A2UI frames: the host moves them through the `FileFunctions`
it gives the mirror (`new SurfaceMirror(client, registry, { files })`, or `files` on
`ViewsSurfaces` / `useSurfaceMirror`):

```ts
const files: FileFunctions = {
  openFile: ({ surfaceId, uri }) => …,              // { name, type, content: Blob | AsyncIterable<Uint8Array> }
  uploadFile: ({ surfaceId, field, name, type, size }, blob) => …, // what the draft holds for the file
  pickFiles: (options) => …,                        // optional: the browser's file chooser by default
};
```

- **uploadFile** lets the person pick files, refuses a pick over `maxFiles`, over `maxSize` (bytes
  per file) or off `accept` (MIME types, `type/*`, `.ext`) before anything is sent, stages each file
  through the host, and writes the list of what they staged to the draft at `field`.
- **openFile** opens the file through the host and previews it in a dialog with a download link.
- Each transfer shows on its surface (`role="status"`), to this client only, with its error when it
  fails. Without `files`, both say files are not available here.
- **Previews are client-side and sandboxed** (`previewKind`): the app picks how to show a file from
  an allowlist by extension, never from the type the file claims; a claimed type that disagrees
  makes it download only. Images (png, jpeg, gif, webp, svg) show in an `img`, where no script
  runs; text, Markdown (escaped, then formatted; links stay text) and JSON in a `sandbox=""`
  `srcdoc` frame with a `default-src 'none'` CSP; a PDF (starting with `%PDF-`) in a frame of a blob
  the app typed `application/pdf`, since browsers refuse PDFs in sandboxed frames; anything else is
  download only, as `application/octet-stream`. Any URL the page holds may be opened as a page of its
  own ("open in new tab"), where a blob URL runs in the app's origin: the download link is an
  `application/octet-stream` blob, an SVG shows through a `data:` URL, and only raster images and
  PDFs get typed blobs. `files` is read once, like the registry.

## Modules

Every name the package exports, by module (`src/<module>`). `tests/readme.test.ts` fails when this
list and the entry point (`src/index.ts`) differ.

### `surfaces`

The React entry points.

- `ViewsSurfaces`, `ViewsSurfacesProps` — every surface of a client stub (or of a given `mirror`),
  in arrival order; `empty` replaces its empty state ("No views yet"; `null`: nothing).
- `ViewsSurface` — one surface of a mirror.
- `useSurfaceMirror`, `SurfacesOptions` — a mirror for a component's lifetime, from `registry`,
  `components` and `files` (read once).

### `mirror`

- `SurfaceMirror` — a client stub's surfaces in web_core: `surfaceIds`, `surface`, `write`,
  `refusal`, `runOutcome`, `transfers`, `preview`, `closePreview`, `openFile`, `uploadFile`,
  `onChange`, `dispose`; `errors` (what web_core refused), `processor`.
- `MirrorOptions` — `{ files }`.
- `MirrorChange` — `created`, `deleted`, `outcome` (a write or run settled), `transfer`.
- `Transfer`, `Preview` — a file transfer of this client on a surface, and an opened file ready
  to preview.

### `registry`

- `ComponentRegistry` — components by type: `registerComponent`, `register`, `extend`, `get`,
  `types`, `catalog`.
- `ComponentProps`, `ComponentRenderer` — what a registered component gets, and its type.
- `ComponentEntry`, `ComponentMap` — a component with its schema, and components by type.

### `components`

- `basicComponents`, `createRegistry` — the basic components by type, and a registry of them
  with `extra` over them.
- `PanelSurfaces`, `CardChrome` — surfaces drawn flat inside a panel, and the context that says
  how a Card draws (`card` or `flat`).
- `runProblem` — what a failed run's status says to its runner: a handler's failure in its own
  words.

### `node`

For an app's containers and widgets.

- `A2uiNode`, `childNodes` — a child node of a container, and a container's children.
- `Fallback` — what renders a type nobody registered.
- `SurfaceCtx`, `SurfaceContext` — the surface a component draws in.
- `useSignal`, `useClientChanges`, `useOutcomes`, `useTransfers` — re-render on a web_core
  signal, on a client stub's changes to a surface, when a write or run through the mirror
  settles, and on the surface's file transfers.

### `catalog`

- `viewsCatalog` — the web_core catalog: A2UI's basic components and functions, an app's
  component schemas, and the client functions.
- `BASIC_COMPONENT_TYPES` — the basic-catalog types the renderer draws itself.
- `bindable`, `ComponentSchema` — a schema property that takes a value or a binding, and a
  component's JSON schema.

### `files`

The profile's client functions (see "Files: openFile and uploadFile").

- `FileFunctions`, `OpenedFile`, `UploadRequest`, `UploadArgs` — the host's side of the file
  functions, a file it opened, what an upload asks it, and an uploadFile call's arguments.
- `browserPickFiles`, `accepts`, `formatSize` — the browser's file chooser, whether a file fits
  `accept`, a size as text.

### `preview`

- `Transfers`, `FilePreview` — a surface's transfers, and the file opened on it.
- `previewKind`, `PreviewKind`, `PreviewBody`, `renderMarkdown` — how a file is previewed (an
  allowlist by extension), and the sandboxed preview itself.
