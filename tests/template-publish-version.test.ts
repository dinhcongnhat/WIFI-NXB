import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { PUT } from '../src/app/api/templates/[id]/route';

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), updateMany: vi.fn(), create: vi.fn(),
}));
vi.mock('@/lib/api-access', () => ({ withPermission: (_level: string, handler: unknown) => handler }));
vi.mock('@/lib/auth', () => ({ authenticateRequest: () => ({id:'author'}) }));
vi.mock('@/lib/prisma', () => {
  const tx = { template: mocks, templateRevision: {create: mocks.create} };
  return { prisma: {...tx, $transaction: (run: (client: typeof tx) => unknown) => run(tx)} };
});

function publish(body: Record<string, unknown>) {
  return PUT(new NextRequest('https://example.test/api/templates/demo', {
    method: 'PUT', body: JSON.stringify({...body, status:'published'}),
    headers: {'Content-Type':'application/json'},
  }), {params:Promise.resolve({id:'demo'})});
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findUnique.mockResolvedValue({ id:'demo', draftVersion: 7 });
});

it('requires a version for a layout change even when publishing at the same time', async () => {
  const res = await publish({layoutJson: {type:'page', children:[]}});
  expect(res.status).toBe(400);
  expect((await res.json()).error).toContain('expectedVersion');
  expect(mocks.updateMany).not.toHaveBeenCalled();
});

it('rejects stale status-only publishing without taking a snapshot of a newer draft', async () => {
  const res = await publish({expectedVersion:6});
  expect(res.status).toBe(409);
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.updateMany).not.toHaveBeenCalled();
});

it('publishes only the revision returned by the save, even when another edit lands immediately', async () => {
  mocks.findUnique.mockResolvedValueOnce({id:'demo', draftVersion:7})
    .mockResolvedValueOnce({id:'demo', draftVersion:7})
    .mockResolvedValue({id:'demo', draftVersion:9});
  mocks.updateMany.mockResolvedValue({count:1});
  mocks.findUniqueOrThrow.mockResolvedValueOnce({id:'demo', draftVersion:8})
    .mockResolvedValue({id:'demo', draftVersion:9});
  expect((await publish({expectedVersion:7, name:'My layout'})).status).toBe(409);
  expect(mocks.findUniqueOrThrow).toHaveBeenCalledTimes(1);
  expect(mocks.create).not.toHaveBeenCalled();
});
