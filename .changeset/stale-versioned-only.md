---
"@statewalker/webrun-views": minor
---

A submit is no longer refused `stale` because someone typed in the form. Only changes to
`versioned` fields (and a republish, or an action handler's writes) since the writer's base make
a write or a run stale; edits of `draft` and `continuous` fields merge per field, the last writer
winning, so another member's typing, or the same member's second tab, no longer conflicts. The
change log records each write's field policy, and the snapshot keeps each object's last
conflicting change, so drafts evicted from the log no longer make an old base stale. Snapshot
entries written before this version count as conflicts, conservatively.
