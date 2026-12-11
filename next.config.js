/** @type {import('next').NextConfig} */
const BASE_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self' about:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; upgrade-insecure-requests";
const COMMON_SECURITY_HEADERS = [
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains; preload' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
];
const ADMIN_SECURITY_HEADERS = [
  ...COMMON_SECURITY_HEADERS,
  { key: 'Content-Security-Policy', value: `${BASE_CSP}; form-action 'self'` },
];
// Captive portal form POSTs to /api/connect which 302-redirects guests to campaign URLs (e.g. https://stbook.vn).
const PORTAL_CSP_HEADERS = [
  { key: 'Content-Security-Policy', value: `${BASE_CSP}; form-action 'self' https: http:` },
];

const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  poweredByHeader: false,
  async headers() {
    return [
      { source: '/:path*', headers: ADMIN_SECURITY_HEADERS },
      { source: '/portal/:path*', headers: PORTAL_CSP_HEADERS },
      { source: '/wifi/:path*', headers: PORTAL_CSP_HEADERS },
      { source: '/api/connect/:path*', headers: PORTAL_CSP_HEADERS },
      { source: '/portal-video/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
    ];
  },
  images: {
    // Only local static/portal media is optimized; never fetch remote URLs (blocks /_next/image SSRF).
    remotePatterns: [],
    localPatterns: [
      { pathname: '/logo.png', search: '' },
      { pathname: '/login/**', search: '' },
      { pathname: '/icons/**', search: '' },
      { pathname: '/device-icons/**', search: '' },
      { pathname: '/portal-presets/**', search: '' },
      { pathname: '/nxb-templates/**', search: '' },
      { pathname: '/api/media/images/**', search: '' },
    ],
  },
  webpack(config, { isServer }) {
    if (isServer) config.externals.push('ssh2');
    return config;
  },
  experimental: {
    proxyClientMaxBodySize: '55mb',
    serverActions: {
      bodySizeLimit: '10mb',
    },
    cpus: 2,
  },
};

module.exports = nextConfig;
