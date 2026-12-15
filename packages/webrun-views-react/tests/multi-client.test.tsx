import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createRegistry, SurfaceMirror, ViewsSurfaces } from "../src/index.js";
import { Place, placeHub } from "./fixtures/place.js";
import { setup } from "./support.js";

afterEach(cleanup);

/** One place on a hub, rendered by two client stubs, each in its own container. */
async function renderTwo() {
  const env = setup(placeHub());
  env.hub.publish(new Place("place"));
  const screens = ["a", "b"].map((id) => {
    const { client } = env.connect(id);
    const mirror = new SurfaceMirror(client, createRegistry());
    const { container } = render(<ViewsSurfaces mirror={mirror} />);
    return { client, mirror, view: within(container) };
  });
  await env.settle();
  return { ...env, screens };
}

const name = (view: ReturnType<typeof within>) => view.getByLabelText(/Name/) as HTMLInputElement;

describe("two clients on one view object", () => {
  it("each shows what the other writes, and the hub holds the last write", async () => {
    const { hub, settle, screens } = await renderTwo();
    const [a, b] = screens as [(typeof screens)[0], (typeof screens)[0]];

    fireEvent.change(name(a.view), { target: { value: "Lake" } });
    await settle();
    expect(hub.get("place")?.value("name")).toBe("Lake");
    expect(name(b.view).value).toBe("Lake");

    fireEvent.change(name(b.view), { target: { value: "Forest" } });
    await settle();
    expect(hub.get("place")?.value("name")).toBe("Forest");
    expect(name(a.view).value).toBe("Forest");

    for (const s of screens) {
      expect(s.client.hasPending()).toBe(false);
      expect(s.mirror.errors).toEqual([]);
    }
  });
});
