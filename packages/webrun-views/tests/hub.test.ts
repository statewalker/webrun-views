import { describe, expect, it } from "vitest";
import { ViewHub, type ViewHubEvent, ViewObject } from "../src/index.js";

describe("ViewHub", () => {
  it("numbers publish and remove with one sequence; an object's version is its publish", () => {
    const hub = new ViewHub();
    const events: ViewHubEvent[] = [];
    hub.subscribe((e) => events.push(e));
    const a = hub.publish(new ViewObject("a"));
    hub.publish(new ViewObject("b"));
    expect(hub.remove("a")).toBe(true);
    expect(hub.remove("a")).toBe(false);
    expect(events).toEqual([
      { seq: 1, kind: "published", id: "a" },
      { seq: 2, kind: "published", id: "b" },
      { seq: 3, kind: "removed", id: "a" },
    ]);
    expect(a.version).toBe(1);
    expect(hub.list().map((o) => o.id)).toEqual(["b"]);
    expect(hub.get("a")).toBeUndefined();
  });

  it("refuses to publish an id twice", () => {
    const hub = new ViewHub();
    hub.publish(new ViewObject("a"));
    expect(() => hub.publish(new ViewObject("a"))).toThrow(/already published: a/);
  });

  it("delivers events in sequence order when a subscriber changes the hub while handling one", () => {
    const hub = new ViewHub();
    const first: number[] = [];
    const second: number[] = [];
    hub.subscribe((e) => {
      first.push(e.seq);
      if (e.kind === "published" && e.id === "a") hub.remove("a");
    });
    hub.subscribe((e) => second.push(e.seq));
    hub.publish(new ViewObject("a"));
    expect(first).toEqual([1, 2]);
    expect(second).toEqual([1, 2]);
  });

  it("runs every listener when one throws, then rethrows", () => {
    const hub = new ViewHub();
    const seen: number[] = [];
    hub.subscribe(() => {
      throw new Error("boom");
    });
    hub.subscribe((e) => seen.push(e.seq));
    expect(() => hub.publish(new ViewObject("a"))).toThrow("boom");
    expect(seen).toEqual([1]);
    expect(hub.get("a")).toBeDefined();
    expect(() => hub.remove("a")).toThrow("boom");
    expect(seen).toEqual([1, 2]);
  });

  it("stops delivering to an unsubscribed listener", () => {
    const hub = new ViewHub();
    const seen: number[] = [];
    const off = hub.subscribe((e) => seen.push(e.seq));
    hub.publish(new ViewObject("a"));
    off();
    hub.remove("a");
    expect(seen).toEqual([1]);
  });
});
