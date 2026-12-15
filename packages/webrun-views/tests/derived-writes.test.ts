import { describe, expect, it } from "vitest";
import { ViewHub, ViewObject } from "../src/index.js";
import { FORM_ID, startedHub } from "./fixtures/app.js";
import type { Form } from "./fixtures/form.js";
import { checkFrames, type Frame, setup } from "./support.js";

/** An object with two text fields, served through the generic form (`/fields/<name>`). */
class Pair extends ViewObject {
  constructor(id: string) {
    super(id);
    this.addField("a", { type: "string" }, "");
    this.addField("b", { type: "string" }, "");
  }
}

const dataUpdates = (frames: Frame[], clientId: string, from: number) =>
  frames
    .slice(from)
    .filter(
      (f) => f.dir === "in" && f.clientId === clientId && "updateDataModel" in (f.frame as object),
    )
    .map((f) => {
      const { path, value } = (f.frame as { updateDataModel: { path: string; value: unknown } })
        .updateDataModel;
      return [path, value];
    });

describe("writes derived from a write", () => {
  it("a subscriber's write notifies the field and the object", async () => {
    const { net, hub, connect } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    const form = hub.get(FORM_ID) as Form;
    const seen: string[] = [];
    form.fields.name?.onUpdate(() => seen.push(`field ${form.value("name")}`));
    form.onUpdate(() => seen.push(`object ${form.version}`));
    void A.client.write(FORM_ID, "/name", "Zurich");
    await net.flush();
    expect(seen).toEqual(["field Zurich", "object 3"]);
  });

  it("a derived write from onUpdate is ordered after the write on the wire", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    connect("b");
    await net.flush();
    const form = hub.get(FORM_ID) as Form;
    form.fields.name?.onUpdate(() =>
      hub.write({
        id: FORM_ID,
        field: "description",
        value: `about ${form.value("name")}`,
        by: "app",
      }),
    );
    const from = frames.length;
    const outcome = A.client.write(FORM_ID, "/name", "Zurich");
    await net.flush();
    expect(await outcome).toEqual({ accepted: true, seq: 3 });
    expect(dataUpdates(frames, "b", from)).toEqual([
      ["/name", "Zurich"],
      ["/meta/version", 3],
      ["/description", "about Zurich"],
      ["/meta/version", 4],
    ]);
    checkFrames(frames);
  });

  it("a derived write from a hub listener: each write's frames carry its own version", async () => {
    const hub = new ViewHub();
    hub.publish(new ViewObject("other"));
    hub.publish(new Pair("pair"));
    hub.subscribe((e) => {
      if (e.kind === "field" && e.field === "a") {
        hub.write({ id: "pair", field: "b", value: `${e.value}!`, by: "app" });
      }
    });
    const { net, connect, frames } = setup(hub);
    const A = connect("a");
    connect("b");
    await net.flush();
    const from = frames.length;
    void A.client.write("pair", "/fields/a", "x");
    await net.flush();
    for (const id of ["a", "b"]) {
      expect(dataUpdates(frames, id, from)).toEqual([
        ["/fields/a", "x"],
        ["/meta/version", 3],
        ["/fields/b", "x!"],
        ["/meta/version", 4],
      ]);
    }
    checkFrames(frames);
  });

  it("the field and the object are notified even when a hub listener throws", () => {
    const hub = startedHub();
    const form = hub.get(FORM_ID) as Form;
    let notified = 0;
    form.onUpdate(() => notified++);
    hub.subscribe(() => {
      throw new Error("boom");
    });
    expect(() => hub.write({ id: FORM_ID, field: "name", value: "x", by: "a" })).toThrow("boom");
    expect(notified).toBe(1);
  });
});
