import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withPermission } from '@/lib/api-access';

export const dynamic = 'force-dynamic';

export const GET = withPermission('admin', async (req: NextRequest) => {
  const q = req.nextUrl.searchParams;
  const page = Math.max(1, parseInt(q.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(10, parseInt(q.get('pageSize') || '30', 10) || 30));
  const search = (q.get('search') || '').trim().slice(0, 200);
  const status = (q.get('status') || '').trim();
  const action = (q.get('action') || '').trim();

  const where: Prisma.AuditLogWhereInput = {
    ...(status ? { status } : {}),
    ...(action ? { action: { contains: action, mode: 'insensitive' } } : {}),
    ...(search
      ? {
          OR: [
            { action: { contains: search, mode: 'insensitive' } },
            { actorName: { contains: search, mode: 'insensitive' } },
            { deviceId: { contains: search, mode: 'insensitive' } },
            { error: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return NextResponse.json(
    {
      success: true,
      data: rows,
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
});

