// Ported from the views-a2ui prototype's "continuous map view" tests: a shared map's view (center
// and zoom, one continuous field), written by several clients and by a widget bound to it. Timers
// are vitest's fake timers (the binding's throttle reads `Date.now` and sets `setTimeout`).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bindSurfaceValue, type ClientStub, type ViewHub } from "../src/index.js";
import { MAP_ID, startedHub } from "./fixtures/app.js";
import type { MapViewState } from "./fixtures/map-view.js";
import { checkFrames, type Network, setup as setupNet } from "./support.js";

const view = (lat: number, lng: number, zoom: number): MapViewState => ({
  center: { lat, lng },
  zoom,
});
const viewOf = (c: ClientStub) => (c.model(MAP_ID) as { view?: MapViewState }).view;
const hubView = (hub: ViewHub) => hub.get(MAP_ID)?.value("view");

/** Delivers everything, both ways, until nothing is left. The stubs handle frames synchronously,
 * so no timer is needed (the network's own `flush` waits on real timeouts). */
async function flush(net: Network) {
  for (let round = 0; round < 1000; round++) {
    let any = false;
    for (const l of net.links) {
      while (l.toServer.deliverOne()) any = true;
      while (l.toClient.deliverOne()) any = true;
    }
    await Promise.resolve();
    if (!any) return;
  }
  throw new Error("network does not settle");
}

function setup() {
  const s = setupNet(startedHub());
  return { ...s, flush: () => flush(s.net) };
}

/** A fake map widget: like Leaflet, a programmatic `setView` fires movestart, move, moveend. */
function fakeWidget() {
  const handlers: Record<string, Array<() => void>> = { movestart: [], move: [], moveend: [] };
  const fire = (name: string) => {
    for (const h of handlers[name] ?? []) h();
  };
  const w = {
    current: view(0, 0, 1),
    get: () => w.current,
    on: (name: string, h: () => void) => handlers[name]?.push(h),
    setView(v: MapViewState) {
      fire("movestart");
      w.current = v;
      fire("move");
      fire("moveend");
    },
    drag(views: MapViewState[], hold?: () => void) {
      fire("movestart");
      for (const v of views) {
        w.current = v;
        fire("move");
      }
      hold?.();
      fire("moveend");
    },
  };
  return w;
}

function bindWidget(client: ClientStub) {
  const w = fakeWidget();
  const { binding, dispose } = bindSurfaceValue<MapViewState>(client, MAP_ID, "/view", {
    apply: (v) => w.setView(v),
  });
  w.on("movestart", () => binding.begin());
  w.on("move", () => binding.move(w.get()));
  w.on("moveend", () => binding.end(w.get()));
  return { w, binding, dispose };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("continuous map view", () => {
  it("two clients pan concurrently and converge, never showing a stale echo", async () => {
    const { net, hub, connect, frames, flush } = setup();
    const A = connect("a");
    const B = connect("b");
    await flush();
    const seenByB: string[] = [];
    B.client.onChange((id) => {
      if (id === MAP_ID) seenByB.push(JSON.stringify(viewOf(B.client)));
    });
    void A.client.write(MAP_ID, "/view", view(1, 1, 3));
    void B.client.write(MAP_ID, "/view", view(2, 2, 4));
    expect(viewOf(A.client)).toEqual(view(1, 1, 3));
    expect(viewOf(B.client)).toEqual(view(2, 2, 4));
    net.toServer(A.link);
    net.toServer(B.link);
    expect(hubView(hub)).toEqual(view(2, 2, 4));
    net.toClient(B.link); // A's update reaches B before B's own answer: B keeps its own
    net.toClient(A.link);
    await flush();
    for (const c of [A.client, B.client]) {
      expect(viewOf(c)).toEqual(view(2, 2, 4));
      expect(c.hasPending(MAP_ID)).toBe(false);
    }
    expect([...new Set(seenByB)]).toEqual([JSON.stringify(view(2, 2, 4))]);
    checkFrames(frames);
  });

  it("center and zoom are one value: never torn across many writers", async () => {
    const { hub, connect, frames, flush } = setup();
    const clients = [connect("a").client, connect("b").client, connect("c").client];
    await flush();
    const written = new Set([JSON.stringify(viewOf(clients[0] as ClientStub))]);
    const observed: string[] = [];
    for (const c of clients) {
      c.onChange((id) => {
        if (id === MAP_ID) observed.push(JSON.stringify(viewOf(c)));
      });
    }
    for (let i = 0; i < 20; i++) {
      const v = view(i, -i, i % 10);
      written.add(JSON.stringify(v));
      void (clients[i % 3] as ClientStub).write(MAP_ID, "/view", v);
      if (i % 4 === 0) await flush();
    }
    await flush();
    expect(observed.length).toBeGreaterThan(0);
    for (const o of observed) expect(written.has(o), o).toBe(true);
    const finals = clients.map((c) => JSON.stringify(viewOf(c)));
    expect(new Set(finals).size).toBe(1);
    expect(finals[0]).toBe(JSON.stringify(hubView(hub)));
    checkFrames(frames);
  });

  it("no echo loop: applying a remote view writes nothing back", async () => {
    const { connect, flush } = setup();
    const A = connect("a");
    const B = connect("b");
    await flush();
    const wb = bindWidget(B.client);
    void A.client.write(MAP_ID, "/view", view(5, 5, 5));
    await flush();
    expect(wb.w.get()).toEqual(view(5, 5, 5));
    expect(wb.binding.writes).toBe(0);
    expect(B.link.toServer.items).toEqual([]);
    wb.dispose();
  });

  it("defers remote updates during a gesture; the gesture's final write wins", async () => {
    const { net, hub, connect, frames, flush } = setup();
    const A = connect("a");
    const B = connect("b");
    await flush();
    const g = bindWidget(B.client);
    g.binding.begin();
    void A.client.write(MAP_ID, "/view", view(7, 7, 7));
    net.toServer(A.link);
    net.toClient(B.link);
    const shownDuring = g.w.get();
    expect(g.binding.deferred).toEqual(view(7, 7, 7));
    g.w.current = view(3, 3, 3);
    g.binding.end(view(3, 3, 3));
    expect(shownDuring).not.toEqual(view(7, 7, 7));
    await flush();
    expect(hubView(hub)).toEqual(view(3, 3, 3));
    expect(g.w.get()).toEqual(view(3, 3, 3));
    expect(viewOf(A.client)).toEqual(view(3, 3, 3));
    checkFrames(frames);
    g.dispose();
  });

  it("throttles moves and coalesces writes: one in flight, the newest queued", async () => {
    const { hub, connect, frames, flush } = setup();
    const B = connect("b");
    await flush();
    const g = bindWidget(B.client);
    g.w.drag([view(1, 0, 3), view(2, 0, 3), view(3, 0, 3), view(4, 0, 3)]);
    // The first move is sent at once, the rest throttled; the end writes the final value, which
    // waits behind the write in flight.
    const out = B.link.toServer.items.map((s) => JSON.parse(s)).filter((f) => f.callAgentFunction);
    expect(out.length).toBe(1);
    await flush();
    expect(hubView(hub)).toEqual(view(4, 0, 3));
    expect(g.binding.writes).toBe(2);
    checkFrames(frames);
    g.dispose();
  });
});
