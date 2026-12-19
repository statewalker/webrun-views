import { serve } from "@statewalker/webrun-views";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createRegistry, SurfaceMirror, ViewsSurfaces } from "../src/index.js";
import { Place, placeHub } from "./fixtures/place.js";
import { setup } from "./support.js";

afterEach(cleanup);

const field = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;

/** A hub with one place, a client stub `a` connected, its surfaces rendered through a mirror the
 * test holds (to check what web_core refused). */
async function renderPlace(lock: { name?: boolean } = {}) {
  const env = setup(placeHub(lock));
  env.hub.publish(new Place("place"));
  const a = env.connect("a");
  const frames: unknown[] = [];
  a.client.onFrame((dir, frame) => {
    if (dir === "out") frames.push(frame);
  });
  const mirror = new SurfaceMirror(a.client, createRegistry());
  const view = render(<ViewsSurfaces mirror={mirror} />);
  await env.settle();
  return { ...env, client: a.client, link: a.link, mirror, frames, view };
}

describe("a published form", () => {
  it("marks a field with a required check, and only that one", async () => {
    await renderPlace();
    // web_core 0.16+ holds a v1.0 component's checks as `@checks` (statewalker-root#923)
    expect(screen.getByText("Name*")).toBeTruthy();
    expect(screen.getByText("Owner")).toBeTruthy();
    expect(screen.queryByText("Owner*")).toBeNull();
  });

  it("renders its fields, and a typed value reaches the hub through the client stub", async () => {
    const { hub, client, settle, mirror } = await renderPlace();
    expect(screen.getByText("Describe a place")).toBeTruthy();
    expect(field(/Name/).value).toBe("");

    fireEvent.change(field(/Name/), { target: { value: "Lake" } });
    // shown at once, pending until the hub answers
    expect(field(/Name/).value).toBe("Lake");
    expect(field(/Name/).dataset.pending).toBe("true");
    await settle();
    expect(hub.get("place")?.value("name")).toBe("Lake");
    expect(client.hasPending()).toBe(false);
    expect(field(/Name/).value).toBe("Lake");
    expect(field(/Name/).dataset.pending).toBeUndefined();
    expect(mirror.errors).toEqual([]);
  });

  it("shows another writer's write", async () => {
    const { hub, settle, mirror } = await renderPlace();
    hub.write({ id: "place", field: "name", value: "Forest", by: "b" });
    await settle();
    expect(field(/Name/).value).toBe("Forest");
    expect(mirror.errors).toEqual([]);
  });

  it("renders a field this subscriber may not write disabled, and it never writes", async () => {
    const { client, settle, mirror } = await renderPlace();
    expect(field(/Owner/).value).toBe("app");
    expect(field(/Owner/).disabled).toBe(true);
    expect(field(/Name/).disabled).toBe(false);
    fireEvent.change(field(/Owner/), { target: { value: "me" } });
    expect(client.hasPending()).toBe(false);
    await settle();
    expect(field(/Owner/).value).toBe("app");
    expect(mirror.errors).toEqual([]);
  });

  it("submit sends the version shown as base, and its outcome shows to its runner", async () => {
    const { hub, client, connect, settle, mirror, frames } = await renderPlace();
    const version = client.version("place");
    expect(version).toBeTypeOf("number");

    // an empty form: refused, the runner sees why
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    const sent = frames.filter((f) => "action" in (f as object)) as {
      action: { name: string; context: { base?: number } };
    }[];
    expect(sent).toHaveLength(1);
    expect(sent[0]?.action).toMatchObject({ name: "submit", context: { base: version } });
    await settle();
    expect(await client.lastRun("place", "submit")).toMatchObject({
      accepted: false,
      refusal: "invalid",
    });
    expect(screen.getByRole("status").textContent).toContain("name is required");
    // another subscriber of the same form does not see this runner's outcome
    const b = connect("b");
    const other = render(<ViewsSurfaces client={b.client} />);
    await settle();
    const inB = within(other.container);
    expect(inB.getByText("Describe a place")).toBeTruthy();
    expect(inB.queryByRole("status")).toBeNull();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    other.unmount();

    fireEvent.change(field(/Name/), { target: { value: "Lake" } });
    await settle();
    const now = client.version("place");
    expect(now).toBeGreaterThan(version as number);
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    const last = frames.filter((f) => "action" in (f as object)).at(-1) as {
      action: { context: { base?: number } };
    };
    expect(last.action.context.base).toBe(now);
    await settle();
    expect(await client.lastRun("place", "submit")).toMatchObject({ accepted: true });
    expect(hub.get("place")).toBeUndefined();
    expect(screen.getByText("Lake by a")).toBeTruthy();
    expect(screen.queryByLabelText(/Name/)).toBeNull();
    expect(mirror.errors).toEqual([]);
  });

  it("shows a refused write to its writer only, until a later write there is accepted", async () => {
    const lock = { name: false };
    const { hub, client, connect, settle, mirror, view } = await renderPlace(lock);
    const name = () => within(view.container).getByLabelText(/Name/) as HTMLInputElement;
    const b = connect("b");
    const other = render(<ViewsSurfaces client={b.client} />);
    await settle();

    lock.name = true;
    fireEvent.change(name(), { target: { value: "Lake" } });
    await settle();
    expect(client.refusals).toHaveLength(1);
    const mine = screen.getAllByRole("alert").filter((e) => !other.container.contains(e));
    expect(mine.map((e) => e.textContent).join()).toContain("not-writable");
    expect(within(other.container).queryAllByRole("alert")).toEqual([]);
    expect(name().value).toBe("");

    lock.name = false;
    fireEvent.change(name(), { target: { value: "Lake" } });
    await settle();
    expect(hub.get("place")?.value("name")).toBe("Lake");
    expect(screen.queryByText(/refused/)).toBeNull();
    expect(mirror.errors).toEqual([]);
  });

  it("shows a run whose outcome was lost with the connection as interrupted", async () => {
    const { net, hub, client, link, settle } = await renderPlace();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    link.toServer.items.length = 0; // lost on the way
    const again = net.link();
    serve(hub, again.server);
    client.connect(again.client);
    await settle();
    expect(await client.lastRun("place", "submit")).toMatchObject({ interrupted: true });
    expect(screen.getByRole("status").textContent).toContain("connection lost");
  });
});
