import { test, expect, type Page } from '@playwright/test';
import { createDocument, createNode, setNodeMedia } from '../../src/lib/template-document';

async function openEditor(page: Page, screen = 'attendance_gate') {
  const document = createDocument();
  const image = createNode('image');
  setNodeMedia(image, 'src', '/api/media/control.svg');
  image.layout = { x: 20, y: 20, width: 180, height: 100, rotation: 0 };
  document.variants.mobile.sections[0].nodes = [image];
  let saved = document;
  await page.addInitScript(() => {
    localStorage.setItem('token', `audit.${btoa(JSON.stringify({ exp: 4102444800 }))}.audit`);
    localStorage.setItem('username', 'audit');
  });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/auth/me') return route.fulfill({ json: { success: true, data: { id: 'audit', username: 'audit', role: 'SUPERADMIN' } } });
    if (path.startsWith('/api/media/')) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="100"><rect width="180" height="100" fill="blue"/></svg>' });
    if (path === '/api/templates/cms-controls') {
      if (request.method() === 'PUT') saved = request.postDataJSON().layoutJson;
      return route.fulfill({ json: { success: true, data: { id: 'cms-controls', name: 'Kiểm tra điều khiển', status: 'draft', draftVersion: 1, layoutJson: saved, campaigns: [] } } });
    }
    return route.fulfill({ json: { success: true, data: [] } });
  });
  await page.goto(`/admin/templates/cms-controls/builder?screen=${screen}`);
  await expect(page.locator('.cms-topbar')).toBeVisible();
  return { image, saved: () => saved };
}

test('screen dropdown selects a different screen below the scrollable toolbar', async ({ page }) => {
  await openEditor(page);
  const trigger = page.getByTitle('Đổi màn hình trong luồng WiFi Marketing');
  await expect(trigger).toContainText('Điểm danh họp');
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const portal = page.getByRole('button', { name: /Trang kết nối.*Trang chào/ });
  await expect.poll(() => portal.evaluate(button => {
    const bounds = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));
  })).toBe(true);
  await portal.click({ timeout: 5000 });
  await expect(trigger).toContainText('Trang kết nối');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(page.frameLocator('iframe[title="Canvas thiết kế"]').locator('[data-screen="portal"]')).toBeVisible();
});

test('options remain clickable after horizontal toolbar scrolling, and Escape restores trigger focus', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 800 });
  await openEditor(page);
  const trigger = page.getByTitle('Tùy chọn mẫu & đồng bộ');
  await trigger.click();
  const backup = page.getByRole('button', { name: 'Tải bản nháp dự phòng (.json)', exact: true });
  const download = page.waitForEvent('download');
  await backup.click({ timeout: 5000 });
  expect((await download).suggestedFilename()).toContain('cms-draft-cms-controls.json');
  await trigger.click();
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
});

for (const width of [1024, 1440]) {
  test(`media URL Apply stays inside the inspector and saves at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { image, saved } = await openEditor(page, 'portal');
    await page.frameLocator('iframe[title="Canvas thiết kế"]').locator(`[data-node-id="${image.id}"]`).click();
    const expand = page.getByTitle('Mở rộng bảng công cụ');
    if (await expand.isVisible()) await expand.click();
    const field = page.locator('.cms-inspector .cms-media-field').first();
    await field.getByRole('button', { name: 'Dán liên kết', exact: true }).click();
    const input = field.getByRole('textbox');
    const apply = field.getByRole('button', { name: 'Áp dụng', exact: true });
    await input.fill('/api/media/replacement-with-a-long-file-name.svg');
    await apply.scrollIntoViewIfNeeded();
    const sidebarBounds = (await page.locator('.cms-inspector').boundingBox())!;
    const applyBounds = (await apply.boundingBox())!;
    const inputBounds = (await input.boundingBox())!;
    const rowBounds = (await input.locator('..').boundingBox())!;
    expect(applyBounds.x + applyBounds.width).toBeLessThanOrEqual(rowBounds.x + rowBounds.width);
    expect(applyBounds.x + applyBounds.width).toBeLessThanOrEqual(sidebarBounds.x + sidebarBounds.width - 10);
    expect(inputBounds.x).toBeGreaterThanOrEqual(sidebarBounds.x);
    expect(inputBounds.width).toBeGreaterThan(0);
    await apply.click();
    await expect.poll(() => (saved().variants.mobile.sections[0].nodes[0].element as { src?: string }).src).toBe('/api/media/replacement-with-a-long-file-name.svg');
  });
}
