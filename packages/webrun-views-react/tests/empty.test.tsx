import { ViewHub } from "@statewalker/webrun-views";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createRegistry, SurfaceMirror, ViewsSurfaces } from "../src/index.js";
import { setup } from "./support.js";

afterEach(cleanup);

describe("a list with no surface", () => {
  it("shows the empty state, one given instead, or nothing", async () => {
    const env = setup(new ViewHub({}));
    const { client } = env.connect("a");
    const plain = render(<ViewsSurfaces client={client} />);
    await env.settle();
    expect(screen.getByText("No views yet")).toBeTruthy();
    plain.unmount();

    const own = render(
      <ViewsSurfaces
        mirror={new SurfaceMirror(client, createRegistry())}
        empty={<i>Nothing asked.</i>}
      />,
    );
    await env.settle();
    expect(screen.getByText("Nothing asked.")).toBeTruthy();
    expect(screen.queryByText("No views yet")).toBeNull();
    own.unmount();

    const none = render(<ViewsSurfaces client={client} empty={null} />);
    await env.settle();
    expect(none.container.textContent).toBe("");
  });
});
