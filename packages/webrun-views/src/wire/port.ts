/** What the stubs talk over: anything with `postMessage` and "message" events, such as a
 * MessagePort, a Worker or a wrapped WebSocket. Frames are sent as JSON strings. */
export interface Port {
  postMessage(data: string): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  removeEventListener?(type: "message", listener: (event: { data: unknown }) => void): void;
  /** Called when present: a MessagePort delivers nothing to listeners before it. */
  start?(): void;
}

/** A frame as the text a port carries: the one place a frame is encoded. */
export const frameText = (frame: unknown): string => JSON.stringify(frame);

/** The frame `text` carries; undefined for text that is not JSON. The one place a frame's text
 * is decoded. */
export function parseFrameText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Sends `frame` over `port` as its text (`frameText`). */
export function sendFrame(port: Port, frame: unknown): void {
  port.postMessage(frameText(frame));
}

/** Calls `handle` with each frame `port` receives (a string that is not JSON is dropped);
 * returns the unsubscriber. */
export function onFrames(port: Port, handle: (frame: unknown) => void): () => void {
  const listener = (event: { data: unknown }) => {
    const data = event.data;
    if (typeof data !== "string") return handle(data);
    const frame = parseFrameText(data);
    if (frame !== undefined) handle(frame);
  };
  port.addEventListener("message", listener);
  port.start?.();
  return () => port.removeEventListener?.("message", listener);
}
