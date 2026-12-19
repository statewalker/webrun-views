---
"@statewalker/webrun-views": patch
"@statewalker/webrun-views-react": patch
---

On `@a2ui/web_core` 0.18 (from 0.15), still A2UI 1.0 (statewalker/statewalker-root#923). A component's `props.checks` still holds its check rules as the surface states them, though web_core 0.18 drops them from the props it resolves, so a required field keeps its `*`.
