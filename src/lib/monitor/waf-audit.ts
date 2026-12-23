import { open, stat } from 'node:fs/promises';
import { prisma } from '@/lib/prisma';
import { fingerprint } from './core';
import { persistLog } from './logs';

export interface WafAlertEntry {
  transactionId: string;
  occurredAt: string;
  sourceIp: string;
  device: string;
  alertName: string;
  alertType: string;
  severity: string;
  uri: string;
  ruleIds: string[];
  blocked: boolean;
}

interface WafCheckpoint {
  inode: string;
  offset: number;
  prefix: string;
  generation: string;
}

const MAX_READ = 2 * 1024 * 1024;
const MAX_ALERTS_PER_RUN = 500;
const SEVERITY_MAP: Record<string, string> = {
  emergency: 'emerg',
  alert: 'alert',
  critical: 'crit',
  error: 'error',
  warning: 'warning',
  notice: 'notice',
  info: 'info',
};

function parseCorazaTimestamp(raw: string): string {
  // Format: [2026/12/12 15:10:20]
  const m = /^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/.exec(raw.trim());
  if (!m) return new Date().toISOString();
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
  return Number.isNaN(Date.parse(iso)) ? new Date().toISOString() : iso;
}

function firstQuoted(line: string, key: string): string {
  const m = new RegExp(`\\[${key}\\s+"([^"]*)"\\]`).exec(line);
  return m ? m[1] : '';
}

function allQuoted(line: string, key: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`\\[${key}\\s+"([^"]*)"\\]`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1]);
  return out;
}

/**
 * Parses Coraza Serial Audit Log transactions (--<id>-A-- ... --<id>-Z--)
 * into TCVN 14423:2026 4.8.2.1a 6-field alert entries:
 * alertName, device, severity, sourceIp, alertType, occurredAt.
 */
export function parseCorazaAuditChunk(raw: string): { alerts: WafAlertEntry[]; consumedChars: number } {
  const alerts: WafAlertEntry[] = [];
  const txRe = /--([A-Za-z0-9_-]+)-A--([\s\S]*?)--\1-Z--/g;
  let consumedChars = 0;
  let m: RegExpExecArray | null;

  while ((m = txRe.exec(raw))) {
    consumedChars = m.index + m[0].length;
    const txId = m[1];
    const body = m[2];
    const partA = body.split(`--${txId}-B--`)[0] || '';
    const partB = (body.split(`--${txId}-B--`)[1] || '').split(`--${txId}-H--`)[0] || '';
    const partH = (body.split(`--${txId}-H--`)[1] || '').trim();
    if (!partH) continue;

    const aMatch = /\[([^\]]+)\]\s+\S+\s+(\S+)/.exec(partA);
    const occurredAt = aMatch ? parseCorazaTimestamp(aMatch[1]) : new Date().toISOString();
    const fallbackIp = aMatch ? aMatch[2] : 'unknown';

    const reqLine = partB.trim().split(/\r?\n/)[0] || '';
    const reqUri = reqLine.split(/\s+/)[1] || '';

    const hLines = partH.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const ruleIds: string[] = [];
    const tags = new Set<string>();
    let sourceIp = fallbackIp;
    let alertName = '';
    let severity = 'warning';
    let blocked = false;
    let uri = reqUri;

    for (const line of hLines) {
      const clientMatch = /\[client\s+"([^"]+)"\]/.exec(line);
      if (clientMatch?.[1]) sourceIp = clientMatch[1];
      if (/Access denied/i.test(line)) blocked = true;
      const id = firstQuoted(line, 'id');
      if (id) ruleIds.push(id);
      const msg = firstQuoted(line, 'msg');
      if (msg && (!alertName || /Access denied/i.test(line))) alertName = msg;
      const sev = firstQuoted(line, 'severity').toLowerCase();
      if (sev && SEVERITY_MAP[sev]) severity = SEVERITY_MAP[sev];
      const lineUri = firstQuoted(line, 'uri');
      if (lineUri) uri = lineUri;
      for (const t of allQuoted(line, 'tag')) {
        if (t.startsWith('attack-') || t === 'anomaly-evaluation' || t.startsWith('OWASP_CRS/')) tags.add(t);
      }
    }
    if (blocked && severity === 'warning') severity = 'crit';
    const attackTag = Array.from(tags).find(t => t.startsWith('attack-')) || Array.from(tags)[0] || 'waf-rule';

    alerts.push({
      transactionId: txId,
      occurredAt,
      sourceIp: sourceIp.slice(0, 64),
      device: 'Coraza WAF (wifi.nxbctqg.net)',
      alertName: (alertName || 'Coraza WAF Alert').slice(0, 200),
      alertType: attackTag.slice(0, 80),
      severity,
      uri: uri.split('?')[0].slice(0, 200),
      ruleIds: ruleIds.slice(0, 12),
      blocked,
    });
  }

  return { alerts, consumedChars };
}

