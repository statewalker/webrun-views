import { describe, expect, it } from "vitest";
import { ViewHub } from "../src/index.js";
import { MapView } from "./fixtures/map-view.js";

function started() {
  const hub = new ViewHub();
  const map = hub.publish(new MapView("map"));
  return { hub, map };
}

const at = (lat: number, lng: number) => ({ lat, lng });

describe("ViewHub.write (versioned)", () => {
  it("the first write against a version wins; a later one on that version is stale", () => {
    const { hub, map } = started();
    expect(
      hub.write({ id: "map", field: "picked", value: at(1, 2), by: "a", session: "s", base: 1 }),
    ).toEqual({ accepted: true, seq: 2 });
    expect(
      hub.write({ id: "map", field: "picked", value: at(3, 4), by: "b", session: "t", base: 1 }),
    ).toMatchObject({ accepted: false, refusal: "stale" });
    expect(map.value("picked")).toEqual(at(1, 2));
    expect(map.version).toBe(2);
  });

  it("a writer's own changes since its base never make its write stale", () => {
    const { hub } = started();
    hub.write({ id: "map", field: "picked", value: at(1, 2), by: "a", session: "s", base: 1 });
    expect(
      hub.write({ id: "map", field: "picked", value: at(3, 4), by: "a", session: "s", base: 1 }),
    ).toEqual({ accepted: true, seq: 3 });
  });

  it("another session of the same client is someone else", () => {
    const { hub } = started();
    hub.write({ id: "map", field: "picked", value: at(1, 2), by: "a", session: "s", base: 1 });
    expect(
      hub.write({ id: "map", field: "picked", value: at(3, 4), by: "a", session: "u", base: 1 }),
    ).toMatchObject({ accepted: false, refusal: "stale" });
  });

  it("a write on the current version is accepted whoever wrote before", () => {
    const { hub } = started();
    hub.write({ id: "map", field: "picked", value: at(1, 2), by: "b", base: 1 });
    expect(
      hub.write({ id: "map", field: "picked", value: at(3, 4), by: "a", base: 2 }),
    ).toMatchObject({ accepted: true, seq: 3 });
  });

  it("a write without a base (the app's own) is not checked", () => {
    const { hub } = started();
    hub.write({ id: "map", field: "picked", value: at(1, 2), by: "b", base: 1 });
    expect(hub.write({ id: "map", field: "picked", value: null, by: "app" }).accepted).toBe(true);
  });

  it("a draft field ignores base", () => {
    const { hub } = started();
    hub.write({ id: "map", field: "view", value: { center: at(0, 0), zoom: 1 }, by: "b" });
    expect(
      hub.write({
        id: "map",
        field: "view",
        value: { center: at(1, 1), zoom: 2 },
        by: "a",
        base: 1,
      }).accepted,
    ).toBe(true);
  });
});

describe("the stale check's memory", () => {
  it("a base older than the object's publication is stale", () => {
    const hub = new ViewHub();
    hub.publish(new MapView("other"));
    hub.publish(new MapView("map"));
    expect(
      hub.write({ id: "map", field: "picked", value: at(1, 2), by: "a", base: 1 }),
    ).toMatchObject({ accepted: false, refusal: "stale" });
  });

  it("a base older than the remembered changes is stale, conservatively", () => {
    const { hub } = started();
    for (let i = 0; i < 1001; i++) {
      hub.write({ id: "map", field: "picked", value: at(i % 90, 0), by: "a", session: "s" });
    }
    expect(
      hub.write({ id: "map", field: "picked", value: at(1, 1), by: "a", session: "s", base: 1 }),
    ).toMatchObject({ accepted: false, refusal: "stale" });
    expect(
      hub.write({ id: "map", field: "picked", value: at(1, 1), by: "a", session: "s", base: 500 }),
    ).toMatchObject({ accepted: true });
  });
});
