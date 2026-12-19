// statewalker/webrun-views#25: typing into a bound input keeps the same DOM node and its focus
// while the hub integrates the write and echoes it back, and an update of one field re-renders
// only what is bound to it, never the form or the surface.

import { defineViewType, serve, ui, ViewHub, ViewObject } from "@statewalker/webrun-views";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useContext } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  type ComponentProps,
  type ComponentRenderer,
  createRegistry,
  SurfaceCtx,
  SurfaceMirror,
  useTransfers,
  ViewsSurfaces,
} from "../src/index.js";
import { setup } from "./support.js";

afterEach(cleanup);

/** A form of two text fields at `${prefix}/name` and `${prefix}/note`: flat (`prefix` ""), or
 * both under one top-level key (`/draft`), as a debugger's form holds its values. */
class Draft extends ViewObject {
  override type = "Draft";
  constructor(id: string) {
    super(id);
    this.addField("name", { title: "Name", type: "string" }, "", "draft");
    this.addField("note", { title: "Note", type: "string" }, "", "draft");
  }
}

function draftHub(prefix: string): ViewHub {
  const DraftType = defineViewType<Draft>({
    type: "Draft",
    create: (id) => new Draft(id),
    a2ui: {
      fields: { [`${prefix}/name`]: "name", [`${prefix}/note`]: "note" },
      components: () => [
        ui.card("root", "body"),
        ui.column("body", ["name", "note"]),
        ui.textField("name", `${prefix}/name`, "Name", { type: "string" }),
        ui.textField("note", `${prefix}/note`, "Note", { type: "string" }),
      ],
    },
  });
  const hub = new ViewHub({ Draft: DraftType }, {});
  hub.publish(new Draft("s"));
  return hub;
}

async function renderHub(prefix: string) {
  const env = setup(draftHub(prefix));
  const a = env.connect("a");
  const b = env.connect("b");
  const mirror = new SurfaceMirror(a.client, createRegistry());
  const view = render(<ViewsSurfaces mirror={mirror} />);
  await env.settle();
  return { ...env, a: a.client, b: b.client, mirror, view };
}

const field = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;

/** Types `text` into the focused input key by key, settling the network after each. */
async function typeInto(input: HTMLInputElement, text: string, settle: () => Promise<void>) {
  for (let i = 1; i <= text.length; i++) {
    fireEvent.change(input, { target: { value: text.slice(0, i) } });
    await settle();
  }
}

for (const [title, prefix] of [
  ["flat fields (/name)", ""],
  ["fields under one top-level key (/draft/name)", "/draft"],
] as const) {
  describe(`a bound input, ${title}`, () => {
    it("keeps its DOM node and focus while the hub integrates the typed text", async () => {
      const { hub, settle, view } = await renderHub(prefix);
      const input = field(/Name/);
      const card = view.container.firstElementChild;
      input.focus();
      expect(document.activeElement).toBe(input);
      await typeInto(input, "Lake", settle);
      expect(hub.get("s")?.value("name")).toBe("Lake");
      expect(field(/Name/)).toBe(input);
      expect(document.activeElement).toBe(input);
      expect(view.container.firstElementChild).toBe(card);
      expect(input.value).toBe("Lake");
    });

    it("keeps the focused input when another subscriber or the app writes another field", async () => {
      const { hub, settle, b } = await renderHub(prefix);
      const input = field(/Name/);
      const note = field(/Note/);
      input.focus();
      fireEvent.change(input, { target: { value: "La" } });
      await settle();
      void b.write("s", `${prefix}/note`, "from b");
      await settle();
      expect(note.value).toBe("from b");
      hub.write({ id: "s", field: "note", value: "from app", by: "app" });
      await settle();
      expect(note.value).toBe("from app");
      expect(field(/Name/)).toBe(input);
      expect(field(/Note/)).toBe(note);
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe("La");
    });
  });
}

/** A registry whose components count their renders, per component id. */
function countingRegistry() {
  const base = createRegistry();
  const renders = new Map<string, number>();
  const wrapped = new Map<string, ComponentRenderer>();
  const get = base.get.bind(base);
  base.get = (type: string) => {
    const Impl = get(type);
    if (!Impl) return undefined;
    let W = wrapped.get(type);
    if (!W) {
      W = (p: ComponentProps) => {
        renders.set(p.node.componentId, (renders.get(p.node.componentId) ?? 0) + 1);
        return <Impl {...p} />;
      };
      wrapped.set(type, W);
    }
    return W;
  };
  return { registry: base, renders };
}

describe("an update of one field", () => {
  for (const prefix of ["", "/draft"]) {
    it(`re-renders only the components bound to it (prefix "${prefix}")`, async () => {
      const env = setup(draftHub(prefix));
      const a = env.connect("a");
      const b = env.connect("b");
      const { registry, renders } = countingRegistry();
      const mirror = new SurfaceMirror(a.client, registry);
      render(<ViewsSurfaces mirror={mirror} />);
      await env.settle();
      renders.clear();
      void b.client.write("s", `${prefix}/note`, "from b");
      await env.settle();
      expect(field(/Note/).value).toBe("from b");
      const afterOther = Object.fromEntries(renders);
      renders.clear();
      fireEvent.change(field(/Name/), { target: { value: "L" } });
      await env.settle();
      const afterOwn = Object.fromEntries(renders);
      expect({ afterOther, afterOwn }).toEqual({
        afterOther: { note: afterOther.note },
        afterOwn: { name: afterOwn.name },
      });
    });
  }
});

describe("a resumed surface", () => {
  it("keeps the focused input when the connection resumes (components and the whole model re-sent)", async () => {
    const { hub, net, a, settle } = await renderHub("/draft");
    const input = field(/Name/);
    input.focus();
    fireEvent.change(input, { target: { value: "La" } });
    await settle();
    // the same client reconnects: its hello names the surface, the server resumes it
    const link = net.link();
    serve(hub, link.server);
    a.connect(link.client);
    await settle();
    expect(field(/Name/)).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("La");
  });
});

describe("an app's component reading the mirror through SurfaceCtx", () => {
  it("re-renders on a transfer with useTransfers, though the surface no longer does", async () => {
    function TransferCount() {
      const ctx = useContext(SurfaceCtx);
      if (!ctx) return null;
      useTransfers(ctx.mirror, ctx.surfaceId);
      const list = ctx.mirror.transfers(ctx.surfaceId);
      return <output aria-label="transfers">{list.map((t) => t.status).join(",")}</output>;
    }
    const DraftType = defineViewType<Draft>({
      type: "Draft",
      create: (id) => new Draft(id),
      a2ui: { fields: {}, components: () => [{ id: "root", component: "TransferCount" }] },
    });
    const hub = new ViewHub({ Draft: DraftType }, {});
    hub.publish(new Draft("s"));
    const env = setup(hub);
    const a = env.connect("a");
    let done: () => void = () => {};
    const mirror = new SurfaceMirror(
      a.client,
      createRegistry({ TransferCount: { render: TransferCount, schema: {} } }),
      {
        files: {
          openFile: () =>
            new Promise((resolve) => {
              done = () =>
                resolve({ name: "a.txt", type: "text/plain", content: new Blob(["hi"]) });
            }),
          uploadFile: async () => ({}),
        },
      },
    );
    render(<ViewsSurfaces mirror={mirror} />);
    await env.settle();
    const out = () => screen.getByLabelText("transfers").textContent;
    expect(out()).toBe("");
    await act(async () => void mirror.openFile("s", "file:///a.txt"));
    expect(out()).toBe("running");
    await act(async () => {
      done();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(out()).toBe("done");
  });
});
