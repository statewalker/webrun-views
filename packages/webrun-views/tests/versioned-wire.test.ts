import { describe, expect, it } from "vitest";
import { ViewHub } from "../src/index.js";
import { MAP_ID, startedHub } from "./fixtures/app.js";
import { MapView } from "./fixtures/map-view.js";
import { checkFrames, setup } from "./support.js";

const at = (lat: number, lng: number) => ({ lat, lng });

/** The args of every setData call a client sent. */
const setDataArgs = (frames: { dir: string; frame: unknown; clientId: string }[], id: string) =>
  frames
    .filter(
      (f) => f.dir === "out" && f.clientId === id && "callAgentFunction" in (f.frame as object),
    )
    .map(
      (f) =>
        (f.frame as { callAgentFunction: { callFunction: { args: unknown } } }).callAgentFunction
          .callFunction.args,
    );

describe("versioned writes over the wire", () => {
  it("the client stub sends the version it shows as base; drafts carry none", async () => {
    const { net, connect, frames } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    void A.client.write(MAP_ID, "/picked", at(1, 2));
    void A.client.write(MAP_ID, "/view", { center: at(0, 0), zoom: 2 });
    await net.flush();
    expect(setDataArgs(frames, "a")).toEqual([
      { path: "/picked", value: at(1, 2), base: 1 },
      { path: "/view", value: { center: at(0, 0), zoom: 2 } },
    ]);
    checkFrames(frames);
  });

  it("the first pick wins; one based on an older version is refused stale, to its writer only", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    const B = connect("b");
    await net.flush();
    const a = A.client.write(MAP_ID, "/picked", at(1, 2));
    const b = B.client.write(MAP_ID, "/picked", at(3, 4));
    net.toServer(A.link);
    net.toServer(B.link);
    await net.flush();
    expect(await a).toMatchObject({ accepted: true });
    expect(await b).toMatchObject({ accepted: false, refusal: "stale" });
    expect(hub.get(MAP_ID)?.value("picked")).toEqual(at(1, 2));
    for (const c of [A.client, B.client]) expect(c.model(MAP_ID).picked).toEqual(at(1, 2));
    expect(B.client.refusals.map((r) => r.refusal)).toEqual(["stale"]);
    expect(A.client.refusals).toEqual([]);
    // B now shows A's pick and its version: its next pick wins
    const again = B.client.write(MAP_ID, "/picked", at(5, 6));
    await net.flush();
    expect(await again).toMatchObject({ accepted: true });
    expect(hub.get(MAP_ID)?.value("picked")).toEqual(at(5, 6));
    checkFrames(frames);
  });

  it("the writer's own earlier writes do not make its next one stale", async () => {
    const { net, hub, connect } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    const first = A.client.write(MAP_ID, "/picked", at(1, 2));
    const second = A.client.write(MAP_ID, "/picked", at(3, 4)); // sent on the same base
    await net.flush();
    expect(await first).toMatchObject({ accepted: true });
    expect(await second).toMatchObject({ accepted: true });
    expect(hub.get(MAP_ID)?.value("picked")).toEqual(at(3, 4));
  });

  it("a versioned setData without a base is refused stale", async () => {
    const { net, connect, frames } = setup(startedHub());
    const { link } = connect("a");
    await net.flush();
    link.client.postMessage(
      JSON.stringify({
        version: "1.0",
        callAgentFunction: {
          surfaceId: MAP_ID,
          functionCallId: "raw-1",
          callFunction: { "@call": "setData", args: { path: "/picked", value: at(1, 2) } },
        },
      }),
    );
    await net.flush();
    expect(frames.at(-1)?.frame).toEqual({
      version: "1.0",
      agentFunctionResponse: {
        functionCallId: "raw-1",
        error: { code: "stale", message: expect.any(String) },
      },
    });
  });
});

describe("refusals of writes and runs without a base, in the hub's order", () => {
  it("a read-only versioned field is refused not-writable; a disabled submit disabled", async () => {
    const hub = new ViewHub(
      {},
      { access: { canWrite: (clientId, _o, field) => !(clientId === "a" && field === "picked") } },
    );
    class Spot extends MapView {
      constructor(id: string) {
        super(id);
        this.addAction("submit", "Submit", false, { submit: true });
      }
    }
    hub.publish(new Spot(MAP_ID));
    const { net, connect, frames } = setup(hub);
    const { link } = connect("a");
    await net.flush();
    link.client.postMessage(
      JSON.stringify({
        version: "1.0",
        callAgentFunction: {
          surfaceId: MAP_ID,
          functionCallId: "raw-1",
          callFunction: { "@call": "setData", args: { path: "/fields/picked", value: at(1, 2) } },
        },
      }),
    );
    link.client.postMessage(
      JSON.stringify({
        version: "1.0",
        action: {
          name: "submit",
          surfaceId: MAP_ID,
          sourceComponentId: "submit",
          timestamp: new Date().toISOString(),
          context: {},
          metadata: { extensions: { sw_views: { actionId: "raw-2" } } },
        },
      }),
    );
    await net.flush();
    const codes = frames
      .filter((f) => f.dir === "in" && "agentFunctionResponse" in (f.frame as object))
      .map(
        (f) =>
          (f.frame as { agentFunctionResponse: { error?: { code: string } } }).agentFunctionResponse
            .error?.code,
      );
    expect(codes).toEqual(["not-writable", "disabled"]);
  });
});
