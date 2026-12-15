import { describe, expect, it } from "vitest";
import {
  type A2uiComponent,
  type AccessPolicy,
  ClientStub,
  PROFILE_KEY,
  serve,
  ViewHub,
} from "../src/index.js";
import { FORM_ID, MAP_ID, viewTypes } from "./fixtures/app.js";
import { Form } from "./fixtures/form.js";
import { MapView, type MapViewState } from "./fixtures/map-view.js";
import { Note } from "./fixtures/note.js";
import { checkFrames, type Frame, Network, setup, webCoreRefusals } from "./support.js";

const NOTE_ID = "ops-note";

/** The prototype's policy: the operator note only for `ops-*` subscribers; agents may not move
 * the shared map's view, nor name the form. */
const accessPolicy: AccessPolicy = {
  canSee: (clientId, object) => object.id !== NOTE_ID || clientId.startsWith("ops"),
  canWrite: (clientId, object, field) =>
    !(
      clientId.startsWith("agent") &&
      ((object.type === "MapView" && field === "view") ||
        (object.type === "Form" && field === "name"))
    ),
};

function accessHub(access?: AccessPolicy): ViewHub {
  const hub = new ViewHub(viewTypes, access ? { access } : {});
  hub.publish(new MapView(MAP_ID));
  hub.publish(new Form(FORM_ID));
  hub.publish(new Note(NOTE_ID, "Operator note", "Only ops-* subscribers receive this."));
  return hub;
}

const view = (lat: number, lng: number, zoom: number): MapViewState => ({
  center: { lat, lng },
  zoom,
});

const received = (frames: Frame[], clientId: string) =>
  JSON.stringify(frames.filter((x) => x.dir === "in" && x.clientId === clientId));

const component = (c: ClientStub, surfaceId: string, id: string): A2uiComponent | undefined =>
  c.surface(surfaceId)?.components.find((x) => x.id === id);

const readOnly = (x: A2uiComponent | undefined) =>
  (x?.metadata as { extensions?: Record<string, { readOnly?: boolean }> } | undefined)
    ?.extensions?.[PROFILE_KEY]?.readOnly === true;

