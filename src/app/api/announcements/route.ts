import { withPermission } from '@/lib/api-access';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getIdentity } from '@/lib/api-access';

export const dynamic = 'force-dynamic';

/**
 * GET /api/announcements
 * Returns the latest announcement and current version.
 */
async function handleGET() {
  try {
    const latest = await prisma.announcement.findFirst({
      orderBy: { version: 'desc' },
    });

    const count = await prisma.announcement.count();

    return NextResponse.json({
      success: true,
      data: {
        currentVersion: latest?.version || 0,
        totalAnnouncements: count,
        latest: latest || null,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Lỗi tải thông báo' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/announcements
 *
 * Actions:
 *   - "create": Create a new announcement (increments version)
 *   - "reset-wifi": Create announcement + clear all MikroTik active sessions/cookies
 *                   This forces all clients to re-authenticate through the portal.
 */
async function handlePOST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, title, message } = body as {
      action?: string;
      title?: string;
      message?: string;
    };

    if (action === 'create' || action === 'reset-wifi') {
      const identity = await getIdentity(req);
      // Reset WiFi disconnects every gateway user: Superadmin only, whatever withPermission inferred.
      if (action === 'reset-wifi' && identity.role !== 'SUPERADMIN') {
        return NextResponse.json({ success: false, error: 'Tài khoản không có quyền thực hiện thao tác này.' }, { status: 403 });
      }
      if (!title) {
        return NextResponse.json(
          { success: false, error: 'Tiêu đề thông báo không được để trống' },
          { status: 400 }
        );
      }

      // Create the announcement
      const announcement = await prisma.announcement.create({
        data: {
          title,
          message: message || null,
          createdBy: identity.username,
        },
      });

      const result: Record<string, unknown> = {
        success: true,
        announcement,
      };

      // Reset WiFi: revoke every gateway login per campaign (ledger + router) and kick
      // the devices so the portal shows again. Never bounce router interfaces: the
      // first hotspot record is the legacy server on the LAN bridge.
      if (action === 'reset-wifi') {
        try {
          const [{ resetGatewayCampaign }, { isGatewaySsid }] = await Promise.all([
            import('@/lib/network/hotspot-gateway-sessions'),
            import('@/lib/network/hotspot-gateway'),
          ]);
          const campaigns = (await prisma.campaign.findMany({ where: { active: true }, select: { id: true, ssid: true } })).filter(c => isGatewaySsid(c.ssid));
          let revoked = 0, failed = 0;
          for (const campaign of campaigns) {
            const r = await resetGatewayCampaign(campaign.id, { forceReauth: true });
            revoked += r.revoked; failed += r.failed;
          }
          result.mikrotikReset = { campaigns: campaigns.length, revoked, failed };
          console.log(`[announcements] Reset WiFi completed. Version=${announcement.version}, campaigns=${campaigns.length}, revoked=${revoked}, failed=${failed}`);
        } catch (mikrotikError) {
          console.error('[announcements] MikroTik reset error:', mikrotikError);
          result.mikrotikReset = { error: mikrotikError instanceof Error ? mikrotikError.message : 'MikroTik reset failed' };
        }
      }

      return NextResponse.json(result);
    }

    if (action === 'list') {
      const announcements = await prisma.announcement.findMany({
        orderBy: { version: 'desc' },
        take: 50,
      });

      return NextResponse.json({ success: true, data: announcements });
    }

    return NextResponse.json(
      { success: false, error: 'Action không hợp lệ. Sử dụng: create, reset-wifi, list' },
      { status: 400 }
    );
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Lỗi xử lý thông báo' },
      { status: 500 }
    );
  }
}

export const GET = withPermission('read', handleGET);

export const POST = withPermission('operate', handlePOST);
