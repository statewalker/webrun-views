import { describe, expect, it } from "vitest";
import { ViewHub } from "../src/index.js";
import { MapView } from "./fixtures/map-view.js";

function started() {
  const hub = new ViewHub();
  const map = hub.publish(new MapView("map"));
  return { hub, map };
}

const view = (lat: number, lng: number, zoom: number) => ({ center: { lat, lng }, zoom });

describe("ViewHub.write (continuous)", () => {
  it("the last writer wins, the whole value at once", () => {
    const { hub, map } = started();
    expect(hub.write({ id: "map", field: "view", value: view(1, 2, 3), by: "a" })).toEqual({
      accepted: true,
      seq: 2,
    });
    expect(hub.write({ id: "map", field: "view", value: view(4, 5, 6), by: "b" })).toEqual({
      accepted: true,
      seq: 3,
    });
    expect(map.value("view")).toEqual(view(4, 5, 6));
    expect(map.version).toBe(3);
  });

  it("refuses a value that is not whole: a missing part, a wrong kind, out of range, null", () => {
    const { hub, map } = started();
    const before = map.value("view");
    for (const value of [
      { center: { lat: 1, lng: 2 } },
      { center: { lat: 1 }, zoom: 3 },
      { center: { lat: "1", lng: 2 }, zoom: 3 },
      view(1, 2, 25),
      view(100, 2, 3),
      null,
      "x",
    ]) {
      expect(
        hub.write({ id: "map", field: "view", value, by: "a" }),
        JSON.stringify(value),
      ).toMatchObject({ accepted: false, refusal: "invalid" });
    }
    expect(map.value("view")).toEqual(before);
    expect(hub.seq).toBe(1);
  });
});
