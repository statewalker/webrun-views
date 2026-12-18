/// <reference types="node" />
// The READMEs match the code (statewalker/statewalker-root#808): every name they list is exported,
// every public module has a section, and the examples are the ones compiled and run here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { publicModules, type ReadmeSpec, readmeProblems } from "../../../scripts/readme-check.js";

const spec: ReadmeSpec = {
  dir: join(import.meta.dirname, ".."),
  entries: {
    "@statewalker/webrun-views": "src/index.ts",
    "@statewalker/webrun-views/declarative": "src/declarative/index.ts",
  },
  examples: ["tests/readme-example.test.ts"],
};

describe("README.md", () => {
  it("lists what each public module exports, and shows the compiled example", () => {
    expect(readmeProblems(spec)).toEqual([]);
  });

  it("reads the exports the entry points have at runtime", async () => {
    const parsed = publicModules(spec).flatMap((m) => m.exports);
    const runtime = [
      ...Object.keys(await import("../src/index.js")),
      ...Object.keys(await import("../src/declarative/index.js")),
    ];
    expect(runtime.filter((name) => !parsed.includes(name))).toEqual([]);
  });
});

describe("the repository's README.md", () => {
  const readme = readFileSync(join(import.meta.dirname, "../../../README.md"), "utf8");
  const packages = ["webrun-views", "webrun-views-react"].map((dir) => {
    const manifest = JSON.parse(
      readFileSync(join(import.meta.dirname, "../..", dir, "package.json"), "utf8"),
    ) as { name: string; exports: Record<string, unknown> };
    return Object.keys(manifest.exports).map((key) => manifest.name + key.slice(1));
  });

  it("names every package and entry point", () => {
    const missing = packages.flat().filter((specifier) => !readme.includes(`\`${specifier}\``));
    expect(missing).toEqual([]);
  });
});
