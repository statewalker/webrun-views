import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createRegistry, SurfaceMirror, ViewsSurfaces } from "../src/index.js";
import { Gallery, galleryHub } from "./fixtures/gallery.js";
import { setup } from "./support.js";

afterEach(cleanup);

describe("Divider, Image and a list template", () => {
  it("draws a separator, and one image per item", async () => {
    const env = setup(galleryHub());
    env.hub.publish(
      new Gallery("g", [
        { url: "data:image/png;base64,AA==", title: "One" },
        { url: "data:image/png;base64,AQ==", title: "Two" },
      ]),
    );
    const { client } = env.connect("a");
    const mirror = new SurfaceMirror(client, createRegistry());
    const { container } = render(<ViewsSurfaces mirror={mirror} />);
    await env.settle();
    expect(mirror.errors).toEqual([]);
    expect(container.querySelector('[data-slot="separator"]')).not.toBeNull();
    const images = screen.getAllByRole("img") as HTMLImageElement[];
    expect(images.map((i) => i.alt)).toEqual(["One", "Two"]);
    expect(images[0]?.getAttribute("src")).toBe("data:image/png;base64,AA==");
  });
});
