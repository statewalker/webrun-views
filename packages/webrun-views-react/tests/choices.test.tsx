import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createRegistry, SurfaceMirror, ViewsSurfaces } from "../src/index.js";
import { Survey, surveyHub } from "./fixtures/choices.js";
import { setup } from "./support.js";

afterEach(cleanup);

async function renderSurvey(locked = false) {
  const env = setup(surveyHub(locked));
  env.hub.publish(new Survey("survey"));
  const a = env.connect("a");
  const mirror = new SurfaceMirror(a.client, createRegistry());
  render(<ViewsSurfaces mirror={mirror} />);
  await env.settle();
  return { ...env, client: a.client, mirror };
}

/** A radio or a checkbox by its accessible name, with its checked state as assistive technology
 * reads it (`aria-checked`, or a native input's `checked`). */
const control = (role: "radio" | "checkbox", name: string) => {
  const el = screen.getByRole(role, { name }) as HTMLButtonElement & { checked?: boolean };
  return {
    el,
    get checked() {
      const aria = el.getAttribute("aria-checked");
      return aria === null ? el.checked === true : aria === "true";
    },
    get disabled() {
      return el.disabled;
    },
  };
};
const radio = (name: string) => control("radio", name);
const box = (name: string) => control("checkbox", name);
const radioEl = (name: string) => radio(name).el;
const boxEl = (name: string) => box(name).el;

describe("ChoicePicker", () => {
  it("renders mutually exclusive options and writes the picked one as a list of one", async () => {
    const { hub, settle, mirror } = await renderSurvey();
    expect(mirror.errors).toEqual([]);
    expect(screen.getByRole("radiogroup", { name: "Colour" })).toBeTruthy();
    expect(radio("Red").checked).toBe(false);
    fireEvent.click(radioEl("Green"));
    expect(radio("Green").checked).toBe(true);
    await settle();
    expect(hub.get("survey")?.value("colour")).toEqual(["green"]);
    fireEvent.click(radioEl("Red"));
    await settle();
    expect(hub.get("survey")?.value("colour")).toEqual(["red"]);
    expect(radio("Green").checked).toBe(false);
  });

  it("toggles each option of a multiple selection", async () => {
    const { hub, settle } = await renderSurvey();
    fireEvent.click(boxEl("Alpha"));
    await settle();
    fireEvent.click(boxEl("Beta"));
    await settle();
    expect(hub.get("survey")?.value("tags")).toEqual(["a", "b"]);
    fireEvent.click(boxEl("Alpha"));
    await settle();
    expect(hub.get("survey")?.value("tags")).toEqual(["b"]);
  });

  it("shows another writer's choice", async () => {
    const { hub, settle } = await renderSurvey();
    hub.write({ id: "survey", field: "colour", value: ["red"], by: "b" });
    await settle();
    expect(radio("Red").checked).toBe(true);
  });
});

describe("CheckBox", () => {
  it("writes true and false", async () => {
    const { hub, settle, mirror } = await renderSurvey();
    expect(mirror.errors).toEqual([]);
    expect(box("I agree").checked).toBe(false);
    fireEvent.click(boxEl("I agree"));
    await settle();
    expect(hub.get("survey")?.value("agree")).toBe(true);
    expect(box("I agree").checked).toBe(true);
    fireEvent.click(boxEl("I agree"));
    await settle();
    expect(hub.get("survey")?.value("agree")).toBe(false);
  });
});

describe("read-only choices", () => {
  it("renders both disabled, and they never write", async () => {
    const { client } = await renderSurvey(true);
    expect(radio("Red").disabled).toBe(true);
    expect(box("Alpha").disabled).toBe(true);
    expect(box("I agree").disabled).toBe(true);
    fireEvent.click(radioEl("Red"));
    fireEvent.click(boxEl("I agree"));
    expect(client.hasPending()).toBe(false);
  });
});
