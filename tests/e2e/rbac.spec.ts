import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, identity: { role: string; permissions: Record<string, string> }, onApi?: (path: string, method: string, body: unknown) => unknown) {
  await page.addInitScript(() => {
    localStorage.setItem('token', `test.${btoa(JSON.stringify({ id: 'u1', username: 'giamsat', exp: 4102444800 }))}.test`);
    localStorage.setItem('username', 'giamsat');
  });
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === '/api/auth/me') return route.fulfill({ json: { success: true, data: { id: 'u1', username: 'giamsat', ...identity } } });
    const custom = onApi?.(path, request.method(), request.postDataJSON?.() ?? null);
    if (custom !== undefined) return route.fulfill({ json: custom });
    return route.fulfill({ json: { success: true, data: [] } });
  });
}

test('a monitoring-only account sees monitoring and personal security and is refused elsewhere', async ({ page }) => {
  await signIn(page, { role: 'OPERATOR', permissions: { monitor: 'view' } });
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/monitor$/);
  const links = page.locator('#admin-sidebar nav a');
  await expect(links).toHaveCount(2);
  await expect(links.last()).toHaveAttribute('href', '/admin/security');
  await expect(links.first()).toHaveText('Giám sát hệ thống');
  await expect(page.locator('#admin-sidebar').getByText('UniFi')).toHaveCount(0);
  await expect(page.getByText('Chế độ chỉ xem.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Xác thực hai bước' })).toBeVisible();
  await page.goto('/admin/unifi/devices');
  await expect(page.locator('#admin-main [role="alert"]')).toContainText('chưa được cấp quyền');
  await page.goto('/admin/settings/accounts');
  await expect(page.locator('#admin-main [role="alert"]')).toContainText('chưa được cấp quyền');
});

for (const role of ['SUPERADMIN', 'OPERATOR', 'EDITOR']) {
  test(`${role} can open personal 2FA from the sidebar and start enrollment`, async ({ page }) => {
    await signIn(page, { role, permissions: { dashboard: 'view' } }, (path, method) => {
      if (path !== '/api/auth/mfa') return;
      return { success: true, data: method === 'GET'
        ? { available: true, enabled: false }
        : { secret: 'TEST-ONLY', uri: 'otpauth://totp/test' } };
    });
    await page.goto('/admin/security');
    const security = page.locator('#admin-sidebar nav a[href="/admin/security"]');
    await expect(security).toContainText('2FA', { timeout: 4000 });
    if (role !== 'SUPERADMIN') await expect(page.locator('#admin-sidebar a[href^="/admin/settings"]')).toHaveCount(0);
    await security.click();
    await page.locator('#security-password').fill('test-only');
    await page.getByRole('button', { name: 'Tạo mã QR thiết lập 2FA' }).click();
    await expect(page.locator('#security-code')).toBeVisible();
  });
}

test('the Superadmin creates an editor with ticked features and can delete accounts', async ({ page }) => {
  const posts: any[] = [], deletes: string[] = [];
  const accounts = [
    { id: 'a', username: 'admin', role: 'SUPERADMIN', permissions: {}, disabled: false, mfaEnabled: true },
    { id: 'b', username: 'itnxb', role: 'OPERATOR', permissions: { monitor: 'edit', unifi: 'view' }, disabled: false, mfaEnabled: false },
  ];
  await page.addInitScript(() => localStorage.setItem('username', 'admin'));
  await signIn(page, { role: 'SUPERADMIN', permissions: {} }, (path, method, body) => {
    if (path === '/api/admin/accounts' && method === 'GET') return { success: true, data: accounts };
    if (path === '/api/admin/accounts' && method === 'POST') { posts.push(body); return { success: true, data: body }; }
    if (path.startsWith('/api/admin/accounts/') && method === 'DELETE') { deletes.push(path); return { success: true }; }
    return undefined;
  });
  await page.route('**/api/auth/me', route => route.fulfill({ json: { success: true, data: { id: 'a', username: 'admin', role: 'SUPERADMIN', permissions: {} } } }));
  await page.goto('/admin/settings/accounts');
  await expect(page.getByRole('cell', { name: 'Giám sát hệ thống, UniFi (xem)' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Toàn quyền' })).toBeVisible();
  await expect(page.getByRole('row', { name: /admin \(bạn\)/ })).toContainText('Đã bật 2FA');
  await expect(page.getByRole('row', { name: /itnxb/ })).toContainText('Chưa bật 2FA');
  // The signed-in Superadmin cannot delete itself.
  await expect(page.getByRole('row', { name: /admin \(bạn\)/ }).getByRole('button', { name: 'Xóa' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Thêm tài khoản' }).click();
  await page.getByLabel('Tên đăng nhập').fill('bientap');
  await page.getByLabel(/Mật khẩu/).fill('mat-khau-rat-dai-2026');
  await page.getByRole('radio', { name: /Biên tập/ }).check();
  await expect(page.getByRole('checkbox', { name: 'Chỉnh sửa Mẫu hiển thị' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Truy cập UniFi' })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'Chỉnh sửa Chiến dịch' }).uncheck();
  await page.getByRole('checkbox', { name: 'Truy cập Thư viện' }).uncheck();
  await page.getByRole('checkbox', { name: 'Truy cập Giám sát hệ thống' }).check();
  await page.getByRole('button', { name: 'Lưu tài khoản' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({ username: 'bientap', role: 'EDITOR', permissions: { dashboard: 'view', attendance: 'edit', templates: 'edit', campaigns: 'view', reports: 'view', monitor: 'view' } });
  expect(posts[0].permissions.media).toBeUndefined();

  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('row', { name: /itnxb/ }).getByRole('button', { name: 'Xóa' }).click();
  await expect.poll(() => deletes).toEqual(['/api/admin/accounts/b']);
});
