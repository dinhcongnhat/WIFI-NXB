import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import DocumentRenderer from '../src/components/renderer/DocumentRenderer';
import { DEVICE_KEYS, flattenNodes, materializeElement, validateDocument } from '../src/lib/template-document';
import { validatePublish } from '../src/lib/template-publishing';
import { createPuckPortalPreset, PUCK_PORTAL_PRESETS } from '../src/lib/puck/portal-presets';

describe('Puck Portal preset library', () => {
  it('offers ten distinct publisher themes and preview identities', () => {
    expect(PUCK_PORTAL_PRESETS.length).toBeGreaterThanOrEqual(10);
    for (const key of ['id', 'name', 'category'] as const) {
      expect(new Set(PUCK_PORTAL_PRESETS.map(preset => preset[key])).size).toBe(PUCK_PORTAL_PRESETS.length);
    }
    expect(new Set(PUCK_PORTAL_PRESETS.map(preset => preset.background + preset.accent)).size).toBeGreaterThanOrEqual(10);
  });

  it('produces publishable native V2 documents with accessible connection buttons on every device', () => {
    for (const preset of PUCK_PORTAL_PRESETS) {
      const document = createPuckPortalPreset(preset.id);
      expect(validateDocument(document), preset.name).toEqual([]);
      expect(() => validatePublish(document), preset.name).not.toThrow();
      const allIds: string[] = [];
      for (const device of DEVICE_KEYS) {
        const variant = document.variants[device];
        const nodes = variant.sections.flatMap(section => flattenNodes(section.nodes));
        expect(nodes.some(node => !node.hidden && node.element.enabled && node.element.type === 'connect_button')).toBe(true);
        expect(Object.values(variant.flow).some(node => node?.element.enabled)).toBe(false);
        for (const section of variant.sections) {
          expect(section.mode).toBe('flow');
          expect(section.width).toBeLessThanOrEqual(variant.viewport.width);
          for (const node of flattenNodes(section.nodes)) {
            allIds.push(node.id);
            expect(node.element.id).toBe(node.id);
            expect(node.layout.width).toBeGreaterThan(0);
            expect(node.layout.width).toBeLessThanOrEqual(variant.viewport.width);
            if (node.element.type === 'connect_button') expect(node.layout.height).toBeGreaterThanOrEqual(44);
          }
        }
      }
      expect(new Set(allIds).size).toBe(allIds.length);
    }
  });

  it('renders all device variants using the existing Portal renderer without editor code or remote media', () => {
    for (const preset of PUCK_PORTAL_PRESETS) {
      const document = createPuckPortalPreset(preset.id);
      expect(JSON.stringify(document)).not.toMatch(/https?:\/\//);
      for (const device of DEVICE_KEYS) {
        const html = renderToStaticMarkup(React.createElement(DocumentRenderer, { document, variant: device, mode: 'simulate', previewTarget: 'portal' }));
        const button = document.variants[device].sections.flatMap(section => flattenNodes(section.nodes)).find(node => node.element.type === 'connect_button')!;
        const element = materializeElement(button);
        expect(html).toContain(`data-device-variant="${device}"`);
        expect(html).toContain(element.type === 'connect_button' ? element.text : 'missing connect button');
        expect(html).not.toMatch(/<script|puckeditor|undefined/);
      }
    }
  });

  it('adapts columns and typography for desktop instead of stretching a mobile screenshot', () => {
    const compositions = new Set<string>();
    for (const preset of PUCK_PORTAL_PRESETS) {
      const document = createPuckPortalPreset(preset.id);
      const mobile = document.variants.mobile.sections[0];
      const desktop = document.variants.desktop.sections[0];
      expect(mobile.columns).toBe(1);
      expect(desktop.columns).toBe(2);
      expect(desktop.nodes.some(node => node.grid)).toBe(true);
      const heading = (device: 'mobile' | 'desktop') => document.variants[device].sections.flatMap(section => section.nodes).find(node => node.element.type === 'title')!.element;
      expect(parseFloat((heading('desktop') as { fontSize: string }).fontSize)).toBeGreaterThan(parseFloat((heading('mobile') as { fontSize: string }).fontSize));
      compositions.add([mobile.borderRadius, mobile.background, mobile.nodes.map(node => node.name).join('|')].join(':'));
    }
    expect(compositions.size).toBeGreaterThanOrEqual(10);
  });

  it('creates independent editable copies and rejects unknown presets', () => {
    const id = PUCK_PORTAL_PRESETS[0].id;
    const first = createPuckPortalPreset(id);
    const second = createPuckPortalPreset(id);
    first.variants.mobile.sections[0].nodes.length = 0;
    first.brandColors[0] = '#ff00ff';
    expect(second.variants.mobile.sections[0].nodes.length).toBeGreaterThan(0);
    expect(createPuckPortalPreset(id).brandColors[0]).toBe(second.brandColors[0]);
    expect(() => createPuckPortalPreset('unknown-template')).toThrow(/không tồn tại/i);
  });

  it('uses actual local publisher images and logo, with no unrelated industry copy', () => {
    for (const preset of PUCK_PORTAL_PRESETS) {
      const doc = createPuckPortalPreset(preset.id);
      const serialized = JSON.stringify(doc);
      expect(serialized).not.toMatch(/COFFEE|khách sạn|quán cà phê|sức khỏe|phối đồ|NEXUS|SIGNAL \/|AN TÂM \/|AN NHIÊN \//i);
      for (const device of DEVICE_KEYS) {
        const nodes = doc.variants[device].sections.flatMap(section => section.nodes);
        expect(nodes.find(node => node.element.type === 'image')?.media.src).toBeDefined();
        expect(nodes.find(node => node.element.type === 'logo')?.media.src).toBeDefined();
      }
    }
  });
});
