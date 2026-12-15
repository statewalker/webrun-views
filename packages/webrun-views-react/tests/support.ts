// Test support: an in-memory network with manual delivery (as webrun-views' own tests use), and a
// hub served to client stubs over it.

import { ClientStub, type Port, serve, type ViewHub } from "@statewalker/webrun-views";
import { act } from "@testing-library/react";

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

interface Link {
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
}

/** A hub served over a fresh network; `connect` adds a client stub, `settle` delivers everything
 * inside React's `act`. */
export function setup(hub: ViewHub) {
  const net = new Network();
  const connect = (clientId: string) => {
    const link = net.link();
    serve(hub, link.server);
    const client = new ClientStub(clientId);
    client.connect(link.client);
    return { client, link };
  };
  const settle = () => act(() => net.flush());
  return { net, hub, connect, settle };
}
