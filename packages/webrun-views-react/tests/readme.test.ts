/// <reference types="node" />
// The README matches the code (statewalker/statewalker-root#808): every name it lists is exported,
// every public module has a section, and the example is the one compiled and run here.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { publicModules, type ReadmeSpec, readmeProblems } from "../../../scripts/readme-check.js";

const spec: ReadmeSpec = {
  dir: join(import.meta.dirname, ".."),
  entries: { "@statewalker/webrun-views-react": "src/index.ts" },
  examples: ["tests/readme-example.test.tsx"],
};

describe("README.md", () => {
  it("lists what each public module exports, and shows the compiled example", () => {
    expect(readmeProblems(spec)).toEqual([]);
  });

  it("reads the exports the entry point has at runtime", async () => {
    const parsed = publicModules(spec).flatMap((m) => m.exports);
    const runtime = Object.keys(await import("../src/index.js"));
    expect(runtime.filter((name) => !parsed.includes(name))).toEqual([]);
  });
});
