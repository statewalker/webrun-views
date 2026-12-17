---
"@statewalker/webrun-views-react": minor
---

`Button` shows a failed run to its runner in the handler's words (`the disk is full`, not `unhandled: the handler failed: the disk is full`), through the new export `runProblem(error)`; other refusals (`stale: …`) stay as they are. A borderless button is drawn as a row's action: compact, left-aligned, regular weight.
