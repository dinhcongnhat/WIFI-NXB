/**
 * Rebuild actual responsive Portal previews (desktop gallery thumbnails by default) without a running app, database or
 * authentication requests:
 *   node --import tsx scripts/generate-puck-preset-thumbnails.ts
 * Optional: PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/chromium
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';
import DocumentRenderer from '../src/components/renderer/DocumentRenderer';
import { createPuckPortalPreset, PUCK_PORTAL_PRESETS } from '../src/lib/puck/portal-presets';

const variant = process.env.PRESET_VARIANT === 'mobile' ? 'mobile' : process.env.PRESET_VARIANT === 'tablet' ? 'tablet' : 'desktop';
const viewport = { width: Number(process.env.PRESET_WIDTH) || (variant === 'desktop' ? 1440 : variant === 'tablet' ? 768 : 390), height: variant === 'desktop' ? 1000 : 844 };
const output = resolve(process.env.PRESET_OUTPUT || 'public/portal-presets');
const reset = '*{box-sizing:border-box}html,body{margin:0;padding:0;font-family:Arial,sans-serif}button,input,select,textarea{font:inherit}button{border:0}svg{vertical-align:middle}';

async function main() {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  });
  const results: { id: string; path: string; bytes: number }[] = [];
  try {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
    // Serve packaged NXB media from disk. Never contact production or grant APIs.
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      const assetPath = url.pathname === '/_next/image' ? url.searchParams.get('url') || '' : url.pathname;
      if (url.origin !== 'https://preset.local' || !/^\/nxb-templates\/[a-z0-9-]+\.(jpg|png|webp)$/.test(assetPath)) return route.abort();
      const body = await readFile(resolve('public', assetPath.slice(1)));
      await route.fulfill({ body, contentType: assetPath.endsWith('.png') ? 'image/png' : assetPath.endsWith('.webp') ? 'image/webp' : 'image/jpeg' });
    });
    for (const preset of PUCK_PORTAL_PRESETS) {
      const html = renderToStaticMarkup(React.createElement(DocumentRenderer, {
        document: createPuckPortalPreset(preset.id),
        variant, mode: 'edit', viewport,
      }));
      await page.setContent(`<!doctype html><html lang="vi"><meta charset="utf-8"><base href="https://preset.local/"><title>${preset.name}</title><style>${reset}</style><body>${html}</body></html>`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(async () => { await Promise.all(Array.from(document.images).map(image => image.decode())); });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      if (overflow) throw new Error(`Horizontal overflow: ${preset.id} at ${viewport.width}px`);
      const screenshot = await page.screenshot({ type: 'png', animations: 'disabled' });
      const asset = await sharp(screenshot).webp({ quality: 88 }).toBuffer();
      await writeFile(resolve(output, `${preset.id}.webp`), asset);
      results.push({ id: preset.id, path: `/portal-presets/${preset.id}.webp`, bytes: asset.length });
    }
  } finally {
    await browser.close();
  }
  process.stdout.write(`${JSON.stringify({ viewport, count: results.length, thumbnails: results }, null, 2)}\n`);
}

void main().catch(error => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});
