import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import CmsRightSidebar from '../src/components/cms/CmsRightSidebar';
import { AuthProvider } from '../src/components/auth/AuthProvider';
import { createDocument, screenSurface } from '../src/lib/template-document';

function renderInspectorForScreen(screen: 'video_gate' | 'attendance_gate', customize?: (doc: ReturnType<typeof createDocument>) => void) {
  const doc = createDocument();
  if (customize) customize(doc);
  const surface = screenSurface(doc.variants.desktop, screen);
  const section = surface.sections[0];
  const flowContentNode = section.nodes.find((n) => n.element.type === 'flow_content')!;

  return renderToStaticMarkup(
    React.createElement(
      AuthProvider,
      null,
      React.createElement(CmsRightSidebar, {
        document: doc,
        device: 'desktop',
        screen,
        inspectorOnly: true,
        selectedNodeId: flowContentNode.id,
        selectedSectionId: section.id,
        onSelectNode: () => {},
        onSelectSection: () => {},
        onAddNode: () => {},
        onAddSection: () => {},
        onDeleteNode: () => {},
        onDuplicateNode: () => {},
        onToggleLockNode: () => {},
        onToggleHideNode: () => {},
        onMoveNode: () => {},
        onDeleteSection: () => {},
        onMoveSection: () => {},
        onRenameNode: () => {},
        onUpdateDocument: () => {},
      })
    )
  );
}

describe('CMS Right Sidebar Inspector for Video Gate & Attendance Gate (Step 4)', () => {
  it('organizes Video Gate inspector into 5 collapsible sections with shared typography, video metadata & frame controls, theme reset, and behavior', () => {
    const html = renderInspectorForScreen('video_gate', (doc) => {
      const vg = doc.variants.desktop.flow.videoGate!.element;
      if (vg.type === 'video_gate') {
        vg.videoUrl = '/promo.mp4';
        vg.objectFit = 'cover';
      }
    });

    // 5 collapsible groups
    expect(html).toContain('data-gate-inspector-section="content"');
    expect(html).toContain('data-gate-inspector-section="typography"');
    expect(html).toContain('data-gate-inspector-section="media-form"');
    expect(html).toContain('data-gate-inspector-section="appearance"');
    expect(html).toContain('data-gate-inspector-section="behavior"');

    // Typography groups for Video Gate + 5 internal fonts + reset button
    expect(html).toContain('data-gate-typography-group-select="true"');
    expect(html).toContain('Tiêu đề');
    expect(html).toContain('Mô tả');
    expect(html).toContain('Nút chính');
    expect(html).not.toContain('Nút âm thanh');
    expect(html).toContain('Thông tin tiến trình');
    expect(html).toContain('Be Vietnam Pro');
    expect(html).toContain('Inter');
    expect(html).toContain('Sans-serif hệ thống');
    expect(html).toContain('Georgia');
    expect(html).toContain('Times New Roman');
    expect(html).toContain('Khôi phục mặc định');

    // Video frame controls & metadata fallback
    expect(html).toContain('Chưa xác định kích thước');
    expect(html).toContain('Tự động (Theo tỉ lệ gốc)');
    expect(html).toContain('1:1 (Vuông)');
    expect(html).toContain('Vừa khung (contain)');
    expect(html).toContain('Phủ kín, có cắt (cover)');
    expect(html).toContain('data-gate-video-object-position="true"');

    // Appearance & reset theme overrides
    expect(html).toContain('Khôi phục giao diện theo theme');

    // Behavior controls
    expect(html).not.toContain('data-gate-show-volume-control="true"');
  });

  it('organizes Attendance Gate inspector into 5 collapsible sections with 9 text groups, field labels/placeholders, 5 preview states, and input appearance colors', () => {
    const html = renderInspectorForScreen('attendance_gate');

    // 5 collapsible groups
    expect(html).toContain('data-gate-inspector-section="content"');
    expect(html).toContain('data-gate-inspector-section="typography"');
    expect(html).toContain('data-gate-inspector-section="media-form"');
    expect(html).toContain('data-gate-inspector-section="appearance"');
    expect(html).toContain('data-gate-inspector-section="behavior"');

    // Attendance Gate specific text groups
    expect(html).toContain('Nhãn trường');
    expect(html).toContain('Nội dung ô nhập');
    expect(html).toContain('Placeholder');
    expect(html).toContain('Nút khách mời');

    // Attendance form field label/placeholder inputs + 5 preview states
    expect(html).toContain('data-gate-attendance-name-label="true"');
    expect(html).toContain('data-gate-attendance-name-placeholder="true"');
    expect(html).toContain('data-gate-attendance-department-label="true"');
    expect(html).toContain('data-gate-attendance-department-placeholder="true"');
    expect(html).toContain('data-gate-attendance-preview-state="true"');
    expect(html).toContain('value="normal"');
    expect(html).toContain('value="missing_required"');
    expect(html).toContain('value="submitting"');
    expect(html).toContain('value="error"');
    expect(html).toContain('value="early_checkin"');

    // Appearance controls for inputs + reset button
    expect(html).toContain('Màu nền ô nhập');
    expect(html).toContain('Màu viền ô nhập');
    expect(html).toContain('Màu viền khi chọn (Focus)');
    expect(html).toContain('Khôi phục giao diện theo theme');
  });

  it('hides objectPosition selector when Video Gate objectFit is contain (default) and shows it when cover', () => {
    const htmlContain = renderInspectorForScreen('video_gate', (doc) => {
      const vg = doc.variants.desktop.flow.videoGate!.element;
      if (vg.type === 'video_gate') {
        vg.videoUrl = '/promo.mp4';
        vg.objectFit = 'contain';
      }
    });
    expect(htmlContain).not.toContain('data-gate-video-object-position="true"');

    const htmlCover = renderInspectorForScreen('video_gate', (doc) => {
      const vg = doc.variants.desktop.flow.videoGate!.element;
      if (vg.type === 'video_gate') {
        vg.videoUrl = '/promo.mp4';
        vg.objectFit = 'cover';
      }
    });
    expect(htmlCover).toContain('data-gate-video-object-position="true"');
  });
});
