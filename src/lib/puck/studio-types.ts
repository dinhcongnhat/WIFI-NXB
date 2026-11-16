import type { DesignNode } from "@/lib/template-document";

/** JSON presentation only. Never contains authentication state or executable code. */
export interface StudioPresentation {
  kind: string;
  text?: string;
  href?: string;
  seconds?: number;
  value?: number;
  max?: number;
  color?: string;
  background?: string;
  columns?: number;
  gap?: number;
  padding?: number;
  borderRadius?: number;
  fontSize?: number;
  fontWeight?: number;
  fontFamily?: string;
  align?: "left" | "center" | "right";
  animation?: "none" | "fade" | "rise";
  src?: string;
  paddingX?: number; paddingY?: number; opacity?: number;
  borderStyle?: string; borderColor?: string; borderWidth?: number; shadow?: string;
  lineHeight?: string; letterSpacing?: string;
}
export type StudioDesignNode = DesignNode & { studio?: StudioPresentation };
export const STUDIO_KINDS = [
  "Logo",
  "Heading",
  "Text",
  "Image",
  "Video",
  "Container",
  "Grid",
  "Spacer",
  "Button",
  "BackgroundImage",
  "BackgroundVideo",
  "Gradient",
  "AdvertisementVideo",
  "CountdownTimer",
  "ProgressBar",
  "WiFiConnectButton",
  "TermsConditions",
] as const;
export function safePortalHref(value: unknown): string | undefined {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    /[\u0000-\u0020\\]/.test(value)
  )
    return;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    const url = new URL(value);
    if (
      ["https:", "http:", "mailto:", "tel:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    )
      return value;
  } catch {}
}
export function validateStudioPresentation(value: unknown): string[] {
  if (value === undefined) return [];
  if (!value || typeof value !== "object" || Array.isArray(value))
    return ["Thuộc tính trình bày không hợp lệ."];
  const s = value as Record<string, unknown>,
    errors: string[] = [];
  if (!STUDIO_KINDS.includes(s.kind as (typeof STUDIO_KINDS)[number]))
    errors.push("Loại thành phần trình bày không hợp lệ.");
  for (const key of [
    "text",
    "href",
    "color",
    "background",
    "fontFamily",
    "src","borderStyle","borderColor","shadow","lineHeight","letterSpacing",
  ])
    if (
      s[key] !== undefined &&
      (typeof s[key] !== "string" ||
        (s[key] as string).length > (key === "text" ? 10000 : 2000))
    )
      errors.push(`${key}: giá trị không hợp lệ.`);
  if (s.href !== undefined && s.href !== "" && !safePortalHref(s.href))
    errors.push("Liên kết không hợp lệ.");
  if (
    s.src !== undefined &&
    s.src !== "" &&
    (!safePortalHref(s.src) || /^(mailto|tel):/.test(String(s.src)))
  )
    errors.push("Nguồn media không hợp lệ.");
  for (const [key, min, max] of [
    ["seconds", 0, 300], ["paddingX",0,200],["paddingY",0,200],["opacity",0,1],["borderWidth",0,20],
    ["value", 0, 10000],
    ["max", 1, 10000],
    ["columns", 1, 12],
    ["gap", 0, 200],
    ["padding", 0, 200],
    ["borderRadius", 0, 200],
    ["fontSize", 8, 200],
    ["fontWeight", 100, 900],
  ] as const)
    if (
      s[key] !== undefined &&
      (typeof s[key] !== "number" ||
        !Number.isFinite(s[key]) ||
        s[key] < min ||
        s[key] > max)
    )
      errors.push(`${key}: ngoài giới hạn cho phép.`);
  if (
    s.animation !== undefined &&
    !["none", "fade", "rise"].includes(String(s.animation))
  )
    errors.push("Hiệu ứng không hợp lệ.");
  if (
    s.align !== undefined &&
    !["left", "center", "right"].includes(String(s.align))
  )
    errors.push("Căn lề không hợp lệ.");
  return errors;
}
export function studioPresentation(
  node: DesignNode,
): StudioPresentation | undefined {
  const value = (node as StudioDesignNode).studio;
  return value && validateStudioPresentation(value).length === 0
    ? value
    : undefined;
}
export function studioIsContainer(node: DesignNode): boolean {
  const s = studioPresentation(node);
  return (
    s?.kind === "Grid" ||
    s?.kind === "Container" ||
    s?.kind === "BackgroundImage" ||
    s?.kind === "Gradient"
  );
}
