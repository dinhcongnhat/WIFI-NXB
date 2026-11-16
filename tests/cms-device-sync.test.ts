import { describe, expect, it } from 'vitest';
import { clone, copyVariant, createDocument, createNode, flowNode, setNodeMedia } from '../src/lib/template-document';
import { syncDeviceChanges, syncDeviceContent } from '../src/lib/cms/device-sync';

function fixture() {
  const doc = createDocument();
  for (const device of ['mobile', 'tablet', 'desktop'] as const) {
    const title = createNode('title'); title.name = 'Thông điệp';
    Object.assign(title.element, { content: 'Hội nghị', fontSize: device === 'mobile' ? '20px' : '32px' });
    doc.variants[device].sections[0].nodes = [title];
  }
  return doc;
}
describe('device synchronization', () => {
  it('propagates content in one transaction while retaining target identity, font size and layout', () => {
    const before = fixture(), after = clone(before);
    Object.assign(after.variants.mobile.sections[0].nodes[0].element, { content: 'Thông báo mới' });
    const target = clone(before.variants.tablet.sections[0].nodes[0]);
    syncDeviceChanges(before, after, 'mobile', 'content');
    const actual = after.variants.tablet.sections[0].nodes[0];
    expect((actual.element as any).content).toBe('Thông báo mới');
    expect((actual.element as any).fontSize).toBe('32px');
    expect(actual.id).toBe(target.id); expect(actual.layout).toEqual(target.layout);
  });
  it('can synchronize visual style but never dimensions, crop or target media alternatives', () => {
    const before = fixture(), after = clone(before);
    Object.assign(after.variants.mobile.sections[0].nodes[0].element, { color: '#123456', fontSize: '18px', width: '20px' });
    syncDeviceChanges(before, after, 'mobile', 'content-style');
    const el = after.variants.desktop.sections[0].nodes[0].element as any;
    expect(el.color).toBe('#123456'); expect(el.fontSize).toBe('32px'); expect(el.width).toBeUndefined();
  });
  it('does not guess ambiguous duplicate nodes or overwrite locked targets', () => {
    const before = fixture();
    before.variants.tablet.sections[0].nodes.push(clone(before.variants.tablet.sections[0].nodes[0]));
    before.variants.desktop.sections[0].nodes[0].locked = true;
    const after = clone(before); Object.assign(after.variants.mobile.sections[0].nodes[0].element, { content: 'Mới' });
    const result = syncDeviceChanges(before, after, 'mobile', 'content');
    expect(result.updated).toBe(0); expect(result.skipped).toBe(2);
  });
  it('synchronizes gate policy and media references consistently', () => {
    const before = fixture(), after = clone(before);
    const gate = flowNode(after.variants.mobile, 'video_gate')!;
    Object.assign(gate.element, { enabled: true, skipAfter: 12 });
    setNodeMedia(gate, 'videoUrl', '/api/media/videos/new.mp4');
    syncDeviceChanges(before, after, 'mobile', 'content');
    const target = flowNode(after.variants.tablet, 'video_gate')!;
    expect((target.element as any).skipAfter).toBe(12);
    expect(target.media.videoUrl).toEqual(gate.media.videoUrl); expect(target.element.id).toBe(target.id);
  });
  it('supports explicit synchronization and off mode', () => {
    const before = fixture(), after = clone(before);
    Object.assign(after.variants.mobile.sections[0].nodes[0].element, { content: 'Mới' });
    syncDeviceChanges(before, after, 'mobile', 'off');
    expect((after.variants.tablet.sections[0].nodes[0].element as any).content).toBe('Hội nghị');
    expect(syncDeviceContent(after, 'mobile', 'content').updated).toBeGreaterThan(0);
    expect((after.variants.tablet.sections[0].nodes[0].element as any).content).toBe('Mới');
  });

  it('synchronizes gate typography sub-properties (font, color, weight, decoration) in content-style mode without overwriting target fontSize, lineHeight, letterSpacing, align or video frame settings', () => {
    const before = fixture();
    for (const dev of ['mobile', 'tablet', 'desktop'] as const) {
      const vg = flowNode(before.variants[dev], 'video_gate')!.element as any;
      vg.aspectRatio = dev === 'mobile' ? '9:16' : '16:9';
      vg.objectFit = dev === 'mobile' ? 'cover' : 'contain';
      vg.objectPosition = dev === 'mobile' ? 'top center' : 'center center';
      vg.maxVideoHeight = dev === 'mobile' ? 320 : 480;
      vg.typography = {
        title: {
          fontSize: dev === 'mobile' ? 20 : dev === 'tablet' ? 26 : 32,
          lineHeight: dev === 'mobile' ? 1.25 : 1.5,
          letterSpacing: dev === 'mobile' ? 0.5 : 1.5,
          align: dev === 'mobile' ? 'center' : 'left',
          color: '#ffffff',
          fontFamily: "'Be Vietnam Pro', sans-serif",
          fontWeight: 600,
        },
      };
      vg.appearance = {
        cardPadding: dev === 'mobile' ? 16 : 32,
        contentGap: dev === 'mobile' ? 12 : 20,
        cardBgColor: '#0f172a',
      };
    }

    const after = clone(before);
    const mobileVg = flowNode(after.variants.mobile, 'video_gate')!.element as any;
    mobileVg.buttonText = 'Tiếp tục ngay';
    mobileVg.showVolumeControl = false;
    mobileVg.aspectRatio = '1:1';
    mobileVg.objectFit = 'cover';
    mobileVg.objectPosition = 'bottom center';
    mobileVg.maxVideoHeight = 260;
    mobileVg.typography.title = {
      fontSize: 18,
      lineHeight: 1.1,
      letterSpacing: 0,
      align: 'right',
      color: '#f59e0b',
      fontFamily: "Georgia, 'Times New Roman', Times, serif",
      fontWeight: 700,
      fontStyle: 'italic',
      textDecoration: 'underline',
    };
    mobileVg.appearance = {
      cardPadding: 10,
      contentGap: 8,
      cardBgColor: '#1e293b',
      cardBorderColor: '#38bdf8',
    };

    syncDeviceChanges(before, after, 'mobile', 'content-style');

    const tabletVg = flowNode(after.variants.tablet, 'video_gate')!.element as any;
    const desktopVg = flowNode(after.variants.desktop, 'video_gate')!.element as any;

    // Content & behavior synced
    expect(tabletVg.buttonText).toBe('Tiếp tục ngay');
    expect(tabletVg.showVolumeControl).toBe(false);

    // Style sub-properties synced
    expect(tabletVg.typography.title.color).toBe('#f59e0b');
    expect(tabletVg.typography.title.fontFamily).toContain('Georgia');
    expect(tabletVg.typography.title.fontWeight).toBe(700);
    expect(tabletVg.typography.title.fontStyle).toBe('italic');
    expect(tabletVg.typography.title.textDecoration).toBe('underline');
    expect(tabletVg.appearance.cardBgColor).toBe('#1e293b');
    expect(tabletVg.appearance.cardBorderColor).toBe('#38bdf8');

    // Device-local typography & frame properties preserved!
    expect(tabletVg.typography.title.fontSize).toBe(26);
    expect(desktopVg.typography.title.fontSize).toBe(32);
    expect(tabletVg.typography.title.lineHeight).toBe(1.5);
    expect(tabletVg.typography.title.letterSpacing).toBe(1.5);
    expect(tabletVg.typography.title.align).toBe('left');
    expect(tabletVg.aspectRatio).toBe('16:9');
    expect(tabletVg.objectFit).toBe('contain');
    expect(tabletVg.objectPosition).toBe('center center');
    expect(tabletVg.maxVideoHeight).toBe(480);
    expect(tabletVg.appearance.cardPadding).toBe(32);
    expect(tabletVg.appearance.contentGap).toBe(20);
  });

  it('does not sync typography or appearance in content-only mode while syncing attendance labels and placeholders', () => {
    const before = fixture();
    const after = clone(before);
    const mobileAtt = flowNode(after.variants.mobile, 'attendance_gate')!.element as any;
    mobileAtt.nameLabel = 'Họ tên đại biểu';
    mobileAtt.departmentPlaceholder = 'Nhập đơn vị';
    mobileAtt.typography = { title: { color: '#ef4444', fontWeight: 700 } };
    mobileAtt.appearance = { cardBgColor: '#111827' };

    syncDeviceChanges(before, after, 'mobile', 'content');

    const tabletAtt = flowNode(after.variants.tablet, 'attendance_gate')!.element as any;
    expect(tabletAtt.nameLabel).toBe('Họ tên đại biểu');
    expect(tabletAtt.departmentPlaceholder).toBe('Nhập đơn vị');
    expect(tabletAtt.typography).toBeUndefined();
    expect(tabletAtt.appearance).toBeUndefined();
  });
});

describe('responsive variant copying', () => {
  it('fits a desktop freeform section and nested children to mobile without mutating source', () => {
    const doc = fixture(), section = doc.variants.desktop.sections[0];
    section.mode = 'freeform'; section.width = 1440; section.height = 900;
    const node = section.nodes[0]; node.layout = { x: 900, y: 100, width: 400, height: 80, rotation: 0 };
    node.children = [createNode('description')];
    const original = clone(doc);
    const copy = copyVariant(doc, 'desktop', 'mobile', false).variants.mobile.sections[0];
    expect(copy.width).toBe(390);
    expect(copy.nodes[0].layout.x + copy.nodes[0].layout.width).toBeLessThanOrEqual(390);
    expect(copy.nodes[0].children![0].layout.width).toBeLessThan(node.children[0].layout.width);
    expect(doc).toEqual(original);
  });
});
