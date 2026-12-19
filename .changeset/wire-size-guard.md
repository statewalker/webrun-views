---
"@statewalker/webrun-views": minor
---

A size guard on the wire (statewalker/statewalker-root#907). The stubs measure each value as its JSON text in UTF-8 bytes (`valueBytes`).

- Above `WIRE_WARN_BYTES` (256 KiB) a value goes through, and the server stub reports it to `ServeOptions.onOversize` (by default as a console warning).
- Above `WIRE_MAX_BYTES` (960 KiB, below the 1 MiB WebSocket frame of Cloudflare Workers) a value never goes on the wire. A client's write or run is refused with the new refusal `too-large`, which reaches its writer: the client stub refuses before sending, and the server stub refuses when another client sends one. An app's value is left out of the surface and reported.
