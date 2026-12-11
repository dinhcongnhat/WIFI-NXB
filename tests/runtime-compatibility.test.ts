import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const mocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('@/lib/minio', () => ({
  BUCKET: 'test', s3Client: { send: mocks.send },
  HeadObjectCommand: class { constructor(public input: unknown) {} },
  GetObjectCommand: class { constructor(public input: unknown) {} },
  isSafeMediaKey: (key: string) => key.startsWith('images/'),
}));
vi.mock('@/lib/api-access', () => ({ getIdentity: vi.fn().mockRejectedValue(new Error('unauth')) }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    template: { findMany: vi.fn().mockResolvedValue([{ layoutJson: { bg: '/api/media/images/a.png' }, thumbnail: null, publishedRevision: null }]) },
    campaign: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));
import { HEAD } from '@/app/api/media/[...key]/route';
beforeEach(() => { vi.resetAllMocks(); });
it('resolves asynchronous catch-all route params before reading a media key', async () => {
  mocks.send.mockResolvedValue({ ContentType: 'image/png', ContentLength: 12 });
  const response = await HEAD(new NextRequest('http://localhost/api/media/images/a.png'), {
    params: Promise.resolve({ key: ['images', 'a.png'] }),
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('content-length')).toBe('12');
  expect(mocks.send.mock.calls[0][0].input.Key).toBe('images/a.png');
});
it('keeps Vitest mocks active for dynamic imports on the supported Node runtime', async () => {
  const { s3Client } = await import('@/lib/minio');
  expect(s3Client.send).toBe(mocks.send);
});
