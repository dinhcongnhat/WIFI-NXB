export const dynamic = 'force-dynamic';
import { getIdentity, withPermission } from '@/lib/api-access';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

async function handleGET(req: NextRequest) {
  try {
    const actor = await getIdentity(req);
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get('search') || '').slice(0, 100);
    // Bounded, NaN-safe pagination (F-04 / F-6f3f6c44d1).
    const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get('limit') || '50', 10) || 50));

    const where = search
      ? {
          OR: [
            { mac: { contains: search } },
            { phone: { contains: search } },
            { ip: { contains: search } },
          ],
        }
      : {};

    const [users, total] = await Promise.all([
      prisma.wifiUser.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.wifiUser.count({ where }),
    ]);

    await prisma.auditLog.create({
      data: {
        actorId: actor.id,
        actorName: actor.username,
        action: 'users.list',
        after: { page, limit, returned: users.length, hasSearch: Boolean(search) },
        status: 'verified',
      },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      data: users,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('Users API error:', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}

// Guest PII directory (phone/MAC/IP) is strictly Superadmin-only (F-04).
export const GET = withPermission('admin', handleGET);
