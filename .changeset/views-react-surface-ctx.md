---
"@statewalker/webrun-views-react": minor
---

`SurfaceCtx` and `SurfaceContext` are public: an app's own component reads the surface it draws in (its mirror, for run outcomes and transfers; its client, surface id and registry) with `useContext(SurfaceCtx)`, as the basic Button does.
