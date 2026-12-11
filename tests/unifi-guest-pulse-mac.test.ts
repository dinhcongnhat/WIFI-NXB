import { describe, expect, it, vi } from 'vitest';
const store = vi.hoisted(() => new Map<string, any>());
vi.mock('@/lib/prisma', () => ({ prisma: { systemSetting: { findUnique: async ({ where }: any) => store.has(where.key) ? { key: where.key, value: store.get(where.key) } : null } } }));
import { ownedGuestPulseBlocking } from '@/lib/network/unifi-guest-pulse';
describe('guest pulse MAC normalization (audit F-2e59a95691)', () => {
  it('finds an active block whatever MAC spelling the caller uses', async () => {
    store.set('campaignHotspot:reconnectPulse:conn:default:aa:bb:cc:dd:ee:ff', { version: 1, opId: 'o', connectionId: 'conn', site: 'default', mac: 'aa:bb:cc:dd:ee:ff', generation: 'g', status: 'blocking', releaseAt: Date.now() + 1000, completed: false });
    expect(await ownedGuestPulseBlocking({ connectionId: 'conn', site: 'default', mac: 'AA-BB-CC-DD-EE-FF' })).toBe(true);
  });
});
