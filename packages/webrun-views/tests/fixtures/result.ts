// Test fixture (ported from the views-a2ui prototype): what was submitted, and "New". Display
// data bound through the basic catalog's `formatString`.

import { defineViewType, ui, ViewObject } from "../../src/index.js";

export class Result extends ViewObject {
  override type = "Result";

  constructor(id: string) {
    super(id);
    this.title = "Submitted";
    this.addAction("new", "New");
  }
}

/** A2UI's formatString, written `{/path}` here (A2UI's form puts a dollar sign before the brace,
 * which lint takes for a misplaced JavaScript template). */
const format = (template: string) => ({
  "@call": "formatString",
  args: { value: template.replace(/\{\//g, "${/") },
});

export const ResultType = defineViewType<Result>({
  type: "Result",
  create: (id) => new Result(id),
  a2ui: {
    fields: {},
    data: (r) => ({ ...r.data }),
    components: (r) => [
      ui.card("root", "body"),
      ui.column("body", ["title", "name", "where", "by", "actions"]),
      ui.text("title", `## ${r.title}`),
      ui.text("name", format("**{/name}**")),
      ui.text("where", format("at {/lat}, {/lng}")),
      ui.text("by", format("submitted by {/submittedBy}"), { variant: "caption" }),
      ui.row("actions", ["new"]),
      ...ui.button("new", r.actions.new?.label ?? "New", "new", { primary: true }),
    ],
  },
});
