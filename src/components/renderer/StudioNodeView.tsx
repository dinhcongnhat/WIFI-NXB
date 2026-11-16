"use client";
import React, { useEffect, useState } from "react";
import type { DesignNode, RenderMode } from "@/lib/template-document";
import {
  safePortalHref,
  studioPresentation,
  type StudioPresentation,
} from "@/lib/puck/studio-types";

function Countdown({
  seconds,
  text,
  editing,
}: {
  seconds: number;
  text: string;
  editing: boolean;
}) {
  const [remaining, setRemaining] = useState(seconds);
  useEffect(() => {
    setRemaining(seconds);
    if (editing) return;
    const end = Date.now() + seconds * 1000;
    const timer = setInterval(() => {
      const n = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setRemaining(n);
      if (n === 0) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [seconds, editing]);
  return (
    <span role="timer" aria-live="off">
      {text.includes("{seconds}")
        ? text.replaceAll("{seconds}", String(remaining))
        : `${text} ${remaining}s`}
    </span>
  );
}
export function studioStyle(s: StudioPresentation): React.CSSProperties {
  return {
    color: s.color,
    background: s.background,
    fontSize: s.fontSize,
    fontWeight: s.fontWeight,
    fontFamily: s.fontFamily,
    textAlign: s.align,
    borderRadius: s.borderRadius,
    padding: s.paddingY!==undefined||s.paddingX!==undefined?`${s.paddingY??s.padding??0}px ${s.paddingX??s.padding??0}px`:s.padding,
    opacity:s.opacity,
    borderStyle:s.borderStyle as React.CSSProperties['borderStyle'],borderWidth:s.borderWidth,borderColor:s.borderColor,
    boxShadow:s.shadow&&s.shadow!=='none'?'0 6px 20px #17203318':undefined,
    lineHeight:s.lineHeight,letterSpacing:s.letterSpacing,
    boxSizing: "border-box",
    width: "100%",
  };
}
export function StudioNodeView({
  node,
  mode,
  children,
}: {
  node: DesignNode;
  mode: RenderMode;
  children?: React.ReactNode;
}) {
  const s = studioPresentation(node);
  if (!s) return null;
  const style = studioStyle(s),
    text =
      s.text || ("content" in node.element ? String(node.element.content) : "");
  switch (s.kind) {
    case "Button": {
      const href = safePortalHref(s.href);
      return (
        <a
          href={mode === "edit" ? undefined : href}
          aria-disabled={!href || mode === "edit"}
          onClick={mode === "edit" ? (e) => e.preventDefault() : undefined}
          style={{
            display: "inline-flex",
            justifyContent: "center",
            alignItems: "center",
            minHeight: 48,
            padding: "14px 22px",
            textDecoration: "none",
            background: "var(--portal-accent, #2563eb)",
            color: "#ffffff",
            borderRadius: 12,
            ...style,
          }}
        >
          {text || "Tìm hiểu thêm"}
        </a>
      );
    }
    case "CountdownTimer":
      return (
        <div
          style={{
            fontVariantNumeric: "tabular-nums",
            fontWeight: 600,
            padding: 12,
            ...style,
          }}
        >
          <Countdown
            seconds={s.seconds ?? 5}
            text={text || "Sẵn sàng sau {seconds}s"}
            editing={mode === "edit"}
          />
        </div>
      );
    case "ProgressBar": {
      const max = s.max ?? 100,
        value = Math.min(max, Math.max(0, s.value ?? 0));
      return (
        <div style={style}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 12,
              marginBottom: 8,
            }}
          >
            <span>{text || "Tiến trình"}</span>
            <span>{Math.round((value / max) * 100)}%</span>
          </div>
          <div
            role="progressbar"
            aria-label={text || "Tiến trình"}
            aria-valuemin={0}
            aria-valuemax={max}
            aria-valuenow={value}
            style={{
              height: 8,
              background: "#e2e8f0",
              borderRadius: 99,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${(value / max) * 100}%`,
                background: s.color || "#2563eb",
              }}
            />
          </div>
        </div>
      );
    }
    case "TermsConditions":
      return (
        <details
          style={{ fontSize: 12, lineHeight: 1.7, padding: "12px 0", ...style }}
          open={mode === "edit"}
        >
          <summary style={{ cursor: "pointer", fontWeight: 600 }}>
            Điều khoản sử dụng WiFi
          </summary>
          <p style={{ whiteSpace: "pre-wrap", margin: "8px 0" }}>
            {text ||
              "Khi sử dụng WiFi, bạn đồng ý với điều khoản sử dụng và chính sách bảo mật."}
          </p>
          {safePortalHref(s.href) && (
            <a href={mode === "edit" ? undefined : safePortalHref(s.href)}>
              Xem chính sách bảo mật
            </a>
          )}
        </details>
      );
    case "Container":
    case "Grid":
    case "BackgroundImage":
    case "Gradient":
      return (
        <div
          style={{
            minHeight: 64,
            display: "grid",
            gridTemplateColumns: `repeat(${s.kind === "Grid" ? (s.columns ?? 2) : 1}, minmax(0,1fr))`,
            gap: s.gap ?? 16,
            backgroundImage:
              s.kind === "BackgroundImage" && safePortalHref(s.src)
                ? `url(${JSON.stringify(s.src)})`
                : undefined,
            backgroundSize: "cover",
            backgroundPosition: "center",
            ...style,
          }}
        >
          {children}
        </div>
      );
    default:
      return null;
  }
}
export const STUDIO_CUSTOM_CONTENT = new Set([
  "Button",
  "CountdownTimer",
  "ProgressBar",
  "TermsConditions",
  "Container",
  "Grid",
  "BackgroundImage",
  "Gradient",
]);
export function StudioMotionStyles() {
  return (
    <style>{`@keyframes portal-studio-fade{from{opacity:0}to{opacity:1}}@keyframes portal-studio-rise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}.portal-studio-fade{animation:portal-studio-fade .4s ease both}.portal-studio-rise{animation:portal-studio-rise .4s ease both}@media(prefers-reduced-motion:reduce){.portal-studio-fade,.portal-studio-rise{animation:none}}`}</style>
  );
}
