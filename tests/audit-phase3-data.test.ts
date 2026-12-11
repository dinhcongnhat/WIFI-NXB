import { describe, expect, it } from 'vitest';
import { clone, createDocument, createNode } from '../src/lib/template-document';
import { syncDeviceChanges } from '../src/lib/cms/device-sync';
import { normalizeRedirectUrl } from '../src/lib/redirect-url';
import { resolveGateOverlayBlur, validateGateElementConfig } from '../src/lib/cms/gate-styling';
function fixture() {
  const doc = createDocument();
  for (const device of ['mobile', 'tablet', 'desktop'] as const) {
    const title = createNode('title'); title.name = 'T';
    Object.assign(title.element, { content: 'x' });
    doc.variants[device].sections[0].nodes = [title];
  }
  return doc;
}
describe('device sync prototype keys (audit F-5aa4dbdfc7)', () => {
  it('never writes typography groups or fields named __proto__/constructor', () => {
    const before = fixture(), after = clone(before);
    const element = after.variants.mobile.sections[0].nodes[0].element as any;
    element.typography = JSON.parse('{"__proto__":{"color":"#f00"},"constructor":{"color":"#f00"},"body":{"color":"#0f0"}}');
    Object.assign(element, JSON.parse('{"__proto__":{"polluted":true}}'));
    syncDeviceChanges(before, after, 'mobile', 'content-style');
    expect(({} as any).polluted).toBeUndefined();
    expect((Object.prototype as any).color).toBeUndefined();
    expect((after.variants.tablet.sections[0].nodes[0].element as any).typography.body.color).toBe('#0f0');
  });
});
describe('redirect URL userinfo (audit F-e8328bac20)', () => {
  it('refuses credentials in redirect targets', () => {
    expect(normalizeRedirectUrl('https://user:pw@example.com/')).toBeNull();
    expect(normalizeRedirectUrl('https://example.com/')).toBe('https://example.com/');
  });
});
describe('gate string fields (audit F-5bc62b9947)', () => {
  it('rejects non-string values and helpers tolerate them', () => {
    const errors = validateGateElementConfig({ type: 'attendance_gate', nameLabel: 5, frameWidth: {}, overlayBlur: 3 }, 'Gate', 'mobile');
    expect(errors.filter(e => /phải là chuỗi/.test(e))).toHaveLength(3);
    expect(resolveGateOverlayBlur(3 as unknown as string)).toBeUndefined();
  });
});
