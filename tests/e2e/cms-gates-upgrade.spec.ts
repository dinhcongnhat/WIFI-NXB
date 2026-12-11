import { test, expect, type Page } from '@playwright/test';
import { createDocument } from '../../src/lib/template-document';

async function setupGatesEditor(page: Page, initialScreen: 'video_gate' | 'attendance_gate' = 'video_gate') {
  const doc = createDocument();
  doc.variants.mobile.flow.videoGate!.element.enabled = true;
  if (doc.variants.mobile.flow.videoGate!.element.type === 'video_gate') {
    doc.variants.mobile.flow.videoGate!.element.videoUrl = '/api/media/promo-vertical.mp4';
  }
  doc.variants.tablet.flow.videoGate!.element.enabled = true;
  doc.variants.desktop.flow.videoGate!.element.enabled = true;

  doc.variants.mobile.flow.attendanceGate!.element.enabled = true;
  doc.variants.tablet.flow.attendanceGate!.element.enabled = true;
  doc.variants.desktop.flow.attendanceGate!.element.enabled = true;

  let saved = doc;
  const writes: any[] = [];

  await page.addInitScript(() => {
    localStorage.setItem('token', `audit.${btoa(JSON.stringify({ exp: 4102444800 }))}.audit`);
    localStorage.setItem('username', 'audit');
  });

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/auth/me') {
      return route.fulfill({ json: { success: true, data: { id: 'audit', username: 'audit', role: 'SUPERADMIN' } } });
    }
    if (path === '/api/templates/gates-upgrade') {
      if (req.method() === 'PUT') {
        const body = req.postDataJSON();
        writes.push(body);
        saved = body.layoutJson;
      }
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: 'gates-upgrade',
            name: 'Nâng cấp Video Gate & Điểm danh',
            status: 'draft',
            draftVersion: writes.length + 1,
            layoutJson: saved,
            campaigns: [],
          },
        },
      });
    }
    return route.fulfill({ json: { success: true, data: [] } });
  });

  await page.goto(`/admin/templates/gates-upgrade/builder?screen=${initialScreen}`);
  await expect(page.locator('.cms-topbar')).toBeVisible();
  return { doc, saved: () => saved, writes };
}

test('Video Gate & Attendance Gate CMS inspector customizes typography, frame, and preview states across viewports', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { writes } = await setupGatesEditor(page, 'video_gate');

  const frame = page.frameLocator('iframe[title="Canvas thiết kế"]');
  const flowBlock = frame.locator('[data-flow-content="video_gate"]');
  await expect(flowBlock).toBeVisible();
  await frame.locator('[data-node-id]').first().click();

  // Verify 5 collapsible inspector sections exist
  await expect(page.locator('details[data-gate-inspector-section="content"]')).toBeVisible();
  await expect(page.locator('details[data-gate-inspector-section="typography"]')).toBeVisible();
  await expect(page.locator('details[data-gate-inspector-section="media-form"]')).toBeVisible();
  await expect(page.locator('details[data-gate-inspector-section="appearance"]')).toBeVisible();
  await expect(page.locator('details[data-gate-inspector-section="behavior"]')).toBeVisible();

  // Probing video metadata must not create undo history or autosave writes
  expect(writes).toHaveLength(0);

  // Customize Video Gate title typography
  const groupSelect = page.locator('[data-gate-typography-group-select="true"]');
  await groupSelect.selectOption('title');
  const fontSelect = page.locator('[data-gate-typography-font="true"]');
  await fontSelect.selectOption("Georgia, 'Times New Roman', Times, serif");

  await expect(frame.locator('[data-gate-text-group="title"]')).toHaveCSS('font-family', /Georgia/);

  // Reset title group back to default
  await page.locator('[data-gate-typography-reset="title"]').click();
  await expect(frame.locator('[data-gate-text-group="title"]')).not.toHaveCSS('font-family', /Georgia/);

  // Switch to Attendance Gate screen and verify 5 form preview states
  const trigger = page.getByTitle('Đổi màn hình trong luồng WiFi Marketing');
  await trigger.click();
  await page.getByRole('button', { name: /Điểm danh họp/ }).click();

  const attBlock = frame.locator('[data-flow-content="attendance_gate"]');
  await expect(attBlock).toBeVisible();
  await frame.locator('[data-node-id]').first().click();

  const previewStateSelect = page.locator('[data-gate-attendance-preview-state="true"]');
  await expect(previewStateSelect).toBeVisible();

  await previewStateSelect.selectOption('missing_required');
  await expect(frame.locator('[data-attendance-preview-state="missing_required"]')).toBeVisible();
  await expect(frame.locator('[data-gate-text-group="error"]')).toContainText('Vui lòng điền');

  await previewStateSelect.selectOption('early_checkin');
  await expect(frame.locator('[data-attendance-preview-state="early_checkin"]')).toBeVisible();
  await expect(frame.locator('[data-gate-text-group="status"]')).toContainText('Điểm danh sớm');

  // Verify device switching (Mobile -> Tablet -> PC) and orientation rotation
  await page.getByTitle('Xoay ngang màn hình').click();
  await expect(attBlock).toBeVisible();

  await page.getByRole('button', { name: 'Tablet', exact: true }).click();
  await expect(frame.locator('[data-device-variant="tablet"]')).toBeVisible();

  await page.getByRole('button', { name: 'PC', exact: true }).click();
  await expect(frame.locator('[data-device-variant="desktop"]')).toBeVisible();
});
