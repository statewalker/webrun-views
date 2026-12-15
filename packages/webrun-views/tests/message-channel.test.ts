import { describe, expect, it } from "vitest";
import { ClientStub, serve } from "../src/index.js";
import { FORM_ID, MAP_ID, startedHub } from "./fixtures/app.js";
import { Note } from "./fixtures/note.js";
import { checkFrames, type Frame } from "./support.js";

const settle = () => new Promise((r) => setTimeout(r, 20));

describe("over a MessageChannel", () => {
  it("serves the surfaces to a client stub on the other port", async () => {
    const hub = startedHub();
    const { port1, port2 } = new MessageChannel();
    const stop = serve(hub, port1);
    const frames: Frame[] = [];
    const client = new ClientStub("a");
    client.onFrame((dir, frame) => frames.push({ dir, frame, clientId: "a" }));
    client.connect(port2);
    await settle();
    expect(client.surfaceIds().sort()).toEqual([FORM_ID, MAP_ID]);
    hub.publish(new Note("note", "Hello", "over a port"));
    await settle();
    expect(client.model("note")).toMatchObject({ text: "over a port" });
    hub.remove("note");
    await settle();
    expect(client.surfaceIds()).not.toContain("note");
    checkFrames(frames);
    expect(frames.filter((f) => f.dir === "in").length).toBe(3 * 3 + 1);
    stop();
    client.close();
    port1.close();
    port2.close();
  });
});
