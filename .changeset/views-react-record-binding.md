---
"@statewalker/webrun-views-react": patch
---

A component bound to a record re-renders when a value inside that record changes: the mirror writes each changed top-level key of a surface's data whole, never a path inside it, which web_core would write in place into the object an earlier binding holds as its snapshot (statewalker/statewalker-fsm#219).