describe("access", () => {
  it("canSee hides an object: that subscriber never receives it", async () => {
    const { net, connect, frames } = setup(accessHub(accessPolicy));
    const ops = connect("ops-2").client;
    const other = connect("react-1").client;
    await net.flush();
    expect(ops.surfaceIds()).toContain(NOTE_ID);
    expect(other.surfaceIds()).not.toContain(NOTE_ID);
    expect(received(frames, "ops-2")).toContain(NOTE_ID);
    expect(received(frames, "react-1")).not.toContain(NOTE_ID);
    expect(ops.serverModel(NOTE_ID)).toMatchObject({
      text: "Only ops-* subscribers receive this.",
    });
    checkFrames(frames);
  });

  it("a hidden object published later is not sent either", async () => {
    const { net, hub, connect, frames } = setup(new ViewHub(viewTypes, { access: accessPolicy }));
    const ops = connect("ops-2").client;
    const other = connect("react-1").client;
    await net.flush();
    hub.publish(new Note(NOTE_ID, "Operator note", "secret"));
    await net.flush();
    expect(ops.surfaceIds()).toEqual([NOTE_ID]);
    expect(other.surfaceIds()).toEqual([]);
    expect(received(frames, "react-1")).not.toContain("secret");
  });

  it("a write canWrite forbids is refused not-writable", async () => {
    const { net, hub, connect } = setup(accessHub(accessPolicy));
    const agent = connect("agent-1").client;
    await net.flush();
    const before = hub.get(MAP_ID)?.value("view");
    const out = agent.write(MAP_ID, "/view", view(1, 2, 3));
    await net.flush();
    expect(await out).toMatchObject({ accepted: false, refusal: "not-writable" });
    expect(hub.get(MAP_ID)?.value("view")).toEqual(before);
    expect((agent.model(MAP_ID) as { view?: unknown }).view).toEqual(before);
    expect(agent.refusals.at(-1)).toMatchObject({ path: "/view", refusal: "not-writable" });
    // another subscriber may write it
    const human = connect("react-1").client;
    await net.flush();
    const ok = human.write(MAP_ID, "/view", view(1, 2, 3));
    await net.flush();
    expect(await ok).toMatchObject({ accepted: true });
  });

  it("a write to a hidden object is refused gone, as for a missing one", async () => {
    const { net, hub, connect } = setup(accessHub(accessPolicy));
    const other = connect("react-1").client;
    await net.flush();
    const hidden = other.write(NOTE_ID, "/text", "x");
    const missing = other.write("nope", "/text", "x");
    await net.flush();
    expect(await hidden).toEqual({ accepted: false, refusal: "gone", detail: "gone" });
    expect(await missing).toEqual(await hidden);
    expect(other.surfaceIds()).not.toContain(NOTE_ID);
    // the hub answers the same, before it looks at the field
    const hide: AccessPolicy = { canSee: (_c, o) => o.id !== FORM_ID };
    const h = accessHub(hide);
    const toHidden = h.write({ id: FORM_ID, field: "name", value: "x", by: "a" });
    expect(toHidden).toEqual(h.write({ id: "nope", field: "name", value: "x", by: "a" }));
    expect(toHidden).toEqual({ accepted: false, refusal: "gone" });
    expect(h.write({ id: FORM_ID, field: "nofield", value: "x", by: "a" })).toEqual(toHidden);
    expect(h.get(FORM_ID)?.value("name")).toBe("");
    expect(hub.get(NOTE_ID)).toBeDefined();
  });

  it("hub.write checks canWrite for its writer", () => {
    const hub = accessHub(accessPolicy);
    const before = hub.get(MAP_ID)?.value("view");
    expect(hub.write({ id: MAP_ID, field: "view", value: view(1, 2, 3), by: "agent-1" })).toEqual({
      accepted: false,
      refusal: "not-writable",
      detail: "view",
    });
    expect(hub.get(MAP_ID)?.value("view")).toEqual(before);
    expect(hub.write({ id: MAP_ID, field: "view", value: view(1, 2, 3), by: "app" })).toMatchObject(
      { accepted: true },
    );
  });

  it("a field the subscriber may not write is read-only in its surface only", async () => {
    const { net, connect, frames } = setup(accessHub(accessPolicy));
    const agent = connect("agent-1").client;
    const human = connect("react-1").client;
    await net.flush();
    // the agent: read-only components, no policy for the paths
    expect(readOnly(component(agent, MAP_ID, "map"))).toBe(true);
    expect(readOnly(component(agent, FORM_ID, "name"))).toBe(true);
    expect(readOnly(component(agent, FORM_ID, "lat"))).toBe(false);
    expect(agent.surface(MAP_ID)?.profile?.policies).toEqual({ "/picked": "versioned" });
    expect(agent.surface(FORM_ID)?.profile?.policies).toEqual({
      "/description": "draft",
      "/lat": "draft",
      "/lng": "draft",
    });
    // the human: writable
    expect(readOnly(component(human, MAP_ID, "map"))).toBe(false);
    expect(readOnly(component(human, FORM_ID, "name"))).toBe(false);
    expect(human.surface(MAP_ID)?.profile?.policies).toEqual({
      "/view": "continuous",
      "/picked": "versioned",
    });
    // valid A2UI 1.0 for web_core
    checkFrames(frames);
    expect(webCoreRefusals(frames.filter((f) => f.clientId === "agent-1"))).toEqual([]);
  });

  it("an object hidden by a change is deleted from that connection, and comes back", async () => {
    const policy: AccessPolicy = {
      canSee: (clientId, object) =>
        !(clientId.startsWith("guest") && object.value("name") === "secret"),
    };
    const { net, hub, connect, frames } = setup(accessHub(policy));
    const guest = connect("guest-1").client;
    const owner = connect("owner").client;
    await net.flush();
    expect(guest.surfaceIds()).toContain(FORM_ID);
    const hiding = owner.write(FORM_ID, "/name", "secret");
    await net.flush();
    expect(await hiding).toMatchObject({ accepted: true });
    expect(guest.surfaceIds()).not.toContain(FORM_ID);
    expect(received(frames, "guest-1")).not.toContain("secret");
    const refused = guest.write(FORM_ID, "/lat", 1);
    await net.flush();
    expect(await refused).toMatchObject({ refusal: "gone" });
    void owner.write(FORM_ID, "/name", "public");
    await net.flush();
    expect(guest.surfaceIds()).toContain(FORM_ID);
    expect(guest.model(FORM_ID)).toMatchObject({ name: "public", meta: { version: hub.seq } });
    checkFrames(frames);
  });

  it("without a policy everything is visible and writable", async () => {
    const { net, hub, connect } = setup(accessHub());
    expect(hub.access).toEqual({});
    const agent = connect("agent-1").client;
    await net.flush();
    expect(agent.surfaceIds().sort()).toEqual([FORM_ID, MAP_ID, NOTE_ID].sort());
    expect(readOnly(component(agent, MAP_ID, "map"))).toBe(false);
    expect(agent.surface(MAP_ID)?.profile?.policies).toEqual({
      "/view": "continuous",
      "/picked": "versioned",
    });
    const moved = agent.write(MAP_ID, "/view", view(1, 2, 3));
    const named = agent.write(FORM_ID, "/name", "x");
    await net.flush();
    expect(await moved).toMatchObject({ accepted: true });
    expect(await named).toMatchObject({ accepted: true });
  });
});

describe("serve's clientId option", () => {
  it("the server decides who a connection is: a claimed id does not reach the policy", async () => {
    const hub = accessHub(accessPolicy);
    const net = new Network();
    const asked: string[] = [];
    const link = net.link();
    serve(hub, link.server, {
      clientId: (claimed) => {
        asked.push(claimed);
        return "react-anonymous";
      },
    });
    const client = new ClientStub("ops-claimed");
    client.connect(link.client);
    await net.flush();
    expect(asked).toEqual(["ops-claimed"]);
    expect(client.surfaceIds()).not.toContain(NOTE_ID);
    expect(client.surfaceIds()).toContain(MAP_ID);
  });

  it("without the option the claimed id is the connection's", async () => {
    const hub = accessHub(accessPolicy);
    const net = new Network();
    const link = net.link();
    serve(hub, link.server);
    const client = new ClientStub("ops-claimed");
    client.connect(link.client);
    await net.flush();
    expect(client.surfaceIds()).toContain(NOTE_ID);
  });

  it("a mapper giving no id refuses the connection: never the claimed id", async () => {
    const hub = accessHub(accessPolicy);
    const net = new Network();
    const link = net.link();
    serve(hub, link.server, {
      clientId: () => undefined as unknown as string,
    });
    const client = new ClientStub("ops-claimed");
    client.connect(link.client);
    await net.flush();
    expect(client.surfaceIds()).toEqual([]);
  });
});
