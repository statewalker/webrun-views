// Rendering one resolved web_core node with the registered component of its type.

import {
  type A2uiMetadata,
  type ComponentNode,
  effect,
  getValue,
  isComponentNode,
  isWritable,
  peekValue,
  ResolvedBinding,
  type Signal,
  type WritableBinding,
} from "@a2ui/web_core";
import { type ClientStub, PROFILE_KEY } from "@statewalker/webrun-views";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import type { SurfaceMirror } from "./mirror.js";
import type { ComponentRegistry } from "./registry.js";
import { Alert, AlertDescription } from "./ui/alert.js";

export interface SurfaceContext {
  mirror: SurfaceMirror;
  client: ClientStub;
  surfaceId: string;
  registry: ComponentRegistry;
}

/** The surface a component draws in: its mirror (run outcomes, transfers, previews), client,
 * surface id and registry. An app's own component reads it with `useContext`. */
export const SurfaceCtx = createContext<SurfaceContext | null>(null);

/** A web_core signal's value, re-rendering when it changes. */
export function useSignal<T>(s: Signal<T>): T {
  const subscribe = useCallback(
    (onChange: () => void) => {
      let first = true;
      return effect(() => {
        getValue(s);
        if (!first) onChange();
        first = false;
      });
    },
    [s],
  );
  const get = () => peekValue(s);
  return useSyncExternalStore(subscribe, get, get);
}

/** Re-renders on every change the client stub reports for a surface (pending writes, refusals,
 * runs); returns a counter. */
export function useClientChanges(client: ClientStub, surfaceId: string): number {
  const [n, setN] = useState(0);
  useEffect(
    () =>
      client.onChange((id) => {
        if (id === surfaceId) setN((x) => x + 1);
      }),
    [client, surfaceId],
  );
  return n;
}

function unwrap(v: unknown): unknown {
  if (v instanceof ResolvedBinding) return v.value;
  if (Array.isArray(v)) {
    const out = v.map(unwrap);
    return out.every((x, i) => x === v[i]) ? v : out;
  }
  return v;
}

/** Re-renders when a write or a run through the surface's mirror settles (`mirror.runOutcome`,
 * `mirror.refusal`). A component that reads them needs it: the surface itself does not re-render
 * on an outcome (statewalker/webrun-views#25). */
export function useOutcomes(mirror: SurfaceMirror | undefined, surfaceId: string): void {
  const [, setN] = useState(0);
  useEffect(
    () =>
      mirror?.onChange((id, change) => {
        if (id === surfaceId && change === "outcome") setN((x) => x + 1);
      }),
    [mirror, surfaceId],
  );
}

/** Re-renders on the surface's file transfers through its mirror (`mirror.transfers`,
 * `mirror.preview`). A component that reads them needs it: the surface itself does not re-render
 * on a transfer (statewalker/webrun-views#25). */
export function useTransfers(mirror: SurfaceMirror | undefined, surfaceId: string): void {
  const [, setN] = useState(0);
  useEffect(
    () =>
      mirror?.onChange((id, change) => {
        if (id === surfaceId && change === "transfer") setN((x) => x + 1);
      }),
    [mirror, surfaceId],
  );
}

/** A child node of a container (`props.child`, an item of `props.children`). */
export function A2uiNode({ node }: { node: unknown }) {
  if (!isComponentNode(node)) return null;
  return <ResolvedNode node={node} />;
}

/** The children of a container (`props.children`). */
export const childNodes = (children: unknown): ReactNode =>
  Array.isArray(children)
    ? children.map((c, i) => (
        <A2uiNode key={(c as { instanceId?: string } | undefined)?.instanceId ?? i} node={c} />
      ))
    : null;

/** What renders a type nobody registered: visible, never a crash. */
export function Fallback({ node }: { node: ComponentNode }) {
  return (
    <Alert role="note" data-component={node.componentId}>
      <AlertDescription>Unsupported component: {node.type}</AlertDescription>
    </Alert>
  );
}

function ResolvedNode({ node }: { node: ComponentNode }) {
  const ctx = useContext(SurfaceCtx);
  const raw = useSignal(node.props);
  const meta = useSignal(node.metadata) as A2uiMetadata | undefined;
  if (!ctx) return null;
  if (node.state === "pending") return <span data-a2ui-pending={node.componentId} />;
  const Impl = node.state === "resolved" ? ctx.registry.get(node.type) : undefined;
  if (!Impl) return <Fallback node={node} />;
  const { client, mirror, surfaceId } = ctx;
  const hints = (meta?.extensions?.[PROFILE_KEY] as Record<string, unknown> | undefined) ?? {};
  const readOnly = hints.readOnly === true;
  const props: Record<string, unknown> = Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k, unwrap(v)]),
  );
  // web_core (0.18) evaluates a component's checks and drops the rules from its resolved props;
  // components still get them as `checks`, as the surface states them (to mark a required field)
  if (!("checks" in props)) {
    const own = mirror.surface(surfaceId)?.componentsModel.get(node.componentId)?.properties;
    const checks = own?.["@checks"] ?? own?.checks;
    if (checks !== undefined) props.checks = checks;
  }
  const binding = (prop: string): WritableBinding<unknown> | undefined => {
    const b = Object.hasOwn(raw, prop) ? raw[prop] : undefined;
    return b instanceof ResolvedBinding && isWritable(b) ? b : undefined;
  };
  return (
    <Impl
      props={props}
      node={node}
      client={client}
      surfaceId={surfaceId}
      hints={hints}
      readOnly={readOnly}
      pathOf={(prop) => binding(prop)?.path}
      write={(prop, value) => {
        const b = binding(prop);
        // web_core's own `b.set` would write only its local model: the stub sends the write.
        return b && !readOnly ? mirror.write(surfaceId, b.path, value) : undefined;
      }}
    />
  );
}

export function RootNode({ node }: { node: ComponentNode }) {
  return <ResolvedNode node={node} />;
}
