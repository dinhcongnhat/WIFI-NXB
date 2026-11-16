import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  validateStudioPresentation,
  safePortalHref,
} from "@/lib/puck/studio-types";
import { StudioNodeView } from "@/components/renderer/StudioNodeView";
import { normalizeDraft } from "@/lib/template-publishing";
import { createDocument, createNode } from "@/lib/template-document";

describe("Puck public presentation boundary", () => {
  it("rejects script links and malformed animation/timer data before publishing", () => {
    expect(safePortalHref("javascript:alert(1)")).toBeUndefined();
    expect(safePortalHref("//evil.example")).toBeUndefined();
    expect(safePortalHref("/news")).toBe("/news");
    expect(safePortalHref("tel:19001234")).toBe("tel:19001234");
    expect(
      validateStudioPresentation({
        kind: "Button",
        href: "javascript:alert(1)",
      }).length,
    ).toBeGreaterThan(0);
    expect(
      validateStudioPresentation({
        kind: "CountdownTimer",
        seconds: -1,
        animation: "spin",
      }).length,
    ).toBeGreaterThan(0);
  });
  it("rejects dangerous studio metadata at the draft API boundary", () => {
    const doc = createDocument();
    Object.assign(doc.variants.mobile.sections[0].nodes[0], {
      studio: { kind: "Button", href: "javascript:alert(1)" },
    });
    expect(() => normalizeDraft(doc)).toThrow();
  });
  it("renders a link without invoking WiFi authentication", () => {
    const node = Object.assign(createNode("description"), {
      studio: {
        kind: "Button",
        text: "Tìm hiểu thêm",
        href: "https://example.org/news",
      },
    });
    const html = renderToStaticMarkup(
      React.createElement(StudioNodeView, { node, mode: "live" }),
    );
    expect(html).toContain("https://example.org/news");
    expect(html).toContain("Tìm hiểu thêm");
    expect(html).not.toContain("/api/connect");
  });
  it("renders grid children and an accessible bounded progress indicator", () => {
    const node = Object.assign(createNode("container"), {
      studio: { kind: "Grid", columns: 2, gap: 16 },
    });
    const html = renderToStaticMarkup(
      React.createElement(
        StudioNodeView,
        { node, mode: "edit" },
        React.createElement("p", null, "Nội dung"),
      ),
    );
    expect(html).toContain("display:grid");
    expect(html).toContain("Nội dung");
    const progress = Object.assign(createNode("description"), {
      studio: {
        kind: "ProgressBar",
        value: 35,
        max: 100,
        text: "Chương trình",
      },
    });
    const markup = renderToStaticMarkup(
      React.createElement(StudioNodeView, { node: progress, mode: "live" }),
    );
    expect(markup).toContain('role="progressbar"');
    expect(markup).toContain('aria-valuenow="35"');
  });
});
