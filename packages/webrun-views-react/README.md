# @statewalker/webrun-views-react

A React renderer of the surfaces a `@statewalker/webrun-views` client stub shows, on
`@a2ui/web_core` 1.0 (the v1_0 `MessageProcessor` and `NodeResolver`), with a component registry
apps extend. Decided in statewalker-root's ADRs `ui-objects-and-shared-views` and
`a2ui-profile-the-one-wire`; the terms are in this repository's `GLOSSARY.md`.

```sh
pnpm add @statewalker/webrun-views-react
```

## Usage

```tsx
import { ClientStub } from "@statewalker/webrun-views";
import {
  type ComponentProps,
  createRegistry,
  bindable,
  ViewsSurfaces,
} from "@statewalker/webrun-views-react";

const client = new ClientStub("me").connect(port);

function Gauge({ props, write, readOnly }: ComponentProps) {
  const level = Number(props.value ?? 0);
  return (
    <button disabled={readOnly} onClick={() => write("value", level + 1)}>
      {level}
    </button>
  );
}

const registry = createRegistry().registerComponent("Gauge", Gauge, {
  type: "object",
  properties: { component: { const: "Gauge" }, value: bindable({ type: "number" }) },
  required: ["component", "value"],
});

<ViewsSurfaces client={client} registry={registry} />;
// or: <ViewsSurfaces client={client} components={{ Gauge: { render: Gauge, schema } }} />
```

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
  button, to its runner only. A refused write shows on its surface, to its writer only, until a
  later write there through the mirror (`SurfaceMirror.write`, what components' `write` does) is
  accepted, or it is dismissed.
- Validation is web_core's strict one, except that a component type the catalog lacks is
  accepted: it renders a visible fallback ("Unsupported component: <type>"), as does a type with
  no registered React component. A type outside A2UI's basic catalog needs its JSON schema in the
  registry so that web_core resolves its bindings.
- The registry is read once, when a mirror is created: register an app's components before
  rendering.

## Chrome: the renderer's own parts

What no A2UI component draws is the registry's **chrome**: the list's empty state, a surface's
frame, a refused write, a component type nobody registered, the transfers and an opened file's
preview. The plain parts (`plainChrome`) carry `sw-*` classes for a stylesheet; an app draws them
in its own look as it registers its components:

```tsx
const registry = createRegistry(myComponents).registerChrome({
  Empty: () => <MyEmpty>No views yet</MyEmpty>,
  Refusal: ({ refusal, dismiss }) => (
    <MyAlert onClose={dismiss}>
      {refusal.path}: {refusal.refusal}
    </MyAlert>
  ),
  Preview: ({ name, close, body }) => (
    <MyDialog title={name} onClose={close}>
      {body ? <PreviewBody {...body} name={name} className="my-frame" /> : null}
    </MyDialog>
  ),
});
```

The parts not given stay as they were; `extend` keeps the chrome. One list can replace the empty
state with `<ViewsSurfaces empty={…} />` (`null`: nothing).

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

## API

- `ViewsSurfaces` — every surface of a client stub (or of a given `mirror`), in arrival order;
  `empty` replaces the empty state for this list.
- `ViewsSurface` — one surface of a mirror.
- `useSurfaceMirror(client, { registry, components })` — a mirror for a component's lifetime.
- `SurfaceMirror` — the client stub's surfaces in web_core (`errors`: what web_core refused;
  `transfers`, `preview`, `closePreview`, `openFile`, `uploadFile` for files).
- `FileFunctions`, `OpenedFile`, `UploadRequest`, `Transfers`, `FilePreview`, `PreviewBody`,
  `previewKind`, `renderMarkdown`, `accepts`, `formatSize`, `browserPickFiles` — files.
- `ComponentRegistry`, `createRegistry(extra)`, `basicComponents` — the components by type;
  `registerComponent(type, component, schema?)`, `register(catalog)`, `extend(catalog)`;
  `chrome` and `registerChrome(parts)`.
- `Chrome`, `plainChrome`, `PreviewProps`, `PreviewContent` — the renderer's own parts
  (`Empty`, `Surface`, `Refusal`, `Unsupported`, `Transfers`, `Preview`); `Fallback` is the plain
  `Unsupported`.
- `ComponentProps` — what a registered component gets: resolved `props`, `node`, `client`,
  `mirror`, `surfaceId`, `hints` (`sw_views` metadata), `readOnly`, `pathOf(prop)`, `write(prop, value)`.
- `A2uiNode`, `childNodes`, `Fallback`, `useSignal`, `useClientChanges`, `useOutcomes` — for an app's
  containers and widgets.
- `viewsCatalog(extra)`, `bindable(schema)`, `BASIC_COMPONENT_TYPES` — the web_core catalog.

## Related

- `@statewalker/webrun-views` — view objects, the hub, the A2UI profile and the client stub.
