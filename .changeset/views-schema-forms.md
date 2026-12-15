---
"@statewalker/webrun-views": minor
---

Schema forms: `formFromSchema(schema, { path })` generates an input per property of a JSON Schema object (a string enum a ChoicePicker, a boolean a CheckBox, a string or a number a TextField with the schema's checks, an array of files a Button calling `uploadFile`), with `inputSchema`, `toInput` and `fromInput` for what the inputs hold. `ui.callButton(id, label, call, args)` builds a Button calling a client function. Taken from statewalker-fsm's request surfaces.
