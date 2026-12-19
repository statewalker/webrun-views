import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ViewHub, ViewObject } from "../src/index.js";

const MINUTE = 60 * 1000;

/** A form with drafts, one versioned field (an approval's decision), and a submit. */
class Approval extends ViewObject {
  override type = "Approval";
  constructor(id: string) {
    super(id);
    this.addField("comment", { type: "string" }, "");
    this.addField("amount", { type: "number" }, 1);
    this.addField("decision", { type: "string", nullable: true }, null, "versioned");
    this.addField("view", { type: "object" }, { zoom: 1 }, "continuous");
    this.addAction("submit", "Submit", true, { submit: true });
  }
}

function started() {
  const hub = new ViewHub();
  hub.publish(new Approval("p")); // 1
  hub.handle("Approval", "submit", () => undefined);
  return hub;
}

const submit = (hub: ViewHub, by: string, base: number, session?: string) =>
  hub.run({ id: "p", action: "submit", by, base, ...(session ? { session } : {}) });

describe("stale means changed by someone else since my base, in a versioned field", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("another member typing in a draft field after my last look does not make my submit stale", async () => {
    const hub = started();
    hub.write({ id: "p", field: "comment", value: "mine", by: "a", session: "s" }); // 2
    hub.write({ id: "p", field: "amount", value: 5, by: "b", session: "t" }); // 3
    expect(await submit(hub, "a", 2, "s")).toMatchObject({ accepted: true });
  });

  it("my own second tab typing does not make my first tab's submit stale", async () => {
    const hub = started();
    hub.write({ id: "p", field: "comment", value: "tab 2", by: "a", session: "tab2" }); // 2
    expect(await submit(hub, "a", 1, "tab1")).toMatchObject({ accepted: true });
  });

  it("a continuous write (a pan) does not make a versioned write stale", () => {
    const hub = started();
    hub.write({ id: "p", field: "view", value: { zoom: 3 }, by: "b", session: "t" }); // 2
    expect(
      hub.write({ id: "p", field: "decision", value: "yes", by: "a", session: "s", base: 1 }),
    ).toMatchObject({ accepted: true });
  });

  it("another member's write to a versioned field still makes my submit and my write stale", async () => {
    const hub = started();
    hub.write({ id: "p", field: "decision", value: "no", by: "b", session: "t", base: 1 }); // 2
    hub.write({ id: "p", field: "comment", value: "later", by: "a", session: "s" }); // 3
    expect(await submit(hub, "a", 1, "s")).toMatchObject({
      accepted: false,
      refusal: "stale",
      detail: "changed by b since 1",
    });
    expect(
      hub.write({ id: "p", field: "decision", value: "yes", by: "a", session: "s", base: 1 }),
    ).toMatchObject({ accepted: false, refusal: "stale" });
  });

  it("a submit's own effects still make a second submit on the same version stale", async () => {
    const hub = started();
    hub.handle("Approval", "submit", ({ by }) => {
      hub.write({ id: "p", field: "comment", value: `done by ${by}`, by: "app" });
      return undefined;
    });
    expect(await submit(hub, "a", 1)).toMatchObject({ accepted: true });
    expect(await submit(hub, "b", 1)).toMatchObject({ accepted: false, refusal: "stale" });
  });

  it("an expired history of drafts only does not make a submit stale", async () => {
    const hub = started();
    hub.write({ id: "p", field: "comment", value: "typed", by: "b", session: "t" }); // 2
    vi.advanceTimersByTime(16 * MINUTE); // change 2 is evicted
    hub.write({ id: "p", field: "amount", value: 7, by: "b", session: "t" }); // 3
    expect(await submit(hub, "a", 1, "s")).toMatchObject({ accepted: true });
  });

  it("an expired history with a versioned write is still stale, conservatively", async () => {
    const hub = started();
    hub.write({ id: "p", field: "decision", value: "no", by: "b", session: "t", base: 1 }); // 2
    vi.advanceTimersByTime(16 * MINUTE);
    expect(await submit(hub, "a", 1, "s")).toMatchObject({ accepted: false, refusal: "stale" });
    // a base at or after the last versioned change is checked as usual
    expect(await submit(hub, "a", 2, "s")).toMatchObject({ accepted: true });
  });

  it("survives a restore: drafts still do not count, versioned writes still do", async () => {
    const hub = started();
    hub.write({ id: "p", field: "comment", value: "typed", by: "b", session: "t" }); // 2
    vi.advanceTimersByTime(16 * MINUTE);
    const restored = ViewHub.restore(hub.serialize());
    restored.handle("Approval", "submit", () => undefined);
    expect(await submit(restored, "a", 1, "s")).toMatchObject({ accepted: true });

    const other = started();
    other.write({ id: "p", field: "decision", value: "no", by: "b", base: 1 }); // 2
    const again = ViewHub.restore(other.serialize());
    again.handle("Approval", "submit", () => undefined);
    expect(await submit(again, "a", 1, "s")).toMatchObject({
      accepted: false,
      refusal: "stale",
      detail: "changed by b since 1",
    });
  });

  it("a snapshot's entries without a policy count as conflicts, conservatively", async () => {
    const hub = started();
    hub.write({ id: "p", field: "comment", value: "typed", by: "b" }); // 2
    const snapshot = JSON.parse(hub.serialize());
    for (const entry of snapshot.log.entries) delete entry.policy;
    delete snapshot.conflicts;
    const restored = ViewHub.restore(JSON.stringify(snapshot));
    restored.handle("Approval", "submit", () => undefined);
    expect(await submit(restored, "a", 1, "s")).toMatchObject({
      accepted: false,
      refusal: "stale",
    });
  });
});
