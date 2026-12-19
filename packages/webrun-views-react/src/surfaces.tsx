// The React entry points: every surface a client stub shows, or one of them.

import { NodeResolver, type SurfaceModel } from "@a2ui/web_core";
import type { ClientStub } from "@statewalker/webrun-views";
import { CircleAlertIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { createRegistry } from "./components.js";
import type { FileFunctions } from "./files.js";
import { SurfaceMirror } from "./mirror.js";
import { RootNode, SurfaceCtx, useClientChanges, useOutcomes, useSignal } from "./node.js";
import { FilePreview, Transfers } from "./preview.js";
import type { ComponentMap, ComponentRegistry } from "./registry.js";
import { Alert, AlertDescription } from "./ui/alert.js";
import { Button } from "./ui/button.js";
import { Empty, EmptyDescription } from "./ui/empty.js";

export interface SurfacesOptions {
  /** The components to render with (default: the basic ones). */
  registry?: ComponentRegistry;
  /** Components added over the registry's, by type (a catalog object). */
  components?: ComponentMap;
  /** The host's file functions, for the profile's openFile and uploadFile (read once). */
  files?: FileFunctions;
}

/** A mirror of a client stub's surfaces in web_core, for as long as the calling component is
 * mounted (undefined before its first effect). The registry, components and files are read once:
 * register an app's components before rendering. */
export function useSurfaceMirror(
  client: ClientStub,
  options: SurfacesOptions = {},
): SurfaceMirror | undefined {
  const [registry] = useState(() =>
    (options.registry ?? createRegistry()).extend(options.components),
  );
  const [mirror, setMirror] = useState<SurfaceMirror>();
  // Read once, like the registry: a new object each render must not rebuild the mirror.
  const [files] = useState(() => options.files);
  useEffect(() => {
    const m = new SurfaceMirror(client, registry, { files });
    setMirror(m);
    return () => {
      m.dispose();
      setMirror(undefined);
    };
  }, [client, registry, files]);
  return mirror;
}

/** The surfaces a mirror shows, re-rendered when one is created or deleted (never on a write's
 * or a run's outcome, nor a transfer: those re-render only what shows them, statewalker/webrun-views#25). */
function useSurfaceIds(mirror: SurfaceMirror | undefined): string[] {
  const [, setN] = useState(0);
  useEffect(() => {
    const off = mirror?.onChange((_id, change) => {
      if (change === "created" || change === "deleted") setN((x) => x + 1);
    });
    // A change between the render and this subscription would be lost: read again once.
    setN((x) => x + 1);
    return off;
  }, [mirror]);
  return mirror?.surfaceIds() ?? [];
}

export type ViewsSurfacesProps = (
  | (SurfacesOptions & { client: ClientStub; mirror?: undefined })
  | { mirror: SurfaceMirror; client?: undefined }
) & {
  /** What the list shows with no surface (default: "No views yet"; null: nothing). */
  empty?: ReactNode;
};

/** Every surface a client stub shows, in arrival order: through a mirror of its own, or through
 * the mirror given (whose owner disposes it). */
export function ViewsSurfaces(props: ViewsSurfacesProps) {
  return props.mirror ? (
    <SurfaceList mirror={props.mirror} empty={props.empty} />
  ) : (
    <OwnMirror
      client={props.client}
      registry={props.registry}
      components={props.components}
      files={props.files}
      empty={props.empty}
    />
  );
}

function OwnMirror({
  client,
  empty,
  ...options
}: SurfacesOptions & { client: ClientStub; empty?: ReactNode }) {
  const mirror = useSurfaceMirror(client, options);
  return mirror ? <SurfaceList mirror={mirror} empty={empty} /> : null;
}

function SurfaceList({ mirror, empty }: { mirror: SurfaceMirror; empty?: ReactNode }) {
  const ids = useSurfaceIds(mirror);
  if (!ids.length) {
    if (empty !== undefined) return <>{empty}</>;
    return (
      <Empty>
        <EmptyDescription>No views yet</EmptyDescription>
      </Empty>
    );
  }
  return (
    <>
      {ids.map((id) => (
        <ViewsSurface key={id} mirror={mirror} surfaceId={id} />
      ))}
    </>
  );
}

/** One surface of a mirror (nothing while the client stub does not show it). */
export function ViewsSurface({ mirror, surfaceId }: { mirror: SurfaceMirror; surfaceId: string }) {
  useSurfaceIds(mirror);
  const surface = mirror.surface(surfaceId);
  // a re-created surface is a new model: its tree starts afresh
  return surface ? <SurfaceView key={modelKey(surface)} mirror={mirror} surface={surface} /> : null;
}

function SurfaceView({ mirror, surface }: { mirror: SurfaceMirror; surface: SurfaceModel }) {
  const [resolver] = useState(() => new NodeResolver(surface));
  useEffect(() => () => resolver.dispose(), [resolver]);
  const root = useSignal(resolver.rootNode);
  const { client, registry } = mirror;
  // one value per surface: a new object would re-render every component that reads it
  const ctx = useMemo(
    () => ({ mirror, client, surfaceId: surface.id, registry }),
    [mirror, client, surface.id, registry],
  );
  return (
    <SurfaceCtx.Provider value={ctx}>
      <section className="flex min-w-0 flex-col gap-3" data-surface={surface.id}>
        {root ? <RootNode node={root} /> : null}
        <Refusal mirror={mirror} surfaceId={surface.id} />
        <Transfers mirror={mirror} surfaceId={surface.id} />
        <FilePreview mirror={mirror} surfaceId={surface.id} />
      </section>
    </SurfaceCtx.Provider>
  );
}

/** The last of this client's writes the server refused on a surface (only the writer learns of
 * it), until a later write there is accepted or it is dismissed. */
function Refusal({ mirror, surfaceId }: { mirror: SurfaceMirror; surfaceId: string }) {
  useClientChanges(mirror.client, surfaceId);
  useOutcomes(mirror, surfaceId);
  const last = mirror.refusal(surfaceId);
  const [dismissed, setDismissed] = useState<unknown>();
  if (!last || dismissed === last) return null;
  return (
    <Alert variant="destructive">
      <CircleAlertIcon />
      <AlertDescription className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1">
          Write to {last.path} refused: {last.refusal}
          {last.detail ? ` (${last.detail})` : ""}
        </span>
        <Button type="button" size="xs" variant="outline" onClick={() => setDismissed(last)}>
          <XIcon data-icon="inline-start" />
          Dismiss
        </Button>
      </AlertDescription>
    </Alert>
  );
}

const keys = new WeakMap<SurfaceModel, number>();
let nextKey = 1;
function modelKey(surface: SurfaceModel): number {
  let k = keys.get(surface);
  if (k === undefined) {
    k = nextKey++;
    keys.set(surface, k);
  }
  return k;
}
