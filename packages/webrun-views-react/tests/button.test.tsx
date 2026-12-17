import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createRegistry, runProblem, SurfaceMirror, ViewsSurfaces } from "../src/index.js";
import { choresHub } from "./fixtures/chores.js";
import { setup } from "./support.js";

afterEach(cleanup);

async function renderChores() {
  const env = setup(choresHub());
  const a = env.connect("a");
  const mirror = new SurfaceMirror(a.client, createRegistry());
  render(<ViewsSurfaces mirror={mirror} />);
  await env.settle();
  return env;
}

describe("Button", () => {
  it("shows its runner why a run failed in the handler's words, not the refusal's code", async () => {
    const { settle } = await renderChores();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await settle();
    expect(screen.getByRole("status").textContent).toBe("the disk is full");
  });

  it("draws a borderless button as a compact row: left-aligned, regular weight", async () => {
    await renderChores();
    const button = screen.getByRole("button", { name: "Remove" });
    expect(button.getAttribute("data-variant")).toBe("ghost");
    expect(button.className).toMatch(/\bjustify-start\b/);
    expect(button.className).toMatch(/\bfont-normal\b/);
  });
});

describe("runProblem", () => {
  it("gives a handler's failure in its words, and keeps every other refusal as it is", () => {
    expect(runProblem("unhandled: the handler failed: the disk is full")).toBe("the disk is full");
    for (const other of [
      "stale: changed by b since 3",
      "interrupted: reconnected",
      "unhandled: remove",
      "gone: no action x",
    ])
      expect(runProblem(other)).toBe(other);
  });

  it("keeps the whole report when the handler gave no message", () => {
    expect(runProblem("unhandled: the handler failed: ")).toBe("unhandled: the handler failed: ");
  });
});
