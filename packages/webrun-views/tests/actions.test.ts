import { describe, expect, it } from "vitest";
import { type ClientStub, defineViewType, ui, ViewHub, ViewObject } from "../src/index.js";
import { FORM_ID, startedHub } from "./fixtures/app.js";
import { checkFrames, type Frame, setup, webCoreRefusals } from "./support.js";

/** Runs an event the way a button does: its base is the version the client shows. */
const press = (client: ClientStub, surfaceId: string, name: string, extra = {}) =>
  client.run(surfaceId, {
    name,
    sourceComponentId: name,
    context: { base: client.version(surfaceId), ...extra },
  });

const received = (frames: Frame[], clientId: string, from = 0) =>
  frames.slice(from).filter((f) => f.dir === "in" && f.clientId === clientId);

const statusOf = (client: ClientStub, surfaceId: string, event = "submit") =>
  (client.serverModel(surfaceId) as { meta?: { actions?: Record<string, unknown> } }).meta
    ?.actions?.[event];

describe("actions over the wire", () => {
  it("an action goes out as an A2UI action with an actionId; the outcome reaches its runner only", async () => {
    const { net, connect, frames } = setup(startedHub());
    const A = connect("a");
    const B = connect("b");
    await net.flush();
    const from = frames.length;
    const run = press(A.client, FORM_ID, "submit");
    const sent = frames.at(-1)?.frame as { action: Record<string, unknown> };
    expect(sent).toEqual({
      version: "1.0",
      action: {
        name: "submit",
        surfaceId: FORM_ID,
        sourceComponentId: "submit",
        timestamp: expect.any(String),
        context: { base: 2 },
        metadata: { extensions: { sw_views: { actionId: `${A.client.session}-1` } } },
      },
    });
    expect(statusOf(A.client, FORM_ID)).toBeUndefined();
    expect(A.client.model(FORM_ID)).toMatchObject({
      meta: {
        actions: { submit: { status: "running", error: "", actionId: `${A.client.session}-1` } },
      },
    });
    await net.flush();
    const outcome = await run;
    expect(outcome).toEqual({
      accepted: false,
      refusal: "invalid",
      detail: "name is required; lat is required; lng is required",
    });
    expect(received(frames, "a", from).map((f) => f.frame)).toEqual([
      {
        version: "1.0",
        updateDataModel: {
          surfaceId: FORM_ID,
          path: "/meta/actions/submit",
          value: {
            status: "failed",
            error: "invalid: name is required; lat is required; lng is required",
            actionId: `${A.client.session}-1`,
          },
        },
      },
      {
        version: "1.0",
        agentFunctionResponse: {
          functionCallId: `${A.client.session}-1`,
          error: {
            code: "invalid",
            message: "name is required; lat is required; lng is required",
          },
        },
      },
    ]);
    expect(received(frames, "b", from)).toEqual([]);
    expect(statusOf(B.client, FORM_ID)).toBeUndefined();
    expect(await A.client.lastRun(FORM_ID, "submit")).toEqual(outcome);
    checkFrames(frames);
  });

  it("an action whose handler removes its own surface still reports to its runner", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    for (const [path, value] of [
      ["/name", "Bern"],
      ["/lat", 46.9],
      ["/lng", "7.44"],
    ]) {
      void A.client.write(FORM_ID, path as string, value);
    }
    await net.flush();
    const run = press(A.client, FORM_ID, "submit");
    await net.flush();
    expect(await run).toEqual({ accepted: true, seq: 7 });
    expect(A.client.surfaceIds()).not.toContain(FORM_ID);
    const result = hub.list().find((o) => o.type === "Result");
    expect(result?.data).toMatchObject({ name: "Bern", lat: 46.9, lng: 7.44, submittedBy: "a" });
    expect(A.client.surfaceIds()).toContain(result?.id);
    checkFrames(frames);
    expect(webCoreRefusals(frames)).toEqual([]);
  });

  it("an action on a surface that is gone is refused gone", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    const run = press(A.client, FORM_ID, "submit");
    hub.remove(FORM_ID);
    await net.flush();
    expect(await run).toMatchObject({ accepted: false, refusal: "gone" });
    checkFrames(frames);
  });

  it("a2ui.events maps A2UI events to actions; the context's other values are the input", async () => {
    class Doc extends ViewObject {
      override type = "Doc";
      constructor(id: string) {
        super(id);
        this.addAction("save", "Save");
      }
    }
    const DocType = defineViewType<Doc>({
      type: "Doc",
      create: (id) => new Doc(id),
      a2ui: {
        fields: {},
        events: { store: "save" },
        components: () => [ui.card("root", "store"), ...ui.button("store", "Save", "store")],
      },
    });
    const hub = new ViewHub({ Doc: DocType });
    hub.publish(new Doc("doc"));
    const inputs: unknown[] = [];
    hub.handle("Doc", "save", ({ input }) => {
      inputs.push(input);
      return undefined;
    });
    const { net, connect, frames } = setup(hub);
    const A = connect("a");
    await net.flush();
    const stored = press(A.client, "doc", "store", { as: "pdf" });
    const unknown = press(A.client, "doc", "save");
    await net.flush();
    expect(await stored).toMatchObject({ accepted: true });
    expect(await unknown).toMatchObject({ accepted: false, refusal: "gone" });
    expect(inputs).toEqual([{ as: "pdf" }]);
    expect(statusOf(A.client, "doc", "store")).toMatchObject({ status: "done", error: "" });
    checkFrames(frames);
  });

  it("an action without a base runs unchecked, unless it is a submit (refused stale)", async () => {
    const { net, connect, frames } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    const reset = A.client.run(FORM_ID, { name: "reset", sourceComponentId: "reset" });
    const submit = A.client.run(FORM_ID, { name: "submit", sourceComponentId: "submit" });
    await net.flush();
    expect(await reset).toMatchObject({ accepted: true });
    expect(await submit).toMatchObject({
      accepted: false,
      refusal: "stale",
      detail: "no base version",
    });
    checkFrames(frames);
  });

  it("a plain A2UI action with no actionId gets its outcome in the data model only", async () => {
    const { net, connect, frames } = setup(startedHub());
    const { client, link } = connect("a");
    await net.flush();
    const from = frames.length;
    link.client.postMessage(
      JSON.stringify({
        version: "1.0",
        action: {
          name: "reset",
          surfaceId: FORM_ID,
          sourceComponentId: "reset",
          timestamp: new Date().toISOString(),
          context: { base: 2 },
        },
      }),
    );
    await net.flush();
    expect(received(frames, "a", from).map((f) => Object.keys(f.frame as object)[1])).toEqual([
      "updateDataModel", // the map's view
      "updateDataModel", // its version
      "updateDataModel", // the outcome
    ]);
    expect(statusOf(client, FORM_ID, "reset")).toEqual({ status: "done", error: "", actionId: "" });
  });
});
