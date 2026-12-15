// The public names, as reviewed against the glossaries before the first release
// (statewalker/statewalker-root#669). The type names are checked by the typecheck.
import { describe, expect, it } from "vitest";
import type { ComponentMap, ComponentRenderer, SurfacesOptions } from "../src/index.js";
import * as api from "../src/index.js";

type Renamed = [ComponentMap, ComponentRenderer, SurfacesOptions];

describe("the public names", () => {
  it("export the reviewed names, not the ones they replace", () => {
    const renamed: Renamed | undefined = undefined;
    expect(renamed).toBeUndefined();
    expect(api.BASIC_COMPONENT_TYPES.length).toBeGreaterThan(0);
    expect(Object.keys(api)).not.toContain("BASIC_COMPONENTS");
  });
});
