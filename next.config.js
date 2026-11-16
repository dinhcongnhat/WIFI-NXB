/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  async headers() { return [{source:'/portal-video/:path*',headers:[{key:'Cache-Control',value:'public, max-age=31536000, immutable'}]}]; },
  images: {
    remotePatterns: [
      {
        protocol: 'http',
        hostname: '**',
      },
      {
        protocol: 'https',
        hostname: '**',
      },
    ],
  },
  webpack(config, { isServer }) {
    if (isServer) config.externals.push('ssh2');
    return config;
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '1024mb',
    },
    cpus: 2,
  },
};

module.exports = nextConfig;
