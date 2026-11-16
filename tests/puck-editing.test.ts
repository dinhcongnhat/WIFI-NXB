import { it, expect } from "vitest";
import { createDocument, createNode, clone } from "@/lib/template-document";
import { documentToPuck, createPuckNode } from "@/lib/puck/adapter";
import { applyPortalEditorChange } from "@/lib/puck/editing";
it("honors linked content without changing other-device layouts", () => {
  const doc = createDocument();
  doc.deviceSync = "content";
  for (const [device, v] of Object.entries(doc.variants)) {
    const n = createNode("title");
    Object.assign(n.element, { content: "Ban đầu" });
    n.layout.width = device === "mobile" ? 300 : 600;
    v.sections[0].nodes = [n];
  }
  const before = clone(doc),
    data = documentToPuck(doc, "mobile");
  (data.content[0].props as any).items[0].props.content = "Đã cập nhật";
  const next = applyPortalEditorChange(data, doc, "mobile");
  expect(
    (next.variants.tablet.sections[0].nodes[0].element as any).content,
  ).toBe("Đã cập nhật");
  expect(next.variants.tablet.sections[0].nodes[0].layout.width).toBe(600);
  expect(doc).toEqual(before);
});
it("honors independent device content when synchronization is disabled", () => {
  const doc = createDocument();
  doc.deviceSync = "off";
  for (const v of Object.values(doc.variants)) {
    const n = createNode("title");
    Object.assign(n.element, { content: "Ban đầu" });
    v.sections[0].nodes = [n];
  }
  const data = documentToPuck(doc, "mobile");
  (data.content[0].props as any).items[0].props.content = "Mới";
  const next = applyPortalEditorChange(data, doc, "mobile");
  expect(
    (next.variants.desktop.sections[0].nodes[0].element as any).content,
  ).toBe("Ban đầu");
});
it("links new studio content while retaining per-device grid geometry", () => {
  const doc = createDocument();
  doc.deviceSync = "content";
  for (const v of Object.values(doc.variants)) {
    const n = createPuckNode("Button", 390);
    v.sections[0].nodes = [n];
  }
  const data = documentToPuck(doc, "mobile");
  (data.content[0].props as any).items[0].props.text = "Ưu đãi mới";
  const next = applyPortalEditorChange(data, doc, "mobile");
  expect((next.variants.tablet.sections[0].nodes[0] as any).studio.text).toBe(
    "Ưu đãi mới",
  );
});
