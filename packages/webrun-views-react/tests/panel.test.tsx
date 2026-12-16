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

  it("pads its content once: the card adds no vertical padding of its own", async () => {
    // shadcn's Card has `py-6`; the surface's CardContent already has `p-4`, so the card's own
    // padding stacked on it left an empty band above and below every surface.
    const container = await renderPlace(false);
    const card = container.querySelector('[data-slot="card"]') as HTMLElement;
    const classes = card.className.split(/\s+/);
    expect(classes).not.toContain("py-6");
    expect(classes).toContain("py-0");
    const content = card.querySelector('[data-slot="card-content"]') as HTMLElement;
    expect(content.className.split(/\s+/)).toContain("p-4");
  });

  it("draws flat inside PanelSurfaces, a panel already", async () => {
    const container = await renderPlace(true);
    expect(container.querySelector('[data-slot="card"]')).toBeNull();
    expect(container.textContent).toContain("Describe a place");
  });
});
