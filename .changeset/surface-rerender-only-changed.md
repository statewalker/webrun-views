---
"@statewalker/webrun-views-react": patch
---

A surface re-renders only when it is created or deleted, not on every write's or run's outcome, and its context value stays the same between renders: a typed value re-renders only the components bound to it, never the whole form (statewalker/webrun-views#25).

`useTransfers(mirror, surfaceId)` is exported, beside `useOutcomes`: an app's component that reads `mirror.transfers`, `mirror.preview` or `mirror.runOutcome` through `SurfaceCtx` subscribes with them, since the surface no longer re-renders on those changes.
