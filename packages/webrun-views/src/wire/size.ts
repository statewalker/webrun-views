// The size guard on the wire (ADR surface-data-and-editor-races, decision 2): values travel whole,
// so a large one is sent by reference (the content route), never inline. Each value a frame
// carries is measured as its JSON text in UTF-8 bytes: above `WIRE_WARN_BYTES` it goes through
// with a warning; above `WIRE_MAX_BYTES` it is refused `too-large` (a write or a run, answered to
// its writer) or not sent (an app's value, reported), so the frame limit is never hit silently.

/** A value above this many bytes goes through, with a warning (256 KiB). */
export const WIRE_WARN_BYTES = 256 * 1024;

/** A value above this many bytes is refused or not sent (960 KiB): below the 1 MiB WebSocket
 * frame of Cloudflare Workers, with room for the frame around the value. */
export const WIRE_MAX_BYTES = 960 * 1024;

const encoder = new TextEncoder();

/** A value's size on the wire: its JSON text in UTF-8 bytes (0 for what JSON leaves out). */
export function valueBytes(value: unknown): number {
  const text = JSON.stringify(value);
  return text === undefined ? 0 : encoder.encode(text).length;
}

/** A value above `WIRE_WARN_BYTES` the server stub met: `refused`, above `WIRE_MAX_BYTES` (a
 * write or a run refused `too-large`, or an app's value not sent); otherwise sent, with a warning. */
export interface OversizeReport {
  surfaceId: string;
  /** The value's data-model path; for a run, its status path (`/meta/actions/<event>`). */
  path: string;
  bytes: number;
  refused: boolean;
  /** Who wrote it: the writing client, or the app's writer name. */
  by?: string;
}

/** The detail of a `too-large` refusal. */
export const tooLargeDetail = (path: string, bytes: number): string =>
  `${path} is ${bytes} bytes, above the wire's cap of ${WIRE_MAX_BYTES}: send large content by reference`;

/** Logs a report: a refusal as an error, a warning as a warning. */
export function logOversize(r: OversizeReport): void {
  const what = `${r.surfaceId} ${r.path}: ${r.bytes} bytes${r.by ? ` from ${r.by}` : ""}`;
  if (r.refused) console.error(`webrun-views: not sent, above ${WIRE_MAX_BYTES} bytes: ${what}`);
  else console.warn(`webrun-views: a large value, above ${WIRE_WARN_BYTES} bytes: ${what}`);
}
