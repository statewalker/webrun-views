import { describe, expect, it } from "vitest";
import { answerFrom, completeForm, describeSurface } from "./fixtures/agent.js";
import { startedHub } from "./fixtures/app.js";
import { checkFrames, setup } from "./support.js";

const formId = (ids: string[]) => ids.find((id) => id.startsWith("form")) as string;

describe("agent", () => {
  it("completes the form from A2UI alone (labels, variants and checks)", async () => {
    const { net, hub, connect, frames } = setup(startedHub());
    const agent = connect("agent-1").client;
    const human = connect("human").client;
    await net.flush();
    const d = describeSurface(agent, formId(agent.surfaceIds()));
    expect(d?.title).toBe("Describe a place");
    expect(d?.inputs.map((i) => [i.label, i.kind, i.required, i.min, i.max, i.maxLength])).toEqual([
      ["Name", "text", true, undefined, undefined, 60],
      ["Description", "longText", false, undefined, undefined, undefined],
      ["Latitude", "number", true, -90, 90, undefined],
      ["Longitude", "number", true, -180, 180, undefined],
    ]);
    expect(d?.actions.map((a) => [a.event, a.label, a.primary])).toEqual([
      ["submit", "Submit", true],
      ["reset", "Reset view", false],
    ]);
    const done = completeForm(
      agent,
      answerFrom({
        name: "Eiffel Tower",
        description: "iron lattice",
        latitude: 48.8584,
        longitude: 2.2945,
      }),
    );
    await net.flush();
    await net.flush();
    const report = await done;
    expect(report?.wrote.every((w) => w.outcome.accepted)).toBe(true);
    expect(report?.pressed).toBe("submit");
    expect(report?.outcome).toMatchObject({ accepted: true });
    const result = hub.list().find((o) => o.type === "Result");
    expect(result?.data).toMatchObject({
      name: "Eiffel Tower",
      description: "iron lattice",
      lat: 48.8584,
      lng: 2.2945,
      submittedBy: "agent-1",
    });
    expect(human.surfaceIds()).toContain(result?.id);
    expect(agent.surfaceIds()).not.toContain(report?.surfaceId);
    checkFrames(frames);
  });

  it("refuses to submit what it cannot answer", async () => {
    const { net, connect, frames } = setup(startedHub());
    const agent = connect("agent-1").client;
    await net.flush();
    const run = completeForm(agent, answerFrom({ name: "X", latitude: 120 }));
    await net.flush();
    const report = await run;
    expect(report?.missing).toEqual([
      "Latitude must be a number from -90 to 90",
      "Longitude is required",
    ]);
    expect(report?.pressed).toBeUndefined();
    expect(frames.some((f) => f.dir === "out" && "action" in (f.frame as object))).toBe(false);
  });
});
