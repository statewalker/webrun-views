---
"@statewalker/webrun-views": minor
---

`DeclarativeViews.subscribeSnapshot(listener)`: called whenever what `snapshot()` returns may have changed. That covers an object opened or removed, a field written, and a save that covered typing. A save changes no field when the reload reads back what was typed, so the hub's own events miss it. A host that stores the snapshot to survive a sleep stores it there. Storing on hub events alone kept typing that was already saved marked `unsaved`, so a wake autosaved it over a write made to the resource while asleep.
