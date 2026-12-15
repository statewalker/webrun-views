import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PreviewBody, previewKind, renderMarkdown } from "../src/preview.js";

afterEach(cleanup);

const head = (text: string) => new TextEncoder().encode(text);

describe("previewKind: the app picks how to show a file from an allowlist", () => {
  it.each([
    ["a.png", "image/png", "", "image"],
    ["a.JPG", "image/jpeg", "", "image"],
    ["a.svg", "image/svg+xml", "", "image"],
    ["a.svg", "", "", "image"],
    ["notes.txt", "text/plain", "", "text"],
    ["data.json", "application/json", "", "json"],
    ["read.md", "text/markdown", "", "markdown"],
    ["doc.pdf", "application/pdf", "%PDF-1.7", "pdf"],
    ["doc.pdf", "application/pdf", "<html>", "download"],
    ["page.html", "text/html", "", "download"],
    ["a.png", "text/html", "", "download"],
    ["evil.svg", "text/html", "", "download"],
    ["noext", "text/plain", "", "download"],
  ])("%s (%s) is %s", (name, type, bytes, kind) => {
    expect(previewKind(name, type, head(bytes)).kind).toBe(kind === "download" ? "download" : kind);
  });

  it("gives the type the app chose, never the claimed one", () => {
    expect(previewKind("a.svg", "", head("")).type).toBe("image/svg+xml");
    expect(previewKind("x.html", "text/html", head("")).type).toBe("application/octet-stream");
  });
});

describe("renderMarkdown", () => {
  it("escapes everything before it formats", () => {
    const html = renderMarkdown(
      "# Title\n\n<script>alert(1)</script> **bold** `x<y`\n\n- one\n- two",
    );
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<code>x&lt;y</code>");
    expect(html).toContain("<li>one</li>");
    expect(html).not.toContain("<script>");
  });
});

describe("PreviewBody", () => {
  it("shows an image in an img, text in a sandboxed srcdoc frame with a CSP", async () => {
    const { container, rerender } = render(
      <PreviewBody kind="image" url="blob:x" text={undefined} name="a.png" />,
    );
    expect(container.querySelector("img")?.getAttribute("src")).toBe("blob:x");
    rerender(<PreviewBody kind="json" url="blob:x" text={'{"a":"<b>"}'} name="d.json" />);
    const frame = container.querySelector("iframe") as HTMLIFrameElement;
    expect(frame.getAttribute("sandbox")).toBe("");
    const doc = frame.getAttribute("srcdoc") ?? "";
    expect(doc).toContain("Content-Security-Policy");
    expect(doc).toContain("&lt;b&gt;");
    expect(doc).not.toContain("<b>");
  });

  it("shows a PDF in a frame of the app-typed blob, and nothing for a download", () => {
    const { container, rerender } = render(
      <PreviewBody kind="pdf" url="blob:p" text={undefined} name="d.pdf" />,
    );
    expect(container.querySelector("iframe")?.getAttribute("src")).toBe("blob:p");
    rerender(<PreviewBody kind="download" url="blob:p" text={undefined} name="x.html" />);
    expect(container.querySelector("iframe, img")).toBeNull();
    expect(container.textContent).toMatch(/No preview/);
  });
});
