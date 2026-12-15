---
"@statewalker/webrun-views": minor
---

The wire's frame codec is public: `frameText` and `parseFrameText` (a frame as the text a port carries, and back), `sendFrame` and `onFrames`. Both stubs encode and decode through them, so an adapter that rewrites frames between a port and a stub (statewalker-fsm's A2UI frames) uses the same encoding.
