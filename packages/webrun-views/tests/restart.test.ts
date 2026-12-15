import { describe, expect, it } from "vitest";
import { type ClientChange, serve, ViewHub } from "../src/index.js";
import { handleActions } from "./fixtures/actions.js";
import { FORM_ID, MAP_ID, startedHub, viewTypes } from "./fixtures/app.js";
import { Form } from "./fixtures/form.js";
import { MapView } from "./fixtures/map-view.js";
import { Note } from "./fixtures/note.js";
import { checkFrames, type Frame, Network, setup, webCoreRefusals } from "./support.js";

/** The kinds of server frames a client received for a surface, in order. */
const framesOf = (frames: Frame[], surfaceId: string, from = 0) =>
  frames
    .slice(from)
    .filter((f) => f.dir === "in")
    .map((f) => f.frame as Record<string, { surfaceId?: string; path?: string }>)
    .flatMap((f) => {
      const [kind, body] = Object.entries(f).find(([k]) => k !== "version") ?? [];
      return kind && body?.surfaceId === surfaceId
        ? [kind === "updateDataModel" ? `${kind} ${body.path}` : kind]
        : [];
    });

/** The call ids of the setData calls a client sent. */
const callIds = (frames: Frame[]) =>
  frames
    .filter((f) => f.dir === "out" && "callAgentFunction" in (f.frame as object))
    .map(
      (f) =>
        (f.frame as { callAgentFunction: { functionCallId: string } }).callAgentFunction
          .functionCallId,
    );

describe("restart and reconnect", () => {
  it("restores from one JSON string; reconnecting clients re-send pending writes idempotently", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    const w = A.client.write(FORM_ID, "/name", "kept");
    net.toServer(A.link); // applied ...
    A.link.toClient.items.length = 0; // ... but the answer is lost with the server
    const text = hub.serialize();
    expect(typeof text).toBe("string");

    const hub2 = ViewHub.restore(text, viewTypes);
    handleActions(hub2, MAP_ID);
    const net2 = new Network();
    const link = net2.link();
    serve(hub2, link.server);
    const seqBefore = hub2.seq;
    expect(seqBefore).toBe(hub.seq);
    A.client.connect(link.client);
    await net2.flush();
    expect(await w).toMatchObject({ accepted: true, duplicate: true });
    expect(hub2.seq).toBe(seqBefore);
    expect(hub2.get(FORM_ID)?.value("name")).toBe("kept");
    expect(A.client.model(FORM_ID).name).toBe("kept");
    expect(A.client.surfaceIds().sort()).toEqual([FORM_ID, MAP_ID].sort());
    expect(A.client.hasPending()).toBe(false);
    expect(A.client.refusals).toEqual([]);
    // a gone object is deleted
    hub2.remove(FORM_ID);
    await net2.flush();
    expect(A.client.surfaceIds()).toEqual([MAP_ID]);
    checkFrames(frames);
    expect(webCoreRefusals(frames)).toEqual([]);
  });

  it("resumes the surfaces the client has, deletes the gone and hidden ones, creates new ones", async () => {
    let hideNote = false;
    const hub = new ViewHub(viewTypes, {
      access: { canSee: (_c, o) => !(hideNote && o.id === "note") },
    });
    hub.publish(new MapView(MAP_ID));
    hub.publish(new Form(FORM_ID));
    hub.publish(new Note("note", "Note", "hi"));
    const { net, connect, frames } = setup(hub);
    const A = connect("a");
    await net.flush();
    expect(A.client.surfaceIds()).toEqual([MAP_ID, FORM_ID, "note"]);
    A.client.close();
    // while away: the form is removed, the note hidden, the map changed, a new object published
    hub.remove(FORM_ID);
    hideNote = true;
    hub.write({
      id: MAP_ID,
      field: "view",
      value: { center: { lat: 1, lng: 2 }, zoom: 3 },
      by: "b",
    });
    hub.publish(new Note("news", "News", "new"));
    const changes: [string, ClientChange][] = [];
    A.client.onChange((id, change) => changes.push([id, change]));
    const from = frames.length;
    const link = net.link();
    serve(hub, link.server);
    A.client.connect(link.client);
    await net.flush();
    expect(framesOf(frames, MAP_ID, from)).toEqual(["updateComponents", "updateDataModel /"]);
    expect(framesOf(frames, FORM_ID, from)).toEqual(["deleteSurface"]);
    expect(framesOf(frames, "note", from)).toEqual(["deleteSurface"]);
    expect(framesOf(frames, "news", from)).toEqual([
      "createSurface",
      "updateComponents",
      "updateDataModel /",
    ]);
    expect(A.client.surfaceIds()).toEqual([MAP_ID, "news"]);
    expect(A.client.model(MAP_ID).view).toEqual({ center: { lat: 1, lng: 2 }, zoom: 3 });
    expect(A.client.version(MAP_ID)).toBe(hub.get(MAP_ID)?.version);
    expect(changes.filter(([id]) => id === MAP_ID).map(([, c]) => c)).not.toContain("deleted");
    expect(changes.filter(([id]) => id === MAP_ID).map(([, c]) => c)).not.toContain("created");
    // web_core, fed every frame of both connections, never sees a surface created twice
    expect(webCoreRefusals(frames)).toEqual([]);
    checkFrames(frames);
  });

  it("re-sends pending writes with their original call ids; one never received is applied once", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    const w = A.client.write(FORM_ID, "/name", "late");
    A.link.toServer.items.length = 0; // lost on the way: the server never saw it
    const seq = hub.seq;
    const link = net.link();
    serve(hub, link.server);
    A.client.connect(link.client);
    await net.flush();
    expect(await w).toEqual({ accepted: true, seq: seq + 1 });
    expect(hub.seq).toBe(seq + 1);
    expect(hub.get(FORM_ID)?.value("name")).toBe("late");
    const ids = callIds(frames);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
    // the next write takes the next number
    void A.client.write(FORM_ID, "/name", "next");
    await net.flush();
    expect(callIds(frames)[2]).toBe(`${A.client.session}-2`);
    checkFrames(frames);
  });

  it("a pending write on a surface gone while away is refused gone", async () => {
    const { net, hub, connect } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    const w = A.client.write(FORM_ID, "/name", "x");
    A.link.toServer.items.length = 0;
    hub.remove(FORM_ID);
    const link = net.link();
    serve(hub, link.server);
    A.client.connect(link.client);
    await net.flush();
    expect(await w).toMatchObject({ accepted: false, refusal: "gone" });
    expect(A.client.hasPending()).toBe(false);
  });

  it("a run still in flight when the client reconnects settles interrupted, not re-sent", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    const run = A.client.run(FORM_ID, { name: "reset" });
    expect(A.client.model(FORM_ID)).toMatchObject({
      meta: { actions: { reset: { status: "running" } } },
    });
    A.link.toServer.items.length = 0; // its outcome will never arrive
    const link = net.link();
    serve(hub, link.server);
    A.client.connect(link.client);
    expect(await run).toEqual({
      accepted: false,
      interrupted: true,
      detail: expect.stringContaining("may or may not have run"),
    });
    expect(await A.client.lastRun(FORM_ID, "reset")).toMatchObject({ interrupted: true });
    await net.flush();
    const meta = A.client.model(FORM_ID).meta as { actions?: Record<string, unknown> } | undefined;
    expect(meta?.actions?.reset).toBeUndefined();
    const sentActions = frames.filter((f) => f.dir === "out" && "action" in (f.frame as object));
    expect(sentActions).toHaveLength(1);
  });
});
