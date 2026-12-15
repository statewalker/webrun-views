// The renderer's own parts around the components (the empty list, a surface's frame, a refused
// write, an unsupported component, transfers, an opened file's preview) are drawn by the
// registry's chrome, which an app replaces in its own look as it registers its components
// (statewalker/statewalker-root#800: the FSM explorer and debugger draw them with shadcn/ui).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  type Chrome,
  createRegistry,
  type FileFunctions,
  PreviewBody,
  SurfaceMirror,
  ViewsSurfaces,
} from "../src/index.js";
import { Attachments, attachmentsHub } from "./fixtures/attachments.js";
import { Gauge, gaugeHub } from "./fixtures/gauge.js";
import { Place, placeHub } from "./fixtures/place.js";
import { setup } from "./support.js";

afterEach(cleanup);

/** An app's chrome: each part marked, so the test sees which one drew. */
const appChrome: Partial<Chrome> = {
  Empty: () => <p data-testid="app-empty">Nothing here</p>,
  Surface: ({ surfaceId, children }) => (
    <article data-testid="app-surface" data-surface={surfaceId}>
      {children}
    </article>
  ),
  Refusal: ({ refusal, dismiss }) => (
    <div data-testid="app-refusal" role="alert">
      {refusal.path} {refusal.refusal}
      <button type="button" onClick={dismiss}>
        Hide
      </button>
    </div>
  ),
  Unsupported: ({ node }) => <em data-testid="app-unsupported">{node.type}?</em>,
  Transfers: ({ transfers }) => (
    <ol data-testid="app-transfers" role="status">
      {transfers.map((t) => (
        <li key={t.id}>
          {t.name} {t.status} {t.error ?? ""}
        </li>
      ))}
    </ol>
  ),
  Preview: ({ name, size, downloadUrl, close, body }) => (
    <aside data-testid="app-preview" role="dialog" aria-label={`Preview of ${name}`}>
      {name} ({size} B){downloadUrl ? <a href={downloadUrl}>Save</a> : null}
      <button type="button" onClick={close}>
        Done
      </button>
      {body ? <PreviewBody {...body} name={name} className="app-frame" /> : null}
    </aside>
  ),
};

describe("the registry's chrome", () => {
  it("draws the plain parts by default", () => {
    const chrome = createRegistry().chrome;
    expect(Object.keys(chrome).sort()).toEqual(
      ["Empty", "Preview", "Refusal", "Surface", "Transfers", "Unsupported"].sort(),
    );
  });

  it("draws the empty list, a surface's frame and an unsupported component as registered", async () => {
    const { hub, connect, settle } = setup(gaugeHub());
    const { client } = connect("a");
    const registry = createRegistry().registerChrome(appChrome);
    const mirror = new SurfaceMirror(client, registry);
    hub.remove("gauge");
    render(<ViewsSurfaces mirror={mirror} />);
    await settle();
    expect(screen.getByTestId("app-empty").textContent).toBe("Nothing here");

    hub.publish(new Gauge("gauge"));
    await settle();
    expect(screen.queryByTestId("app-empty")).toBeNull();
    expect(screen.getByTestId("app-surface").dataset.surface).toBe("gauge");
    expect(screen.getAllByTestId("app-unsupported").map((e) => e.textContent)).toEqual([
      "Gauge?",
      "Mystery?",
    ]);
    expect(screen.queryByText(/Unsupported component/)).toBeNull();
  });

  it("keeps the chrome when the registry is extended with more components", () => {
    const registry = createRegistry().registerChrome(appChrome).extend({});
    expect(registry.chrome.Empty).toBe(appChrome.Empty);
  });

  it("lets one list replace the empty part, or show nothing", async () => {
    const { hub, connect, settle } = setup(gaugeHub());
    hub.remove("gauge");
    const { client } = connect("a");
    const registry = createRegistry().registerChrome(appChrome);
    const view = render(
      <ViewsSurfaces mirror={new SurfaceMirror(client, registry)} empty={<i>No questions</i>} />,
    );
    await settle();
    expect(screen.getByText("No questions")).toBeTruthy();
    expect(screen.queryByTestId("app-empty")).toBeNull();
    view.unmount();

    const none = render(<ViewsSurfaces client={client} registry={registry} empty={null} />);
    await settle();
    expect(none.container.textContent).toBe("");
  });

  it("draws a refused write as registered, until it is dismissed", async () => {
    const lock = { name: false };
    const env = setup(placeHub(lock));
    env.hub.publish(new Place("place"));
    const { client } = env.connect("a");
    const mirror = new SurfaceMirror(client, createRegistry().registerChrome(appChrome));
    render(<ViewsSurfaces mirror={mirror} />);
    await env.settle();
    lock.name = true; // after the surface is sent, so its field stays writable there
    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: "Lake" } });
    await env.settle();
    expect(screen.getByTestId("app-refusal").textContent).toContain("not-writable");
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByTestId("app-refusal")).toBeNull();
  });

  it("draws transfers and an opened file's preview as registered", async () => {
    const files: FileFunctions = {
      async openFile() {
        return { name: "report.txt", type: "text/plain", content: new Blob(["hello"]) };
      },
      async uploadFile() {
        throw new Error("offline");
      },
      async pickFiles() {
        return [new File(["A"], "a.txt", { type: "text/plain" })];
      },
    };
    const env = setup(attachmentsHub());
    env.hub.publish(new Attachments("att"));
    const { client } = env.connect("a");
    const mirror = new SurfaceMirror(client, createRegistry().registerChrome(appChrome), {
      files,
    });
    render(<ViewsSurfaces mirror={mirror} />);
    await env.settle();
    const click = async (name: string) => {
      fireEvent.click(screen.getByRole("button", { name }));
      for (let i = 0; i < 5; i++) {
        await act(() => new Promise((r) => setTimeout(r, 0)));
        await env.settle();
      }
    };

    await click("Open report");
    const preview = screen.getByTestId("app-preview");
    expect(preview.textContent).toContain("report.txt (5 B)");
    expect(screen.getByRole("link", { name: "Save" })).toBeTruthy();
    expect(preview.querySelector("iframe.app-frame")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByTestId("app-preview")).toBeNull();

    await click("Upload files");
    expect(screen.getByTestId("app-transfers").textContent).toMatch(/a\.txt failed .*offline/);
  });
});
