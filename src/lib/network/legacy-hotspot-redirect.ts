/** Only deployment configuration may select a MikroTik login origin. */
function configuredLoginOrigins(): Set<string> {
  const origins = new Set<string>();
  for (const raw of [process.env.MIKROTIK_HOST, process.env.MIKROTIK_IP, process.env.HOTSPOT_DNS_NAME, process.env.MIKROTIK_HOTSPOT_DNS_NAME]) {
    if (!raw?.trim()) continue;
    try {
      const explicitScheme = /^https?:\/\//i.test(raw.trim());
      const parsed = new URL(explicitScheme ? raw.trim() : `http://${raw.trim()}`);
      if (parsed.username || parsed.password || !['http:', 'https:'].includes(parsed.protocol)) continue;
      origins.add(parsed.origin);
      if (!explicitScheme && !parsed.port) origins.add(`https://${parsed.host}`);
    } catch { /* Invalid configuration cannot authorize a request-supplied origin. */ }
  }
  return origins;
}

async function trustedLoginOrigin(origin: string): Promise<boolean> {
  if (configuredLoginOrigins().has(origin)) return true;
  try {
    // Read only server-owned metadata, without decrypting router credentials.
    const { prisma } = await import('@/lib/prisma');
    const routers = await prisma.networkConnection.findMany({ where: { provider: 'MIKROTIK', isDefault: true }, select: { baseUrl: true } });
    if (routers.length !== 1) return false;
    const router = new URL(routers[0].baseUrl);
    if (router.username || router.password || !['http:', 'https:'].includes(router.protocol)) return false;
    // Router management ports (for example 8728/8729) are not hotspot login
    // services. Custom hotspot ports require an explicit deployment origin.
    return [`http://${router.hostname}`, `https://${router.hostname}`].includes(origin);
  } catch { return false; }
}

export async function buildLegacyHotspotLoginRedirect(raw: string, destination: string, mac?: string): Promise<string | null> {
  if (!/^https?:\/\//i.test(raw)) return null;
  try {
    const login = new URL(raw);
    if (login.username || login.password || login.hash || !['/login', '/login/'].includes(login.pathname) || !(await trustedLoginOrigin(login.origin))) return null;
    login.searchParams.set('dst', destination);
    if (mac) login.searchParams.set('username', `T-${mac.trim().toUpperCase()}`);
    return login.toString();
  } catch { return null; }
}
