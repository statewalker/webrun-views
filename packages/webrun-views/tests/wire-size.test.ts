// The size guard on the wire (statewalker/statewalker-root#907; ADR surface-data-and-editor-races,
// decision 2): a value above `WIRE_WARN_BYTES` goes through with a warning; one above
// `WIRE_MAX_BYTES`, below the Workers frame limit, is refused `too-large`, and the refusal
// reaches its writer. A value is measured as its JSON text in UTF-8 bytes.

import { describe, expect, it } from "vitest";
import {
  ClientStub,
  defineViewType,
  type OversizeReport,
  sendFrame,
  serve,
  ui,
  ViewHub,
  ViewObject,
  valueBytes,
  WIRE_MAX_BYTES,
  WIRE_WARN_BYTES,
} from "../src/index.js";
import { Network } from "./support.js";

class Doc extends ViewObject {
  override type = "Doc";
  constructor(id: string, body = "") {
    super(id);
    this.addField("body", { title: "Body", type: "string" }, body, "draft");
    this.addField("title", { title: "Title", type: "string" }, "", "draft");
    this.addAction("save", "Save", true);
  }
}

const DocType = defineViewType<Doc>({
  type: "Doc",
  create: (id) => new Doc(id),
  a2ui: {
    fields: { "/body": "body", "/title": "title" },
    components: (d) => [
      ui.card("root", "col"),
      ui.column("col", ["body", "title", "save"]),
      ui.textField("body", "/body", "Body", d.fields.body?.schema ?? {}, { long: true }),
      ui.textField("title", "/title", "Title", d.fields.title?.schema ?? {}),
      ...ui.button("save", "Save", "save"),
    ],
  },
});

/** A string whose JSON text is `bytes` bytes long. */
const sized = (bytes: number) => "x".repeat(bytes - 2);

function world(body = "") {
  const hub = new ViewHub({ Doc: DocType });
  hub.handle("Doc", "save", () => undefined);
  hub.publish(new Doc("doc", body));
  const net = new Network();
  const reports: OversizeReport[] = [];
  const sent: unknown[] = [];
  const connect = (clientId: string) => {
    const link = net.link();
    serve(hub, link.server, { onOversize: (r) => reports.push(r) });
    const client = new ClientStub(clientId);
    client.onFrame((dir, frame) => dir === "out" && sent.push(frame));
    client.connect(link.client);
    return { client, link };
  };
  return { hub, net, reports, sent, connect };
}

const setDataCalls = (sent: unknown[]) =>
  sent.filter((f) => typeof f === "object" && f !== null && "callAgentFunction" in f);

describe("the size of a value on the wire", () => {
  it("is its JSON text in UTF-8 bytes", () => {
    expect(valueBytes("abc")).toBe(5);
    expect(valueBytes("é")).toBe(4);
    expect(valueBytes({ a: [1, 2] })).toBe(11);
    expect(WIRE_WARN_BYTES).toBe(256 * 1024);
    // below Cloudflare Workers' 1 MiB WebSocket frame, with room for the frame around the value
    expect(WIRE_MAX_BYTES).toBeLessThan(1024 * 1024);
    expect(WIRE_MAX_BYTES).toBeGreaterThan(WIRE_WARN_BYTES);
  });
});

describe("a write above the hard cap", () => {
  it("is refused too-large by the client stub, never sent, and the writer learns it", async () => {
    const { hub, net, sent, connect } = world();
    const { client } = connect("a");
    await net.flush();
    const outcome = client.write("doc", "/body", sized(WIRE_MAX_BYTES + 1));
    await net.flush();
    expect(await outcome).toMatchObject({ accepted: false, refusal: "too-large" });
    expect(setDataCalls(sent)).toEqual([]);
    expect(client.refusals.map((r) => r.refusal)).toEqual(["too-large"]);
    expect(client.model("doc").body).toBe("");
    expect(hub.get("doc")?.value("body")).toBe("");
  });

  it("is refused too-large by the server stub to its writer when another client sends it", async () => {
    const { hub, net, reports, connect } = world();
    const { link } = connect("a");
    const answers: unknown[] = [];
    link.client.addEventListener("message", (e) => answers.push(JSON.parse(String(e.data))));
    await net.flush();
    sendFrame(link.client, {
      version: "1.0",
      callAgentFunction: {
        surfaceId: "doc",
        functionCallId: "raw-1",
        callFunction: {
          "@call": "setData",
          args: { path: "/body", value: sized(WIRE_MAX_BYTES + 1) },
        },
      },
    });
    await net.flush();
    expect(answers).toContainEqual({
      version: "1.0",
      agentFunctionResponse: {
        functionCallId: "raw-1",
        error: { code: "too-large", message: expect.stringContaining("/body") },
      },
    });
    expect(hub.get("doc")?.value("body")).toBe("");
    expect(reports).toMatchObject([{ surfaceId: "doc", path: "/body", refused: true, by: "a" }]);
  });

  it("refuses a run whose context is above the cap, at both ends", async () => {
    const { net, sent, connect } = world();
    const { client } = connect("a");
    await net.flush();
    const outcome = client.run("doc", { name: "save", context: { text: sized(WIRE_MAX_BYTES) } });
    await net.flush();
    expect(await outcome).toMatchObject({ accepted: false, refusal: "too-large" });
    expect(sent.filter((f) => typeof f === "object" && f !== null && "action" in f)).toEqual([]);
  });
});

describe("a write between the warning and the cap", () => {
  it("goes through, and the server stub warns", async () => {
    const { hub, net, reports, connect } = world();
    const { client } = connect("a");
    const B = connect("b");
    await net.flush();
    const big = sized(WIRE_WARN_BYTES + 1);
    const outcome = client.write("doc", "/body", big);
    await net.flush();
    expect(await outcome).toMatchObject({ accepted: true });
    expect(hub.get("doc")?.value("body")).toBe(big);
    expect(B.client.model("doc").body).toBe(big);
    expect(reports.length).toBeGreaterThan(0);
    for (const r of reports) {
      expect(r).toMatchObject({ surfaceId: "doc", path: "/body", refused: false });
      expect(r.bytes).toBe(WIRE_WARN_BYTES + 1);
    }
  });
});

describe("an app's value above the cap", () => {
  it("is not sent to subscribers; the server stub reports it, and the rest still flows", async () => {
    const { hub, net, reports, connect } = world();
    const { client } = connect("a");
    await net.flush();
    hub.write({ id: "doc", field: "body", value: sized(WIRE_MAX_BYTES + 1), by: "app" });
    hub.write({ id: "doc", field: "title", value: "Small", by: "app" });
    await net.flush();
    expect(client.model("doc").body).toBe("");
    expect(client.model("doc").title).toBe("Small");
    expect(reports).toMatchObject([{ surfaceId: "doc", path: "/body", refused: true, by: "app" }]);
  });

  it("is left out of a surface when it opens, and reported", async () => {
    const { net, reports, connect } = world(sized(WIRE_MAX_BYTES + 1));
    const { client } = connect("a");
    await net.flush();
    expect(client.surfaceIds()).toEqual(["doc"]);
    expect(client.model("doc").body).toBeUndefined();
    expect(client.model("doc").title).toBe("");
    expect(reports).toMatchObject([{ surfaceId: "doc", path: "/body", refused: true }]);
  });
});
