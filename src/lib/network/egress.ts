import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { AccessError } from '@/lib/api-access';

/** Host-local and internal infrastructure service ports that a network device connection must never target (F-03 / F-07). */
const BLOCKED_SERVICE_PORTS = new Set([
  22, 23, 25, 53, 111, 135, 139, 445, 873,
  2019, 3000, 3001, 3306, 5432, 6379,
  8445, 8446, 8728, 9000, 9001, 9444, 10051, 11211, 27017,
]);

function ipv4ToInt(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const octets = m.slice(1).map(Number);
  if (octets.some((n) => n < 0 || n > 255)) return null;
  return (((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0);
}

function ipInCidrV4(ip: string, cidr: string): boolean {
  const [net, prefixRaw] = cidr.split('/');
  const ipNum = ipv4ToInt(ip);
  const netNum = ipv4ToInt(net);
  if (ipNum === null || netNum === null) return false;
  const prefix = prefixRaw === undefined ? 32 : Number(prefixRaw);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  if (prefix === 0) return true;
  const mask = (~0 << (32 - prefix)) >>> 0;
  return (ipNum & mask) === (netNum & mask);
}

export function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;
  if (ip.startsWith('::ffff:')) return true;
  const v4 = ipv4ToInt(ip);
  if (v4 !== null) {
    const first = (v4 >>> 24) & 255;
    const second = (v4 >>> 16) & 255;
    if (first === 0) return true; // 0.0.0.0/8 unspecified
    if (first === 127) return true; // 127.0.0.0/8 loopback
    if (first === 169 && second === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (first >= 224) return true; // multicast / reserved / broadcast
    return false;
  }
  if (ip === '::' || ip === '::1' || ip === '0:0:0:0:0:0:0:1' || ip === '0:0:0:0:0:0:0:0') return true;
  if (/^fe[89ab][0-9a-f]:/.test(ip)) return true; // link-local fe80::/10
  if (/^ff[0-9a-f]{2}:/.test(ip)) return true; // multicast ff00::/8
  return false;
}

export function isBlockedHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host === 'metadata.google.internal' || host === 'metadata') return true;
  if (isIP(host) || host.startsWith('::ffff:')) return isBlockedIp(host);
  return false;
}

function parseAllowlist(env: Record<string, string | undefined>): string[] {
  const raw = env.NETWORK_EGRESS_ALLOWLIST || '';
  return raw.split(',').map((entry) => entry.trim().toLowerCase()).filter(Boolean);
}

function matchesAllowlist(hostOrIp: string, allowlist: string[]): boolean {
  if (!allowlist.length) return true;
  const candidate = hostOrIp.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  for (const entry of allowlist) {
    if (entry === candidate) return true;
    if (entry.includes('/') && isIP(candidate) === 4 && ipInCidrV4(candidate, entry)) return true;
    if (isIP(entry) === 4 && isIP(candidate) === 4 && entry === candidate) return true;
  }
  return false;
}

/** Synchronous syntax, port, denylist, and static allowlist check for a network device URL. */
export function assertSafeDeviceUrl(input: string, env: Record<string, string | undefined> = process.env): URL {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new AccessError(400, 'Địa chỉ phải có giao thức http:// hoặc https://.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new AccessError(400, 'Chỉ hỗ trợ giao thức http:// hoặc https://.');
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || isBlockedHostname(host)) {
    throw new AccessError(400, 'Địa chỉ kết nối không được trỏ tới máy chủ cục bộ, loopback hoặc link-local/metadata.');
  }
  const port = url.port ? Number(url.port) : (url.protocol === 'https:' ? 443 : 80);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || BLOCKED_SERVICE_PORTS.has(port)) {
    throw new AccessError(400, 'Cổng kết nối thiết bị không được phép.');
  }
  const allowlist = parseAllowlist(env);
  if (allowlist.length && isIP(host) && !matchesAllowlist(host, allowlist)) {
    throw new AccessError(400, 'Địa chỉ thiết bị không nằm trong danh sách mạng quản trị được phép.');
  }
  return url;
}

/** Async DNS-verified SSRF check: resolves hostnames and checks EVERY resolved IP against denylist & allowlist (F-03 / F-07). */
export async function assertSafeDeviceTarget(input: string, env: Record<string, string | undefined> = process.env): Promise<{ url: URL; addresses: string[] }> {
  const url = assertSafeDeviceUrl(input, env);
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const allowlist = parseAllowlist(env);
  if (isIP(host)) {
    if (isBlockedIp(host)) {
      throw new AccessError(400, 'Địa chỉ kết nối không được trỏ tới máy chủ cục bộ, loopback hoặc link-local/metadata.');
    }
    if (allowlist.length && !matchesAllowlist(host, allowlist)) {
      throw new AccessError(400, 'Địa chỉ thiết bị không nằm trong danh sách mạng quản trị được phép.');
    }
    return { url, addresses: [host] };
  }
  let records: { address: string; family: number }[];
  try {
    records = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new AccessError(400, 'Không thể phân giải tên miền thiết bị mạng.');
  }
  if (!records.length) {
    throw new AccessError(400, 'Không thể phân giải tên miền thiết bị mạng.');
  }
  const addresses = records.map((r) => r.address);
  for (const addr of addresses) {
    if (isBlockedIp(addr)) {
      throw new AccessError(400, 'Tên miền thiết bị phân giải tới địa chỉ cục bộ/không được phép.');
    }
    if (allowlist.length && !matchesAllowlist(addr, allowlist) && !matchesAllowlist(host, allowlist)) {
      throw new AccessError(400, 'Địa chỉ thiết bị không nằm trong danh sách mạng quản trị được phép.');
    }
  }
  return { url, addresses };
}

