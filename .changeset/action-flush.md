---
"@statewalker/webrun-views": minor
---

Declarative views: an action can publish while it runs with `await flush()` (on `DeclarativeActionContext`), so `busy` and partial output reach every subscriber before it ends; the writes are compare-and-set, as the end's are, and a flush kept past the action's end writes nothing (statewalker/statewalker-root#908).
