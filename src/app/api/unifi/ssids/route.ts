import { prisma } from '@/lib/prisma';
import { resolveConnection } from '@/lib/network/connections';
import { isGatewaySsid } from '@/lib/network/hotspot-gateway';
import { handlePortalSsidCreate } from '@/lib/network/ssid-portal-route';
import { legacyMutation } from '@/lib/network/legacy-mutation';
import { AccessError, getIdentity, withPermission } from '@/lib/api-access';
import { canAccessFeature } from '@/lib/permissions';
import { NextRequest, NextResponse } from 'next/server';
import { getUnifiClientFromRequest } from '@/lib/settings';
import { UnifiWlanConf } from '@/types/unifi';

export const dynamic = 'force-dynamic';

async function handleGET(req: NextRequest) {
  try {
    const client = await getUnifiClientFromRequest(req);
    await client.login();

    const searchParams = req.nextUrl.searchParams;
    const wlanConfId = searchParams.get('id');

    if (wlanConfId) {
      const ssid = await client.getSsidById(wlanConfId);
      return NextResponse.json({ success: true, data: ssid, site: client.getSiteId() });
    }

    const ssids = await client.getWlanConfs();
    return NextResponse.json({ success: true, data: ssids, site: client.getSiteId() });
  } catch (error) {
    console.error('Unifi ssids error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to fetch SSIDs' },
      { status: 500 }
    );
  }
}

async function handlePOST(req: NextRequest) {
  try {
    const client = await getUnifiClientFromRequest(req);
    await client.login();

    const body = await req.json();
    const { action, id, portal, ...data } = body;

    let result: boolean | UnifiWlanConf | null = null;

    switch (action) {
      case 'create':
        result = await client.createSsid(data);
        break;
      case 'update':
        if (id) {
          result = await client.updateSsid(id, data);
        }
        break;
      case 'delete':
        if (id) {
          result = await client.deleteSsid(id);
        }
        break;
      case 'enable':
        if (id) {
          result = await client.enableSsid(id);
        }
        break;
      case 'disable':
        if (id) {
          result = await client.disableSsid(id);
        }
        break;
      default:
        return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
    }

    if (result === null) {
      return NextResponse.json({ success: false, error: 'Action failed' }, { status: 400 });
    }

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    console.error('Unifi ssid action error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to perform action' },
      { status: 500 }
    );
  }
}

export const GET = withPermission('read', handleGET);
const legacyPOST = legacyMutation('UNIFI', handlePOST, handleGET);
export const POST = withPermission('operate', async (req: NextRequest) => {
  const body = await req.clone().json();
  if (body.portal?.enabled === true) {
    // Creating a portal SSID creates an active campaign: it needs campaign edit access too.
    const user = await getIdentity(req);
    if (!canAccessFeature(user.role, user.permissions, 'campaigns', 'edit')) throw new AccessError(403, 'Tạo SSID có Portal cần quyền chỉnh sửa Chiến dịch.');
    if (body.action !== 'create') return NextResponse.json({success:false,error:'Chỉ có thể gắn Portal website khi tạo SSID. Hãy sửa chiến dịch để thay đổi Portal hiện có.'},{status:400});
    return handlePortalSsidCreate(req, body);
  }
  if (body.action === 'create' && (body.isGuest === true || body.is_guest === true)) return NextResponse.json({success:false,error:'Để tạo SSID khách, hãy bật Portal và chọn mẫu website đã xuất bản.'},{status:400});
  if (body.id && ['enable', 'update', 'delete'].includes(body.action)) {
    const connection = await resolveConnection('UNIFI', req);
    const client = await getUnifiClientFromRequest(req);
    if (body.action === 'update' && (body.isGuest === true || body.is_guest === true)) {
      await client.login();
      const target = await client.getSsidById(body.id);
      // Guest mode is only created together with a Portal; never switch it on afterwards.
      if (target && target.isGuest !== true) return NextResponse.json({success:false,error:'Để bật mạng khách, hãy tạo SSID mới có Portal và mẫu website đã xuất bản.'},{status:400});
      if ((target && isGatewaySsid(target.name)) || isGatewaySsid(typeof body.name === 'string' ? body.name : undefined)) return NextResponse.json({success:false,error:'SSID này đang chạy qua MikroTik Hotspot; không bật mạng khách UniFi cho SSID này.'},{status:400});
    }
    const operations = await prisma.systemSetting.findMany({where:{key:{startsWith:`ssidPortal:create:${connection.id}:${client.getSiteId()}:`}}});
    const operation = operations.map(row => row.value as Record<string, any>).find(value => value.wlanConfId === body.id);
    // A campaign-owned portal SSID is removed through its campaign (disabling it stays available here).
    if (operation && body.action === 'delete') return NextResponse.json({success:false,error:'SSID này đang được quản lý bởi Portal website. Hãy xóa qua Chiến dịch.'},{status:400});
    if (operation && operation.status !== 'ready' && (body.action === 'enable' || body.enabled === true)) return NextResponse.json({success:false,error:'Portal của SSID này chưa sẵn sàng. Hãy lưu lại yêu cầu tạo SSID với cùng cấu hình để hoàn tất trước khi phát sóng.',portal:{status:operation.status,campaignId:operation.campaignId,wlanConfId:operation.wlanConfId,requestId:operation.requestId}},{status:409});
    if (operation && body.action === 'update') {
      await client.login();
      const current = await client.getSsidById(body.id);
      const changesTarget = !current || (body.name !== undefined && body.name !== current.name)
        || (body.security !== undefined && body.security !== current.security)
        || (body.isGuest !== undefined && body.isGuest !== current.isGuest)
        || body.wpa3Transition === true || ['passphrase','password','x_passphrase','wpaPsk','radius_secret'].some(key => !!body[key]);
      if (changesTarget) return NextResponse.json({success:false,error:'SSID này đang được quản lý bởi Portal website. Hãy thay đổi Portal qua Chiến dịch; không thể đổi tên, bảo mật hoặc tắt mạng khách trực tiếp ở đây.'},{status:400});
    }
  }
  return legacyPOST(req);
});
