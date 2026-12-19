// The renderer's contract with @a2ui/web_core (statewalker/statewalker-root#923): it runs on
// web_core 0.18 and stays on A2UI 1.0, and every function its catalog offers has a name 0.18's
// expression parser accepts (UAX #31 identifiers: no `/`, `.` or `-`).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { A2UI_VERSION } from "@statewalker/webrun-views";
import { describe, expect, it } from "vitest";
import { createRegistry, SurfaceMirror } from "../src/index.js";
import { gaugeHub } from "./fixtures/gauge.js";
import { setup } from "./support.js";

const require = createRequire(import.meta.url);

describe("web_core", () => {
  it("is 0.18", () => {
    let dir = dirname(require.resolve("@a2ui/web_core"));
    while (!dir.endsWith("web_core")) dir = dirname(dir);
    const { version } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    expect(version).toMatch(/^0\.18\./);
  });

  it("opens the surfaces on A2UI 1.0", async () => {
    const { connect, settle } = setup(gaugeHub());
    const { client } = connect("a");
    const mirror = new SurfaceMirror(client, createRegistry());
    await settle();
    const ids = mirror.surfaceIds();
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(mirror.surface(id)?.protocolVersion).toBe(A2UI_VERSION);
    expect(mirror.errors).toEqual([]);
    mirror.dispose();
  });

  it("offers only functions named as A2UI identifiers", async () => {
    const { connect, settle } = setup(gaugeHub());
    const { client } = connect("a");
    const mirror = new SurfaceMirror(client, createRegistry());
    await settle();
    const surface = mirror.surface(mirror.surfaceIds()[0] ?? "");
    const names = [...(surface?.catalog.functions.keys() ?? [])];
    expect(names).toEqual(expect.arrayContaining(["openFile", "uploadFile", "required"]));
    for (const name of names) expect(name).toMatch(/^[\p{XID_Start}_][\p{XID_Continue}]*$/u);
    mirror.dispose();
  });
});
