// The renderer's own parts around the components: what shows while there is no surface, a
// surface's frame, a refused write, a component type nobody registered, this client's transfers
// and an opened file's preview. No A2UI component draws them, so an app draws them in its own
// look through the registry (`registerChrome`), as it registers its components. These are the
// plain ones, with `sw-*` classes for a stylesheet.

import type { ComponentNode } from "@a2ui/web_core";
import type { WriteRefusal } from "@statewalker/webrun-views";
import type { ComponentType, ReactNode } from "react";
import { formatSize } from "./files.js";
import type { Transfer } from "./mirror.js";
import { PreviewBody, type PreviewKind } from "./preview.js";

/** What a preview shows of an opened file, once read (see `PreviewBody`). */
export interface PreviewContent {
  kind: PreviewKind;
  /** The URL of the file's blob, typed by the app (an image, a PDF). */
  url: string | undefined;
  /** The file's text (text, Markdown, JSON). */
  text: string | undefined;
}

/** What the chrome's `Preview` gets. */
export interface PreviewProps {
  name: string;
  /** The file's size in bytes. */
  size: number;
  /** The download link (undefined until it is made). */
  downloadUrl: string | undefined;
  close(): void;
  /** The file's content once read (undefined before); draw it with `PreviewBody`. */
  body: PreviewContent | undefined;
}

export interface Chrome {
  /** Shown while a client stub shows no surface. */
  Empty: ComponentType;
  /** A surface's frame, around its components and its notices. */
  Surface: ComponentType<{ surfaceId: string; children: ReactNode }>;
  /** The last write of this client the server refused on a surface; `dismiss` hides it. */
  Refusal: ComponentType<{ refusal: WriteRefusal; dismiss(): void }>;
  /** A component whose type nobody registered: visible, never a crash. */
  Unsupported: ComponentType<{ node: ComponentNode }>;
  /** This client's transfers on a surface (never empty): running, and how the last ones ended. */
  Transfers: ComponentType<{ transfers: readonly Transfer[] }>;
  /** The file opened on a surface (a dialog). */
  Preview: ComponentType<PreviewProps>;
}

function PlainEmpty() {
  return <div className="sw-empty">No views yet</div>;
}

function PlainSurface({ surfaceId, children }: { surfaceId: string; children: ReactNode }) {
  return (
    <section className="sw-surface" data-surface={surfaceId}>
      {children}
    </section>
  );
}

function PlainRefusal({ refusal, dismiss }: { refusal: WriteRefusal; dismiss(): void }) {
  return (
    <div className="sw-refusal" role="alert">
      Write to {refusal.path} refused: {refusal.refusal}
      {refusal.detail ? ` (${refusal.detail})` : ""}
      <button type="button" onClick={dismiss}>
        Dismiss
      </button>
    </div>
  );
}

/** The plain part for a component nobody registered. */
export function Fallback({ node }: { node: ComponentNode }) {
  return (
    <div className="sw-unknown" role="note" data-component={node.componentId}>
      Unsupported component: {node.type}
    </div>
  );
}

function PlainTransfers({ transfers }: { transfers: readonly Transfer[] }) {
  return (
    <ul className="sw-transfers" role="status">
      {transfers.map((t) => (
        <li key={t.id} className={`sw-transfer sw-transfer-${t.status}`}>
          {t.kind === "open" ? "Opening" : "Uploading"} {t.name}
          {t.status === "running" ? "…" : t.status === "done" ? ": done" : `: ${t.error}`}
        </li>
      ))}
    </ul>
  );
}

function PlainPreview(props: PreviewProps) {
  const { name, size, downloadUrl, close, body } = props;
  return (
    <div className="sw-preview" role="dialog" aria-label={`Preview of ${name}`}>
      <header>
        <strong>{name}</strong> <span>{formatSize(size)}</span>
        {downloadUrl ? (
          <a href={downloadUrl} download={name}>
            Download
          </a>
        ) : null}
        <button type="button" onClick={close}>
          Close
        </button>
      </header>
      {body ? <PreviewBody {...body} name={name} /> : null}
    </div>
  );
}

/** The plain parts, a registry's chrome until an app registers its own. */
export const plainChrome: Readonly<Chrome> = Object.freeze({
  Empty: PlainEmpty,
  Surface: PlainSurface,
  Refusal: PlainRefusal,
  Unsupported: Fallback,
  Transfers: PlainTransfers,
  Preview: PlainPreview,
});
