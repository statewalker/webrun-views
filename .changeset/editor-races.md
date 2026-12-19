---
"@statewalker/webrun-views": minor
---

Declarative views no longer lose editor text silently (statewalker-root#906). The app's writes
are compare-and-set: a reload's or an action's value of a key lands only if the object still
holds the value it started from, so a subscriber's write made meanwhile stands. When a reload
finds an autosave object's resource changed while typing is unsaved, autosave stops and the
object shows a conflict at `/conflict` (drawn by the new `conflictBanner`), settled by its
`keepMine` or `takeTheirs` action; a restored draft whose resource changed while asleep is a
conflict too (the snapshot keeps what the typing was made over, as `base`).
