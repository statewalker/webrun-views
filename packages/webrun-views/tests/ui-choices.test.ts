import { describe, expect, it } from "vitest";
import { ui } from "../src/index.js";

describe("ui.choicePicker and ui.checkBox", () => {
  it("binds a ChoicePicker to a list field, labels defaulting to values", () => {
    expect(ui.choicePicker("colour", "/draft/colour", "Colour", [{ value: "red" }])).toEqual({
      id: "colour",
      component: "ChoicePicker",
      label: "Colour",
      variant: "mutuallyExclusive",
      options: [{ label: "red", value: "red" }],
      value: { "@path": "/draft/colour" },
    });
  });

  it("takes several values and a required check", () => {
    const picker = ui.choicePicker("tags", "/tags", "Tags", [{ value: "a", label: "A" }], {
      multiple: true,
      required: true,
    });
    expect(picker.variant).toBe("multipleSelection");
    expect(picker.checks).toEqual([
      {
        condition: { "@call": "required", args: { value: { "@path": "/tags" } } },
        message: "Tags is required",
      },
    ]);
  });

  it("binds a CheckBox to a boolean field", () => {
    expect(ui.checkBox("agree", "/agree", "I agree")).toEqual({
      id: "agree",
      component: "CheckBox",
      label: "I agree",
      value: { "@path": "/agree" },
    });
  });
});
