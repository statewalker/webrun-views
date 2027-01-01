---
"@statewalker/webrun-views": minor
---

Declarative views: `continuous` names the fields subscribers write many times a second (a map's center and zoom, a pointer). They are in `view.fields` beside the drafts, and the client keeps one write of each in flight, sending only the newest after it. They are no typing: no write of one starts an autosave or makes a conflict, and an autosave object's snapshot keeps them. A change of a connection view no longer calls `subscribeSnapshot`'s listeners, as no snapshot holds it. A type that uses a reserved name, or a continuous field's name for something else too, is now refused by `open` (statewalker/statewalker-root#1325).
