import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const m = vi.hoisted(() => ({ identity: { id: 'a', username: 'u', role: 'OPERATOR', permissions: {} as Record<string, string> }, deleteFiles: vi.fn(), createFolder: vi.fn() }));
vi.mock('@/lib/api-access', () => {
  class AccessError extends Error { constructor(public status: number, message: string) { super(message); } }
  return {
    AccessError,
    getIdentity: async () => m.identity,
    withPermission: (_level: string, handler: any) => async (req: any) => {
      try { return await handler(req); } catch (error: any) { if (error instanceof AccessError) return new Response(null, { status: error.status }); throw error; }
    },
  };
});
vi.mock('@/lib/auth', () => ({ authenticateRequest: () => ({ id: 'a' }) }));
vi.mock('@/lib/minio', () => ({ listUploadedFiles: vi.fn(), uploadFile: vi.fn(), deleteFiles: m.deleteFiles, isSafeMediaKey: () => true }));
vi.mock('@/lib/prisma', () => ({ prisma: { template: { findMany: async () => [] }, templateRevision: { findMany: async () => [] } } }));
vi.mock('@/lib/media-folders', () => ({ getMediaFoldersConfig: vi.fn(), resolveFileFolderId: vi.fn(), createMediaFolder: m.createFolder, renameMediaFolder: vi.fn(), deleteMediaFolder: vi.fn(), assignMediaToFolder: vi.fn(), isValidFolderId: vi.fn() }));
import { DELETE, PUT } from '@/app/api/upload/route';
const req = (method: string, body: unknown) => new NextRequest('https://app.test/api/upload', { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
beforeEach(() => {
  vi.clearAllMocks();
  m.deleteFiles.mockResolvedValue(undefined);
  m.createFolder.mockResolvedValue({ folder: { id: 'f' }, config: { folders: [] } });
});

it('F-2d9d7705d0: template/campaign editors cannot delete or reorganise the media library', async () => {
  m.identity.permissions = { templates: 'edit', campaigns: 'edit', media: 'view' };
  expect((await DELETE(req('DELETE', { keys: ['images/a.png'] }))).status).toBe(403);
  expect((await PUT(req('PUT', { action: 'create_folder', name: 'x' }))).status).toBe(403);
  expect(m.deleteFiles).not.toHaveBeenCalled();
  expect(m.createFolder).not.toHaveBeenCalled();
});

it('media editors keep delete and folder management', async () => {
  m.identity.permissions = { media: 'edit' };
  expect((await DELETE(req('DELETE', { keys: ['images/a.png'] }))).status).toBe(200);
  expect((await PUT(req('PUT', { action: 'create_folder', name: 'x' }))).status).toBe(200);
  expect(m.deleteFiles).toHaveBeenCalledWith(['images/a.png']);
});
