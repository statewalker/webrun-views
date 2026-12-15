import { act, cleanup, render, screen } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { createRegistry, SurfaceMirror, ViewsSurfaces } from "../src/index.js";
import { Place, placeHub } from "./fixtures/place.js";
import { setup } from "./support.js";

afterEach(cleanup);

describe("ViewsSurfaces", () => {
  it("shows a surface created after its first render but before it subscribed", async () => {
    const env = setup(placeHub());
    const a = env.connect("a");
    await env.settle();
    const mirror = new SurfaceMirror(a.client, createRegistry());
    /** Publishes a place and delivers its frames at once: in a layout effect, which runs before
     * the list's (passive) subscription. */
    function PublishFirst() {
      useLayoutEffect(() => {
        env.hub.publish(new Place("place"));
        while (a.link.toClient.deliverOne());
      }, []);
      return null;
    }
    render(
      <>
        <ViewsSurfaces mirror={mirror} />
        <PublishFirst />
      </>,
    );
    expect(a.client.surfaceIds()).toEqual(["place"]);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(screen.getByText("Describe a place")).toBeTruthy();
  });
});
