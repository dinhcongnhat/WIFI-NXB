import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { Client } = require('ssh2') as { Client: { prototype: any } };

const mocks = vi.hoisted(() => ({
  findSetting: vi.fn(),
  createSetting: vi.fn(),
  updateSetting: vi.fn(),
  siteRequest: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    systemSetting: {
      findUnique: mocks.findSetting,
      create: mocks.createSetting,
      update: mocks.updateSetting,
    },
  },
}));

vi.mock('@/lib/network/connections', () => ({
  resolveConnection: async () => ({ id: 'conn-1' }),
}));

vi.mock('@/lib/network/campaign-hotspot', () => ({
  hotspotClient: () => ({ siteRequest: mocks.siteRequest }),
  controllerRows: (res: any) => (Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : []),
}));

import { readManagedApAttendanceStations } from '@/lib/network/ap-ssh';
import { resetSharedCaches } from '@/lib/network/shared-cache-registry';
import { readRoomAttendancePresence } from '@/lib/attendance/live-presence';

const apMac = 'a4:f8:ff:32:b4:b7';
const ssid = 'WIFI PHÒNG HỌP';
const ed25519Hash = '6'.repeat(64);
const rsaHash = '0'.repeat(64);

describe('AP SSH host-key algorithm negotiation & live room presence', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetSharedCaches();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('recovers when ssh2 defaults to ed25519 on an AP pinned with its RSA host key, then caches the RSA family', async () => {
    mocks.findSetting.mockResolvedValue({ value: { version: 1, sha256: rsaHash } });
    mocks.updateSetting.mockResolvedValue({});

    const connectAlgorithms: Array<string[] | undefined> = [];
    const dump = {
      mac: apMac,
      vap_table: [
        {
          id: '6',
          name: 'rai1',
          bssid: 'a6:f8:ff:12:b4:b9',
          essid: ssid,
          up: true,
          state: 'RUN',
          sta_table: [{ mac: '92:0f:b0:f3:d2:d2', ip: '192.168.10.122', rssi: 35, signal: -61 }],
        },
      ],
    };
    const hostapdStatus =
      'state=ENABLED\nbss[0]=rai1\nbssid[0]=a6:f8:ff:12:b4:b9\nssid[0]=WIFI PH\\xc3\\x92NG H\\xe1\\xbb\\x8cP\n';
    const allSta =
      '92:0f:b0:f3:d2:d2\nflags=[AUTH][ASSOC][AUTHORIZED]\nsignal=-58\nconnected_time=120\n';

    vi.spyOn(Client.prototype, 'connect').mockImplementation(function (this: any, options: any) {
      const serverHostKey: string[] | undefined = options?.algorithms?.serverHostKey;
      connectAlgorithms.push(serverHostKey);
      const offeredHash =
        serverHostKey && serverHostKey.some((alg) => alg.includes('rsa')) ? rsaHash : ed25519Hash;
      queueMicrotask(() => {
        if (options.hostVerifier(offeredHash)) this.emit('ready');
        else this.emit('error', new Error('All configured authentication methods failed'));
      });
      return this;
    });
    vi.spyOn(Client.prototype, 'end').mockImplementation(function (this: any) {
      return this;
    });
    vi.spyOn(Client.prototype, 'destroy').mockImplementation(function (this: any) {
      return this;
    });
    vi.spyOn(Client.prototype, 'exec').mockImplementation(function (this: any, command: any, callback: any) {
      const ch: any = new EventEmitter();
      ch.stderr = new EventEmitter();
      ch.end = () =>
        queueMicrotask(() => {
          const payload =
            command === 'mca-dump'
              ? JSON.stringify(dump)
              : command.endsWith(' status')
                ? hostapdStatus
                : allSta;
          ch.emit('data', Buffer.from(payload));
          ch.emit('close', 0);
        });
      callback(undefined, ch);
      return this;
    });

    const controllerVaps = [
      {
        id: '6',
        wlanconf_id: '6ae9c775e730b18fb03b6ee0',
        bssid: 'a6:f8:ff:12:b4:b9',
        essid: ssid,
        is_guest: false,
      },
    ];

    const first = await readManagedApAttendanceStations({
      connectionId: 'conn-1',
      site: 'default',
      apMac,
      host: '192.168.0.28',
      username: 'itnxb',
      password: 'secret',
      requirePinned: true,
      deadlineMs: 6000,
      ssid,
      controllerVaps,
      gateway: true,
    });

    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      mac: '92:0f:b0:f3:d2:d2',
      ap_mac: apMac,
      essid: ssid,
      ip: '192.168.10.122',
      signal: -58,
      apControlVerified: true,
    });
    expect(connectAlgorithms.length).toBe(2);
    expect(connectAlgorithms[1]).toEqual(expect.arrayContaining(['rsa-sha2-256', 'ssh-rsa']));
    expect(mocks.updateSetting).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          value: expect.objectContaining({ sha256: rsaHash, keyFamily: 'rsa' }),
        }),
      }),
    );

    // Second call uses cached keyFamily immediately in ONE handshake (zero rejected handshakes)
    connectAlgorithms.length = 0;
    const second = await readManagedApAttendanceStations({
      connectionId: 'conn-1',
      site: 'default',
      apMac,
      host: '192.168.0.28',
      username: 'itnxb',
      password: 'secret',
      requirePinned: true,
      deadlineMs: 6000,
      ssid,
      controllerVaps,
      gateway: true,
    });
    expect(second).toHaveLength(1);
    expect(connectAlgorithms).toHaveLength(1);
    expect(connectAlgorithms[0]).toEqual(expect.arrayContaining(['rsa-sha2-256', 'ssh-rsa']));
  });

  it('still rejects an AP whose host keys do not match the pinned SHA-256 under any algorithm', async () => {
    mocks.findSetting.mockResolvedValue({ value: { version: 1, sha256: rsaHash } });
    vi.spyOn(Client.prototype, 'connect').mockImplementation(function (this: any, options: any) {
      queueMicrotask(() => {
        if (options.hostVerifier('f'.repeat(64))) this.emit('ready');
        else this.emit('error', new Error('Handshake failed'));
      });
      return this;
    });
    vi.spyOn(Client.prototype, 'end').mockImplementation(function (this: any) {
      return this;
    });
    vi.spyOn(Client.prototype, 'destroy').mockImplementation(function (this: any) {
      return this;
    });

    await expect(
      readManagedApAttendanceStations({
        connectionId: 'conn-1',
        site: 'default',
        apMac,
        host: '192.168.0.28',
        username: 'itnxb',
        password: 'secret',
        requirePinned: true,
        deadlineMs: 6000,
        ssid,
        controllerVaps: [],
        gateway: true,
      }),
    ).rejects.toThrow('Cannot authenticate managed AP');
  });

  it('preserves fresh Controller AP observations when direct AP SSH transiently fails, while dropping stale Controller rows', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    mocks.siteRequest.mockResolvedValue({
      data: [{ key: 'mgmt', x_ssh_username: 'itnxb', x_ssh_password: 'secret' }],
    });
    mocks.findSetting.mockResolvedValue(null); // Force SSH failure (unpinned)

    const devices = [
      {
        mac: apMac,
        name: 'PHÒNG HỌP T11 - 2',
        ip: '192.168.0.28',
        state: 1,
        status: 'online',
        last_seen: nowSec - 5,
        vap_table: [],
      },
    ];
    const clients = [
      {
        mac: '92:0f:b0:f3:d2:d2',
        ap_mac: apMac,
        essid: ssid,
        signal: -54,
        ip: '192.168.10.122',
        is_wired: false,
        last_seen: nowSec - 8,
      },
      {
        mac: 'aa:bb:cc:00:00:99',
        ap_mac: apMac,
        essid: ssid,
        signal: -75,
        ip: '192.168.10.199',
        is_wired: false,
        last_seen: nowSec - 180, // Stale (>60s) controller inform must NOT be kept
      },
    ];

    const presence = await readRoomAttendancePresence({
      site: 'default',
      ssid,
      targets: [apMac],
      devices,
      clients,
    });

    expect(presence.healthy).toBe(false);
    expect(presence.clients.map((c) => c.mac)).toEqual(['92:0f:b0:f3:d2:d2']);
    expect(presence.clients[0]).toMatchObject({
      mac: '92:0f:b0:f3:d2:d2',
      apMac,
      ssid,
      rssi: -54,
    });
  });
});
