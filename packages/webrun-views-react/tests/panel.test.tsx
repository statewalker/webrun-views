import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createRegistry, PanelSurfaces, SurfaceMirror, ViewsSurfaces } from "../src/index.js";
import { Place, placeHub } from "./fixtures/place.js";
import { setup } from "./support.js";

afterEach(cleanup);

async function renderPlace(panel: boolean) {
  const env = setup(placeHub());
  env.hub.publish(new Place("place"));
  const { client } = env.connect("a");
  const surfaces = <ViewsSurfaces mirror={new SurfaceMirror(client, createRegistry())} />;
  const { container } = render(panel ? <PanelSurfaces>{surfaces}</PanelSurfaces> : surfaces);
  await env.settle();
  return container;
}

describe("a surface's outer Card", () => {
  it("draws as a shadcn card", async () => {
    const container = await renderPlace(false);
    expect(container.querySelector('[data-slot="card"]')).not.toBeNull();
  });

  it("draws flat inside PanelSurfaces, a panel already", async () => {
    const container = await renderPlace(true);
    expect(container.querySelector('[data-slot="card"]')).toBeNull();
    expect(container.textContent).toContain("Describe a place");
  });
});
