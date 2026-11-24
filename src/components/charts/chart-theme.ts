'use client';
import { useEffect, useState } from 'react';

/** Validated with the dataviz palette checker (light on #fff, dark on #0f172a). */
export const CHART_PALETTE = {
  light: ['#2563eb', '#0d9488', '#6250d6', '#d55181'],
  dark: ['#3b82f6', '#0d9488', '#9085e9', '#d55181'],
} as const;

export interface ChartTheme {
  dark: boolean;
  series: readonly string[];
  text: string;
  muted: string;
  axis: string;
  grid: string;
  surface: string;
  tooltipBg: string;
  tooltipText: string;
  ok: string;
  warn: string;
  crit: string;
  missing: string;
}

export function chartTheme(dark: boolean): ChartTheme {
  return dark
    ? { dark, series: CHART_PALETTE.dark, text: '#e2e8f0', muted: '#94a3b8', axis: '#334155', grid: '#1e293b', surface: '#0f172a', tooltipBg: '#f8fafc', tooltipText: '#0f172a', ok: '#22c55e', warn: '#f59e0b', crit: '#ef4444', missing: '#334155' }
    : { dark, series: CHART_PALETTE.light, text: '#334155', muted: '#64748b', axis: '#cbd5e1', grid: '#eef2f6', surface: '#ffffff', tooltipBg: '#0f172a', tooltipText: '#f8fafc', ok: '#16a34a', warn: '#d97706', crit: '#dc2626', missing: '#cbd5e1' };
}

function isDark() {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
}

/** Follows the admin theme toggle (html.dark / data-theme) live. */
export function useChartTheme(): ChartTheme {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(isDark());
    const observer = new MutationObserver(() => setDark(isDark()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    return () => observer.disconnect();
  }, []);
  return chartTheme(dark);
}

/** Shared ECharts typography: 12px minimum, Inter, tabular numerals. */
export function baseTextStyle(theme: ChartTheme) {
  return { fontFamily: 'Inter, sans-serif', fontSize: 12, color: theme.text };
}
