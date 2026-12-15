// The public names, as reviewed against the glossaries before the first release
// (statewalker/statewalker-root#669). The type names are checked by the typecheck.
import { describe, expect, it } from "vitest";
import type {
  ContinuousBindingOptions,
  DataBinding,
  JsonObject,
  ViewHubEvent,
} from "../src/index.js";
import * as api from "../src/index.js";

type Renamed = [DataBinding, JsonObject, ViewHubEvent, ContinuousBindingOptions<number>];

describe("the public names", () => {
  it("export the reviewed names", () => {
    const renamed: Renamed | undefined = undefined;
    expect(renamed).toBeUndefined();
    expect(typeof api.bind).toBe("function");
  });
});
