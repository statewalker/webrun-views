import { describe, expect, it } from "vitest";
import { type ClientStub, resolveSurface, walkTree } from "../src/index.js";
import { press } from "./fixtures/agent.js";
import { FORM_ID, startedHub } from "./fixtures/app.js";
import { checkFrames, setup } from "./support.js";

/** Presses the button of an event, resolved from the client's surface alone. */
function pressEvent(client: ClientStub, surfaceId: string, event: string) {
  const surface = client.surface(surfaceId);
  const button = [...walkTree(surface && resolveSurface(surface))].find(
    (n) => n.component === "Button" && n.action?.name === event,
  );
  if (!button) throw new Error(`no button for ${event} on ${surfaceId}`);
  return press(client, surfaceId, button);
}

const statusOf = (client: ClientStub, surfaceId: string) =>
  (client.serverModel(surfaceId) as { meta?: { actions?: Record<string, { status: string }> } })
    .meta?.actions?.submit;

describe("submit", () => {
  it("submit is first-wins; invalid refusals reach the writer only", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const A = connect("a");
    const B = connect("b");
    await net.flush();
    const f = FORM_ID;

    // invalid: A presses submit on an empty form
    const invalid = pressEvent(A.client, f, "submit");
    await net.flush();
    expect(await invalid).toMatchObject({ accepted: false, refusal: "invalid" });
    expect(await A.client.lastRun(f, "submit")).toMatchObject({
      detail: expect.stringContaining("name is required"),
    });
    expect(statusOf(A.client, f)?.status).toBe("failed");
    expect(statusOf(B.client, f)).toBeUndefined();

    // B's typing after A's last look is a draft: it does not make A's submit stale
    void A.client.write(f, "/lat", 10);
    void A.client.write(f, "/lng", 20);
    await net.flush();
    void B.client.write(f, "/name", "Bob's");
    await net.flush();

    // first wins: both submit on the current version, A's arrives first
    const first = pressEvent(A.client, f, "submit");
    const second = pressEvent(B.client, f, "submit");
    net.toServer(A.link);
    net.toServer(B.link);
    await net.flush();
    expect(await first).toMatchObject({ accepted: true });
    expect(await second).toMatchObject({ accepted: false, refusal: "gone" });
    const results = hub.list().filter((o) => o.type === "Result");
    expect(results.length).toBe(1);
    expect(results[0]?.data).toMatchObject({ name: "Bob's", lat: 10, lng: 20, submittedBy: "a" });
    for (const c of [A.client, B.client]) {
      expect(c.surfaceIds()).not.toContain(f);
      expect(c.surfaceIds()).toContain(results[0]?.id);
    }
    checkFrames(frames);
  });

  it("a version moved on by the runner's own drafts does not make its submit stale", async () => {
    const { net, connect } = setup(startedHub());
    const A = connect("a");
    await net.flush();
    for (const [path, value] of [
      ["/name", "Bern"],
      ["/lat", "46.9"],
      ["/lng", 7.4],
    ] as const) {
      void A.client.write(FORM_ID, path, value);
    }
    // pressed before the drafts are answered: its base is the version before them
    const run = pressEvent(A.client, FORM_ID, "submit");
    await net.flush();
    expect(await run).toMatchObject({ accepted: true });
  });
  it("another member's typing after my last look does not make my submit stale", async () => {
    const { net, hub, connect } = setup(startedHub());
    const A = connect("a");
    const B = connect("b");
    await net.flush();
    for (const [path, value] of [
      ["/name", "Bern"],
      ["/lat", 46.9],
      ["/lng", 7.4],
    ] as const) {
      void A.client.write(FORM_ID, path, value);
    }
    await net.flush();
    void B.client.write(FORM_ID, "/description", "Capital");
    net.toServer(B.link); // A has not seen it yet
    const run = pressEvent(A.client, FORM_ID, "submit");
    net.toServer(A.link);
    await net.flush();
    expect(await run).toMatchObject({ accepted: true });
    const results = hub.list().filter((o) => o.type === "Result");
    expect(results[0]?.data).toMatchObject({
      name: "Bern",
      description: "Capital",
      submittedBy: "a",
    });
    expect(A.client.refusals).toEqual([]);
  });
});
