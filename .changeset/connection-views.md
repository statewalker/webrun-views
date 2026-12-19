---
"@statewalker/webrun-views": minor
---

Declarative views: connection views, per-connection state of a shared object (the window a tab scrolls of a long list). A view opened with `of` and `client` (its id `connectionViewId(of, client)`) is seen, written and run only by that connection, reloads after every change of its object, goes with the object and with `disconnected(client)`, and is never in the snapshot; `connectionViewOf(id)` names its object and client. The README documents the window-plus-scroll convention for long lists, with its cap of 1000 rows per window (statewalker/statewalker-root#909).
