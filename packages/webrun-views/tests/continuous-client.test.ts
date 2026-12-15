import { describe, expect, it } from "vitest";
import type { ClientStub } from "../src/index.js";
import { MAP_ID, startedHub } from "./fixtures/app.js";
import type { MapViewState } from "./fixtures/map-view.js";
import { checkFrames, type Frame, setup } from "./support.js";

const view = (lat: number, lng: number, zoom: number): MapViewState => ({
  center: { lat, lng },
  zoom,
});
const viewOf = (c: ClientStub) => (c.model(MAP_ID) as { view?: MapViewState }).view;
const calls = (frames: Frame[], clientId: string) =>
  frames
    .filter(
      (f) =>
        f.dir === "out" && f.clientId === clientId && "callAgentFunction" in (f.frame as object),
    )
    .map(
      (f) =>
        (
          f.frame as {
            callAgentFunction: {
              functionCallId: string;
              callFunction: { args: { value: unknown } };
            };
          }
        ).callAgentFunction,
    );

describe("client stub: continuous writes", () => {
  it("keeps one write in flight per path; the newest waits, the ones it replaces resolve coalesced", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    const first = A.client.write(MAP_ID, "/view", view(1, 0, 3));
    const second = A.client.write(MAP_ID, "/view", view(2, 0, 3));
    const third = A.client.write(MAP_ID, "/view", view(3, 0, 3));
    expect(calls(frames, "a").map((c) => c.callFunction.args.value)).toEqual([view(1, 0, 3)]);
    expect(await second).toEqual({ accepted: true, seq: 0, coalesced: true });
    expect(viewOf(A.client)).toEqual(view(3, 0, 3));
    await net.flush();
    expect(await first).toEqual({ accepted: true, seq: 3 });
    expect(await third).toEqual({ accepted: true, seq: 4 });
    expect(calls(frames, "a").map((c) => [c.functionCallId, c.callFunction.args.value])).toEqual([
      [`${A.client.session}-1`, view(1, 0, 3)],
      [`${A.client.session}-2`, view(3, 0, 3)],
    ]);
    expect(hub.get(MAP_ID)?.value("view")).toEqual(view(3, 0, 3));
    expect(viewOf(A.client)).toEqual(view(3, 0, 3));
    expect(A.client.hasPending()).toBe(false);
    checkFrames(frames);
  });

  it("sends the waiting write after a refused one", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    const bad = A.client.write(MAP_ID, "/view", { center: { lat: 1, lng: 2 } });
    const good = A.client.write(MAP_ID, "/view", view(5, 5, 5));
    await net.flush();
    expect(await bad).toMatchObject({ accepted: false, refusal: "invalid" });
    expect(await good).toMatchObject({ accepted: true });
    expect(hub.get(MAP_ID)?.value("view")).toEqual(view(5, 5, 5));
    expect(calls(frames, "a")).toHaveLength(2);
  });

  it("does not coalesce draft writes", async () => {
    const { net, connect, frames } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    void A.client.write("form", "/name", "one");
    void A.client.write("form", "/name", "two");
    void A.client.write("form", "/name", "three");
    expect(calls(frames, "a")).toHaveLength(3);
    await net.flush();
  });
});
