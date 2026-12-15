// Test fixture: a gallery, one picture per item of a list (a template), divided from its title.

import { bind, defineViewType, ui, ViewHub, ViewObject } from "@statewalker/webrun-views";

export class Gallery extends ViewObject {
  override type = "Gallery";
  constructor(id: string, pictures: Array<{ url: string; title: string }>) {
    super(id);
    this.data = { pictures };
  }
}

export const GalleryType = defineViewType<Gallery>({
  type: "Gallery",
  create: (id) => new Gallery(id, []),
  a2ui: {
    fields: {},
    data: (g) => ({ pictures: g.data.pictures }),
    components: () => [
      ui.card("root", "body"),
      ui.column("body", ["title", "rule", "list"]),
      ui.text("title", "Pictures"),
      ui.divider("rule"),
      ui.column("list", { componentId: "picture", path: "/pictures" }),
      ui.image("picture", bind("url"), { description: bind("title") }),
    ],
  },
});

export const galleryHub = () => new ViewHub({ Gallery: GalleryType });
