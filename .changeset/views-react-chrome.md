---
"@statewalker/webrun-views-react": minor
---

The renderer's own parts around the components (the empty state, a surface's frame, a refused write, an unsupported component, the transfers and an opened file's preview) are the registry's chrome, which an app draws in its own look: `registry.registerChrome({ Empty, Surface, Refusal, Unsupported, Transfers, Preview })`, the plain ones `plainChrome`; `extend` keeps the chrome. `ViewsSurfaces` takes `empty` to replace one list's empty state (`null`: nothing), and `PreviewBody` takes a `className`.
