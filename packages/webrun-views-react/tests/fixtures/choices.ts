// Test fixture: a survey with a ChoicePicker (one colour among options, a list of one string as
// A2UI 1.0 holds it) and a CheckBox. `locked` makes both read-only for every subscriber.

import { defineViewType, ui, ViewHub, ViewObject } from "@statewalker/webrun-views";

export class Survey extends ViewObject {
  override type = "Survey";

  constructor(id: string) {
    super(id);
    this.addField("colour", { title: "Colour", type: "array" }, [], "draft");
    this.addField("tags", { title: "Tags", type: "array" }, [], "draft");
    this.addField("agree", { title: "Agree", type: "boolean" }, false, "draft");
  }
}

export const SurveyType = defineViewType<Survey>({
  type: "Survey",
  create: (id) => new Survey(id),
  a2ui: {
    fields: { "/colour": "colour", "/tags": "tags", "/agree": "agree" },
    components: () => [
      ui.card("root", "body"),
      ui.column("body", ["colour", "tags", "agree"]),
      ui.choicePicker("colour", "/colour", "Colour", [
        { value: "red", label: "Red" },
        { value: "green", label: "Green" },
      ]),
      ui.choicePicker(
        "tags",
        "/tags",
        "Tags",
        [
          { value: "a", label: "Alpha" },
          { value: "b", label: "Beta" },
        ],
        { multiple: true },
      ),
      ui.checkBox("agree", "/agree", "I agree"),
    ],
  },
});

export function surveyHub(locked = false): ViewHub {
  return new ViewHub({ Survey: SurveyType }, { access: { canWrite: () => !locked } });
}
