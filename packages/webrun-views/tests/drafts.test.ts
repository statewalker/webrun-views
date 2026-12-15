import { describe, expect, it } from "vitest";
import { FORM_ID, startedHub } from "./fixtures/app.js";
import { checkFrames, type Frame, setup } from "./support.js";

/** The frames a client received from index `from` on. */
const received = (frames: Frame[], clientId: string, from = 0) =>
  frames.slice(from).filter((f) => f.dir === "in" && f.clientId === clientId);

const nameOf = (model: object) => (model as { name?: unknown }).name;

describe("drafts", () => {
  it("drafts are last-writer-wins", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    const B = connect("b");
    await net.flush();
    const a = A.client.write(FORM_ID, "/name", "from A");
    const b = B.client.write(FORM_ID, "/name", "from B");
    net.toServer(B.link);
    net.toServer(A.link);
    await net.flush();
    expect(await a).toEqual({ accepted: true, seq: 4 });
    expect(await b).toEqual({ accepted: true, seq: 3 });
    expect(hub.get(FORM_ID)?.value("name")).toBe("from A");
    for (const c of [A.client, B.client]) {
      expect(nameOf(c.model(FORM_ID))).toBe("from A");
      expect(c.hasPending()).toBe(false);
    }
    checkFrames(frames);
  });

  it("a field update carries the object's new version in the same write's frames", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    const B = connect("b");
    await net.flush();
    const from = frames.length;
    void A.client.write(FORM_ID, "/lat", "48.");
    await net.flush();
    const version = hub.get(FORM_ID)?.version;
    expect(version).toBe(3);
    expect(received(frames, "b", from).map((f) => f.frame)).toEqual([
      { version: "1.0", updateDataModel: { surfaceId: FORM_ID, path: "/lat", value: "48." } },
      { version: "1.0", updateDataModel: { surfaceId: FORM_ID, path: "/meta/version", value: 3 } },
    ]);
    expect(B.client.model(FORM_ID)).toMatchObject({ lat: "48.", meta: { version: 3 } });
    const toA = received(frames, "a", from).map((f) => f.frame);
    expect(toA.slice(0, 2)).toEqual(received(frames, "b", from).map((f) => f.frame));
    expect(toA[2]).toEqual({
      version: "1.0",
      agentFunctionResponse: { functionCallId: expect.any(String), value: { seq: 3 } },
    });
    checkFrames(frames);
  });

  it("writes go out as setData calls with the call id <session>-<n>", async () => {
    const { net, connect, frames } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    void A.client.write(FORM_ID, "/name", "one");
    void A.client.write(FORM_ID, "/name", "two");
    const calls = frames.filter(
      (f) => f.dir === "out" && "callAgentFunction" in (f.frame as object),
    );
    expect(calls.map((f) => f.frame)).toEqual(
      [1, 2].map((n) => ({
        version: "1.0",
        callAgentFunction: {
          surfaceId: FORM_ID,
          functionCallId: `${A.client.session}-${n}`,
          callFunction: {
            "@call": "setData",
            args: { path: "/name", value: n === 1 ? "one" : "two" },
          },
        },
      })),
    );
    await net.flush();
    checkFrames(frames);
  });

  it("the writer's own value shows at once, and no stale echo is ever shown to it", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    const B = connect("b");
    await net.flush();
    const shown: unknown[] = [];
    A.client.onChange(() => shown.push(nameOf(A.client.model(FORM_ID))));

    void B.client.write(FORM_ID, "/name", "from B");
    net.toServer(B.link); // applied first: its update reaches A before A's own answer
    void A.client.write(FORM_ID, "/name", "one");
    expect(nameOf(A.client.model(FORM_ID))).toBe("one");
    expect(A.client.hasPending(FORM_ID, "/name")).toBe(true);
    void A.client.write(FORM_ID, "/name", "two");
    net.toServer(A.link);
    // A's answers wait behind B's update and the echo of "one": deliver them one by one
    while (A.link.toClient.deliverOne()) {}
    await net.flush();

    expect(hub.get(FORM_ID)?.value("name")).toBe("two");
    expect(shown[0]).toBe("one");
    expect(shown.slice(1).every((v) => v === "two")).toBe(true);
    expect(nameOf(A.client.model(FORM_ID))).toBe("two");
    expect(nameOf(A.client.serverModel(FORM_ID))).toBe("two");
    expect(A.client.hasPending()).toBe(false);
    checkFrames(frames);
  });
});

