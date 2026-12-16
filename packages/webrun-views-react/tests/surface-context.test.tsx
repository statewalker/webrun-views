// An app's own component reads its surface (the mirror, for run outcomes and transfers) through
// the exported SurfaceCtx, as the platform prototype's Button and settings dialog do.
import { cleanup, render } from "@testing-library/react";
import { useContext } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  type ComponentProps,
  createRegistry,
  type SurfaceContext,
  SurfaceCtx,
  SurfaceMirror,
  ViewsSurfaces,
} from "../src/index.js";
import { Place, placeHub } from "./fixtures/place.js";
import { setup } from "./support.js";

afterEach(cleanup);

describe("SurfaceCtx", () => {
  it("gives an app's component the mirror and surface it draws in", async () => {
    const seen: SurfaceContext[] = [];
    function Probe(p: ComponentProps) {
      const ctx = useContext(SurfaceCtx);
      if (ctx) seen.push(ctx);
      return <span data-probe={p.surfaceId} />;
    }
    const env = setup(placeHub());
    env.hub.publish(new Place("place"));
    const { client } = env.connect("a");
    const mirror = new SurfaceMirror(client, createRegistry({ Button: Probe }));
    const { container } = render(<ViewsSurfaces mirror={mirror} />);
    await env.settle();
    expect(container.querySelector("[data-probe]")).not.toBeNull();
    const ctx = seen.at(-1);
    expect(ctx?.mirror).toBe(mirror);
    expect(ctx?.client).toBe(client);
    expect(ctx?.surfaceId).toBe(
      container.querySelector("[data-probe]")?.getAttribute("data-probe"),
    );
  });
});
