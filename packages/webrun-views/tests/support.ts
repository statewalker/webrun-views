// Test support: an in-memory network with manual delivery (messages wait in queues until a test
// delivers them), and the checks every frame of a test goes through.

import {
  Catalog,
  type ComponentApi,
  type FunctionImplementation,
  MessageProcessor,
  STRICT_VALIDATION,
} from "@a2ui/web_core";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";
import {
  ActionMessageSchema,
  AgentToRendererMessageSchema,
  CallAgentFunctionMessageSchema,
} from "@a2ui/web_core/v1_0";
import { expect } from "vitest";
import { ClientStub, type Port, serve, VIEWS_CATALOG_ID, type ViewHub } from "../src/index.js";

type Listener = (event: { data: unknown }) => void;

class Queue {
  readonly items: string[] = [];
  readonly listeners = new Set<Listener>();
  deliverOne(): boolean {
    const m = this.items.shift();
    if (m === undefined) return false;
    for (const l of [...this.listeners]) l({ data: m });
    return true;
  }
}

export interface Link {
  client: Port;
  server: Port;
  toServer: Queue;
  toClient: Queue;
}

function port(out: Queue, inbox: Queue): Port {
  return {
    postMessage: (data) => out.items.push(data),
    addEventListener: (_type, l) => inbox.listeners.add(l),
    removeEventListener: (_type, l) => inbox.listeners.delete(l),
  };
}

export class Network {
  readonly links: Link[] = [];

  link(): Link {
    const toServer = new Queue();
    const toClient = new Queue();
    const l = {
      client: port(toServer, toClient),
      server: port(toClient, toServer),
      toServer,
      toClient,
    };
    this.links.push(l);
    return l;
  }

  /** Delivers everything, both ways, until nothing is left (awaiting async handlers). */
  async flush(): Promise<void> {
    for (let round = 0; round < 1000; round++) {
      let any = false;
      for (const l of this.links) {
        while (l.toServer.deliverOne()) any = true;
        while (l.toClient.deliverOne()) any = true;
      }
      await new Promise((r) => setTimeout(r, 0));
      if (!any && this.links.every((l) => !l.toServer.items.length && !l.toClient.items.length))
        return;
    }
    throw new Error("network does not settle");
  }

  /** Delivers what is queued from a link's client to the server, nothing else. */
  toServer(l: Link): void {
    while (l.toServer.deliverOne()) {}
  }

  /** Delivers what is queued from the server to a link's client, nothing else. */
  toClient(l: Link): void {
    while (l.toClient.deliverOne()) {}
  }
}

export interface Frame {
  dir: "in" | "out";
  frame: unknown;
  clientId: string;
}

/** A hub, served over a fresh network; `connect` adds a client stub that records its frames. */
export function setup(hub: ViewHub) {
  const net = new Network();
  const frames: Frame[] = [];
  const connect = (clientId: string) => {
    const link = net.link();
    serve(hub, link.server);
    const client = new ClientStub(clientId);
    client.onFrame((dir, frame) => frames.push({ dir, frame, clientId }));
    client.connect(link.client);
    return { client, link };
  };
  return { net, hub, connect, frames };
}

/** Every frame both ways, checked against web_core's own v1_0 schemas (`hello` aside). */
export function checkFrames(frames: Frame[]) {
  expect(frames.length).toBeGreaterThan(0);
  for (const { dir, frame } of frames) {
    const f = frame as Record<string, unknown>;
    if ("hello" in f) continue;
    const schema =
      dir === "in"
        ? AgentToRendererMessageSchema
        : "action" in f
          ? ActionMessageSchema
          : CallAgentFunctionMessageSchema;
    const parsed = schema.safeParse(f);
    expect(parsed.success, `${JSON.stringify(f)}\n${parsed.error?.message ?? ""}`).toBe(true);
  }
}

/** The catalog surfaces name: web_core's basic catalog (the components the `ui.*` helpers emit,
 * and the check and format functions) plus the custom `Map` of the map fixture. */
const COMMON = "https://a2ui.org/specification/v1_0/common_types.json#/$defs/";
const bindable = (schema: Record<string, unknown>) => ({
  anyOf: [schema, { $ref: `${COMMON}DataBinding` }],
});
const extra = Catalog.fromJson({
  catalogId: `${VIEWS_CATALOG_ID}#extra`,
  protocolVersion: "1.0",
  components: {
    Map: {
      type: "object",
      properties: {
        component: { const: "Map" },
        view: bindable({ type: "object" }),
        picked: bindable({ type: ["object", "null"] }),
        markers: bindable({ type: "array" }),
      },
      required: ["component", "view"],
    },
  },
});
const viewsCatalog: Catalog<ComponentApi> = (
  basicCatalog as unknown as Catalog<ComponentApi>
).derive<ComponentApi, FunctionImplementation>({
  catalogId: VIEWS_CATALOG_ID,
  components: [
    "Text",
    "Column",
    "Row",
    "Card",
    "Button",
    "TextField",
    extra.components.get("Map") as ComponentApi,
  ],
  functions: ["required", "numeric", "length", "formatString"],
});

/** Feeds server frames to web_core's own processor, strictly validated, and returns what it
 * refused (component ids that are not UAX #31 identifiers among them). */
export function webCoreRefusals(frames: Frame[]): unknown[] {
  const errors: unknown[] = [];
  const processor = new MessageProcessor([viewsCatalog], () => {}, {
    validationConfig: STRICT_VALIDATION,
    errorHandler: (e) => errors.push(e),
  });
  for (const { dir, frame } of frames) {
    if (dir !== "in") continue;
    errors.push(...processor.processMessagesWithErrors([frame as never]));
  }
  return errors;
}
