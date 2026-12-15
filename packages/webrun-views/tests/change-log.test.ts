import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ViewHub } from "../src/index.js";
import { Form } from "./fixtures/form.js";
import { MapView } from "./fixtures/map-view.js";

const at = (lat: number, lng: number) => ({ lat, lng });
const MINUTE = 60 * 1000;

function started() {
  const hub = new ViewHub();
  hub.publish(new Form("f")); // 1
  hub.publish(new MapView("map")); // 2
  return hub;
}

describe("the bounded change log", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("deduplicates a re-sent write for 15 minutes; once evicted by age, it is applied again", () => {
    const hub = started();
    const w = { id: "f", field: "name", value: "one", by: "a", session: "s", writeId: 1 };
    expect(hub.write(w)).toEqual({ accepted: true, seq: 3 });
    vi.advanceTimersByTime(15 * MINUTE);
    expect(hub.write(w)).toEqual({ accepted: true, seq: 3, duplicate: true });
    vi.advanceTimersByTime(1);
    expect(hub.write(w)).toEqual({ accepted: true, seq: 4 });
  });

  it("deduplicates within its last 1000 entries; an entry evicted by size no longer does", () => {
    const hub = started();
    const w = { id: "f", field: "name", value: "one", by: "a", session: "s", writeId: 1 };
    expect(hub.write(w)).toEqual({ accepted: true, seq: 3 });
    // 999 later changes: the write is the oldest of the 1000 kept
    for (let i = 0; i < 999; i++)
      hub.write({ id: "f", field: "description", value: `${i}`, by: "b" });
    expect(hub.write(w)).toMatchObject({ duplicate: true });
    hub.write({ id: "f", field: "description", value: "one more", by: "b" });
    expect(hub.write(w)).toEqual({ accepted: true, seq: 1004 });
  });

  it("refuses stale, conservatively, a base older than the oldest kept entry (by age)", () => {
    const hub = started();
    hub.write({ id: "map", field: "picked", value: at(1, 2), by: "a", session: "s" }); // 3, by a
    vi.advanceTimersByTime(10 * MINUTE);
    // a's own change since base 2: not stale while the log holds it
    expect(
      hub.write({ id: "map", field: "picked", value: at(3, 4), by: "a", session: "s", base: 2 }),
    ).toMatchObject({ accepted: true, seq: 4 });
    vi.advanceTimersByTime(5 * MINUTE + 1);
    // change 3 is evicted: whose it was is unknown, so a base before it is refused
    expect(
      hub.write({ id: "map", field: "picked", value: at(5, 6), by: "a", session: "s", base: 2 }),
    ).toMatchObject({ accepted: false, refusal: "stale" });
    // a base at or after the oldest kept entry is still checked by owner
    expect(
      hub.write({ id: "map", field: "picked", value: at(5, 6), by: "a", session: "s", base: 3 }),
    ).toMatchObject({ accepted: true });
  });

  it("an idle object is never stale, however old the log: nothing changed since its base", () => {
    const hub = started();
    vi.advanceTimersByTime(60 * MINUTE);
    expect(
      hub.write({ id: "map", field: "picked", value: at(1, 2), by: "a", base: 2 }),
    ).toMatchObject({ accepted: true });
  });

  it("survives a restore: a re-send is still a duplicate, a stale base still stale", () => {
    const hub = started();
    const w = { id: "f", field: "name", value: "one", by: "a", session: "s", writeId: 1 };
    hub.write(w); // 3
    hub.write({ id: "map", field: "picked", value: at(1, 2), by: "b", session: "t", base: 2 }); // 4
    const restored = ViewHub.restore(hub.serialize());
    expect(restored.write(w)).toEqual({ accepted: true, seq: 3, duplicate: true });
    expect(
      restored.write({ id: "map", field: "picked", value: at(3, 4), by: "a", base: 2 }),
    ).toMatchObject({ accepted: false, refusal: "stale", detail: "changed by b since 2" });
    // the log's age bound runs on in the restored hub
    vi.advanceTimersByTime(15 * MINUTE + 1);
    expect(restored.write(w)).toEqual({ accepted: true, seq: 5 });
  });
});
