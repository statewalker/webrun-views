---
"@statewalker/webrun-views": patch
---

`DeclarativeViews` restore no longer writes stale text back: an `autosave` object's snapshot keeps its fields only while they hold typing not yet saved (`unsaved: true`). Fields without unsaved typing, including those in snapshots written before this fix, are not restored: `load` reads them again. Before this, waking the runtime autosaved the snapshot's old text over a write made to the resource while it slept.
