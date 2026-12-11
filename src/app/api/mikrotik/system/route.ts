import { legacyMutation } from '@/lib/network/legacy-mutation';
import { AccessError, getIdentity, withPermission } from '@/lib/api-access';
import { NextRequest, NextResponse } from 'next/server';
import { createMikrotikClientFromRequest } from '@/lib/mikrotik';

export const dynamic = 'force-dynamic';

async function handleGET(req: NextRequest) {
  try {
    const client = await createMikrotikClientFromRequest(req);
    const [identity, resource, routerboard, logs] = await Promise.all([
      client.getSystemIdentity(),
      client.getSystemResource(),
      client.getRouterboard(),
      client.getSystemLogs(100),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        identity,
        resource,
        routerboard,
        logs,
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Không thể tải thông tin hệ thống MikroTik',
      },
      { status: 500 }
    );
  }
}

async function handlePOST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, confirmed } = body as { action?: string; confirmed?: unknown };

    if (action !== 'reboot') {
      return NextResponse.json({ success: false, error: 'Action không hợp lệ' }, { status: 400 });
    }
    if (confirmed !== true) {
      return NextResponse.json({ success: false, error: 'Cần xác nhận trước khi khởi động lại thiết bị.' }, { status: 400 });
    }

    const client = await createMikrotikClientFromRequest(req);
    const result = await client.rebootRouter();
    return NextResponse.json({ success: result });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Lỗi thực thi lệnh hệ thống MikroTik',
      },
      { status: 500 }
    );
  }
}

export const GET = withPermission('read', handleGET);
const systemMutation = legacyMutation('MIKROTIK', handlePOST, handleGET);
// Every system action (reboot) is strictly Superadmin-only and requires explicit confirmation (F-02).
export const POST = withPermission('admin', async (req: NextRequest) => {
  if ((await getIdentity(req)).role !== 'SUPERADMIN') throw new AccessError(403, 'Tài khoản không có quyền thực hiện thao tác này.');
  const body = await req.clone().json().catch(() => null) as { action?: unknown; confirmed?: unknown } | null;
  if (!body || body.action !== 'reboot') throw new AccessError(400, 'Action không hợp lệ');
  if (body.confirmed !== true) throw new AccessError(400, 'Cần xác nhận trước khi khởi động lại thiết bị.');
  return systemMutation(req);
});
