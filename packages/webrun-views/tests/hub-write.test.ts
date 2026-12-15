import { describe, expect, it } from "vitest";
import { ViewHub, type ViewHubEvent } from "../src/index.js";
import { Form } from "./fixtures/form.js";

function started() {
  const hub = new ViewHub();
  const form = hub.publish(new Form("f"));
  const events: ViewHubEvent[] = [];
  hub.subscribe((e) => events.push(e));
  return { hub, form, events };
}

describe("ViewHub.write (drafts)", () => {
  it("applies a draft write: the value, the object's version, one ordered field event", () => {
    const { hub, form, events } = started();
    expect(hub.write({ id: "f", field: "name", value: "Zurich", by: "a" })).toEqual({
      accepted: true,
      seq: 2,
    });
    expect(form.value("name")).toBe("Zurich");
    expect(form.version).toBe(2);
    expect(events).toEqual([
      { seq: 2, kind: "field", id: "f", field: "name", value: "Zurich", by: "a" },
    ]);
  });

  it("the last writer wins", () => {
    const { hub, form } = started();
    hub.write({ id: "f", field: "name", value: "from A", by: "a" });
    expect(hub.write({ id: "f", field: "name", value: "from B", by: "b" })).toMatchObject({
      accepted: true,
      seq: 3,
    });
    expect(form.value("name")).toBe("from B");
  });

  it("a draft holds what is being typed: text in a number field, null to clear it", () => {
    const { hub, form } = started();
    expect(hub.write({ id: "f", field: "lat", value: "48.", by: "a" }).accepted).toBe(true);
    expect(form.value("lat")).toBe("48.");
    expect(hub.write({ id: "f", field: "lat", value: 120, by: "a" }).accepted).toBe(true);
    expect(hub.write({ id: "f", field: "name", value: null, by: "a" }).accepted).toBe(true);
    expect(form.value("name")).toBeNull();
  });

  it("refuses gone, not-writable and invalid writes, changing nothing", () => {
    const { hub, form, events } = started();
    expect(hub.write({ id: "nope", field: "name", value: "x", by: "a" })).toMatchObject({
      accepted: false,
      refusal: "gone",
    });
    expect(hub.write({ id: "f", field: "title", value: "x", by: "a" })).toMatchObject({
      accepted: false,
      refusal: "not-writable",
    });
    for (const value of [{ text: "x" }, ["x"], undefined]) {
      expect(hub.write({ id: "f", field: "name", value, by: "a" })).toMatchObject({
        accepted: false,
        refusal: "invalid",
      });
    }
    expect(hub.write({ id: "f", field: "lat", value: true, by: "a" })).toMatchObject({
      accepted: false,
      refusal: "invalid",
    });
    hub.remove("f");
    expect(hub.write({ id: "f", field: "name", value: "x", by: "a" })).toMatchObject({
      accepted: false,
      refusal: "gone",
    });
    expect(form.value("name")).toBe("");
    expect(events.map((e) => e.kind)).toEqual(["removed"]);
  });

  it("applies a writer session's write once: a re-sent write id is answered duplicate", () => {
    const { hub, form, events } = started();
    const w = { id: "f", field: "name", by: "a", session: "s1" };
    expect(hub.write({ ...w, value: "one", writeId: 1 })).toEqual({ accepted: true, seq: 2 });
    expect(hub.write({ ...w, value: "two", writeId: 2 })).toEqual({ accepted: true, seq: 3 });
    expect(hub.write({ ...w, value: "two", writeId: 2 })).toEqual({
      accepted: true,
      seq: 3,
      duplicate: true,
    });
    expect(hub.write({ ...w, value: "one", writeId: 1 })).toMatchObject({ duplicate: true });
    expect(form.value("name")).toBe("two");
    // another session, or another writer, has its own numbers
    expect(hub.write({ ...w, session: "s2", value: "s2", writeId: 1 })).toEqual({
      accepted: true,
      seq: 4,
    });
    expect(hub.write({ ...w, by: "b", value: "b", writeId: 1 })).toEqual({
      accepted: true,
      seq: 5,
    });
    expect(events).toHaveLength(4);
  });
});
