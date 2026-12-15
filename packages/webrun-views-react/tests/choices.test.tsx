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

const radio = (name: string) => screen.getByRole("radio", { name }) as HTMLInputElement;
const box = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;

describe("ChoicePicker", () => {
  it("renders mutually exclusive options and writes the picked one as a list of one", async () => {
    const { hub, settle, mirror } = await renderSurvey();
    expect(mirror.errors).toEqual([]);
    expect(screen.getByRole("radiogroup", { name: "Colour" })).toBeTruthy();
    expect(radio("Red").checked).toBe(false);
    fireEvent.click(radio("Green"));
    expect(radio("Green").checked).toBe(true);
    await settle();
    expect(hub.get("survey")?.value("colour")).toEqual(["green"]);
    fireEvent.click(radio("Red"));
    await settle();
    expect(hub.get("survey")?.value("colour")).toEqual(["red"]);
    expect(radio("Green").checked).toBe(false);
  });

  it("toggles each option of a multiple selection", async () => {
    const { hub, settle } = await renderSurvey();
    fireEvent.click(box("Alpha"));
    await settle();
    fireEvent.click(box("Beta"));
    await settle();
    expect(hub.get("survey")?.value("tags")).toEqual(["a", "b"]);
    fireEvent.click(box("Alpha"));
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
    fireEvent.click(box("I agree"));
    await settle();
    expect(hub.get("survey")?.value("agree")).toBe(true);
    expect(box("I agree").checked).toBe(true);
    fireEvent.click(box("I agree"));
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
    fireEvent.click(radio("Red"));
    fireEvent.click(box("I agree"));
    expect(client.hasPending()).toBe(false);
  });
});