export async function tailWafAudit(path = process.env.MONITOR_WAF_AUDIT_LOG || '/caddy-data/waf-audit.log') {
  let info;
  try {
    info = await stat(path);
  } catch (e: any) {
    if (e?.code === 'ENOENT') return { available: false, alerts: 0 };
    throw e;
  }

  const inode = `${info.dev}:${info.ino}`;
  const key = `waf-audit:${inode}`;
  const handle = await open(path, 'r');
  let ingested = 0;

  try {
    const head = Buffer.alloc(Math.min(128, info.size));
    if (head.length) await handle.read(head, 0, head.length, 0);
    const saved = await prisma.monitoringCheckpoint.findUnique({ where: { key } });
    let cp = saved?.value as unknown as WafCheckpoint | undefined;
    const prefixLen = cp ? Math.min(cp.offset, 128) : head.length;
    const prefix = fingerprint(head.subarray(0, prefixLen).toString('base64'));

    if (!cp || info.size < cp.offset || (cp.offset > 0 && cp.prefix !== prefix)) {
      cp = {
        inode,
        offset: 0,
        prefix: '',
        generation: fingerprint({ inode, birth: info.birthtimeMs, changed: info.ctimeMs }),
      };
      await prisma.monitoringCheckpoint.upsert({ where: { key }, create: { key, value: { ...cp } }, update: { value: { ...cp } } });
    }

    const remaining = info.size - cp.offset;
    if (remaining <= 0) return { available: true, alerts: 0 };

    const buffer = Buffer.alloc(Math.min(remaining, MAX_READ));
    await handle.read(buffer, 0, buffer.length, cp.offset);
    const chunk = buffer.toString('utf8');
    const { alerts, consumedChars } = parseCorazaAuditChunk(chunk);

    for (const alert of alerts.slice(0, MAX_ALERTS_PER_RUN)) {
      await persistLog({
        source: 'waf',
        severity: alert.severity,
        occurredAt: alert.occurredAt,
        deviceId: alert.sourceIp,
        message: `[WAF ${alert.blocked ? 'BLOCK' : 'ALERT'}] ${alert.alertName} (${alert.alertType}) from ${alert.sourceIp} on ${alert.uri || '/'}`,
        fingerprint: fingerprint({ source: 'waf', tx: alert.transactionId, at: alert.occurredAt }),
        metadata: {
          alertName: alert.alertName,
          device: alert.device,
          severity: alert.severity,
          sourceIp: alert.sourceIp,
          alertType: alert.alertType,
          occurredAt: alert.occurredAt,
          uri: alert.uri,
          ruleIds: alert.ruleIds,
          blocked: alert.blocked,
          transactionId: alert.transactionId,
        },
      }).catch(() => {});
      ingested += 1;
    }

    const consumedBytes = consumedChars > 0 ? Buffer.byteLength(chunk.slice(0, consumedChars), 'utf8') : 0;
    if (consumedBytes > 0) {
      cp.offset += consumedBytes;
      cp.prefix = fingerprint(head.subarray(0, Math.min(cp.offset, 128)).toString('base64'));
      await prisma.monitoringCheckpoint.upsert({ where: { key }, create: { key, value: { ...cp } }, update: { value: { ...cp } } });
    } else if (buffer.length === MAX_READ) {
      cp.offset += buffer.length;
      await prisma.monitoringCheckpoint.upsert({ where: { key }, create: { key, value: { ...cp } }, update: { value: { ...cp } } });
    }
  } finally {
    await handle.close();
  }

  return { available: true, alerts: ingested };
}