describe("refusals reach the writer only", () => {
  const refused = async (
    path: string,
    value: unknown,
    before?: (hub: ReturnType<typeof startedHub>) => void,
  ) => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    const B = connect("b");
    await net.flush();
    const was = structuredClone(A.client.model(FORM_ID));
    const from = frames.length;
    const outcome = A.client.write(FORM_ID, path, value);
    before?.(hub);
    await net.flush();
    checkFrames(frames);
    return { A, B, hub, was, frames, from, outcome: await outcome };
  };

  it("a path that is not a field is refused not-writable", async () => {
    for (const path of ["/meta/version", "/nope", "/name/first", "/"]) {
      const { A, B, was, frames, from, outcome } = await refused(path, "x");
      expect(outcome).toMatchObject({ accepted: false, refusal: "not-writable" });
      expect(received(frames, "b", from)).toEqual([]);
      expect(received(frames, "a", from).map((f) => f.frame)).toEqual([
        {
          version: "1.0",
          agentFunctionResponse: {
            functionCallId: expect.any(String),
            error: { code: "not-writable", message: expect.any(String) },
          },
        },
      ]);
      expect(A.client.model(FORM_ID)).toEqual(was);
      expect(A.client.hasPending()).toBe(false);
      expect(A.client.refusals).toEqual([
        {
          surfaceId: FORM_ID,
          path,
          value: "x",
          refusal: "not-writable",
          detail: expect.any(String),
        },
      ]);
      expect(B.client.refusals).toEqual([]);
    }
  });

  it("a value failing the field's schema is refused invalid; its layer is dropped", async () => {
    const { A, B, hub, was, frames, from, outcome } = await refused("/name", { text: "x" });
    expect(outcome).toMatchObject({ accepted: false, refusal: "invalid" });
    expect(hub.get(FORM_ID)?.value("name")).toBe("");
    expect(received(frames, "b", from)).toEqual([]);
    expect(A.client.model(FORM_ID)).toEqual(was);
    expect(A.client.refusals.map((r) => r.refusal)).toEqual(["invalid"]);
    expect(B.client.refusals).toEqual([]);
  });

  it("a write to a removed object is refused gone", async () => {
    const { A, B, frames, from, outcome } = await refused("/name", "x", (hub) =>
      hub.remove(FORM_ID),
    );
    expect(outcome).toMatchObject({ accepted: false, refusal: "gone" });
    expect(received(frames, "a", from).map((f) => f.frame)).toContainEqual({
      version: "1.0",
      agentFunctionResponse: {
        functionCallId: expect.any(String),
        error: { code: "gone", message: expect.any(String) },
      },
    });
    expect(received(frames, "b", from).map((f) => f.frame)).toEqual([
      { version: "1.0", deleteSurface: { surfaceId: FORM_ID } },
    ]);
    expect(A.client.refusals.map((r) => r.refusal)).toEqual(["gone"]);
    expect(A.client.hasPending()).toBe(false);
    expect(B.client.refusals).toEqual([]);
  });

  it("a write to a surface this connection never showed is refused gone", async () => {
    const { net, connect, frames } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    const outcome = A.client.write("elsewhere", "/name", "x");
    await net.flush();
    expect(await outcome).toMatchObject({ accepted: false, refusal: "gone" });
    checkFrames(frames);
  });
});

describe("write edges", () => {
  it("a refusal listener already sees the refused layer dropped", async () => {
    const { net, connect } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    const seen: unknown[] = [];
    A.client.onChange((_id, change) => {
      if (change === "refusal") seen.push(nameOf(A.client.model(FORM_ID)));
    });
    void A.client.write(FORM_ID, "/name", ["not", "text"]);
    await net.flush();
    expect(seen).toEqual([""]);
  });

  it("the writer is answered even when another hub listener throws", async () => {
    const { net, hub, connect } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    hub.subscribe(() => {
      throw new Error("boom");
    });
    const outcome = A.client.write(FORM_ID, "/name", "x");
    await expect(net.flush()).rejects.toThrow("boom");
    await net.flush();
    expect(await outcome).toEqual({ accepted: true, seq: 3 });
  });

  it("a call that is not setData with a path and a value is refused invalid", async () => {
    const { net, connect, frames } = setup(startedHub());
    const { client, link } = connect("a");
    await net.flush();
    const calls = [
      { "@call": "other", args: { path: "/name", value: "x" } },
      { "@call": "setData", args: { value: "x" } },
      { "@call": "setData", args: { path: "/name" } },
    ];
    for (const [i, callFunction] of calls.entries()) {
      link.client.postMessage(
        JSON.stringify({
          version: "1.0",
          callAgentFunction: { surfaceId: FORM_ID, functionCallId: `raw-${i}`, callFunction },
        }),
      );
    }
    await net.flush();
    const answers = frames
      .filter((f) => f.dir === "in" && "agentFunctionResponse" in (f.frame as object))
      .map(
        (f) =>
          (f.frame as { agentFunctionResponse: { error?: { code: string } } }).agentFunctionResponse
            .error?.code,
      );
    expect(answers).toEqual(["invalid", "invalid", "invalid"]);
    expect(nameOf(client.model(FORM_ID))).toBe("");
    checkFrames(frames);
  });
});
