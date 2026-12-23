import { defineConfig } from 'vitest/config';
import path from 'node:path';
export default defineConfig({resolve:{alias:{'@':path.resolve(import.meta.dirname,'src')}},test:{environment:'node',env:{JWT_SECRET:'vitest-only-signing-secret-not-for-deployment-2026',UNIFI_CAMPAIGN_SHARE_MS:'0',REQUEST_RATE_LIMIT_ENABLED:'false',
  // Prisma loads the production .env into the test process; pin deployment-only network settings empty.
  NETWORK_EGRESS_ALLOWLIST:'',HOTSPOT_GATEWAY_NETWORKS:'',HOTSPOT_GATEWAY_ROUTER:'',ADMIN_IDLE_TIMEOUT_ENABLED:'',ADMIN_PERSISTENT_SESSION_ENABLED:'',ADMIN_REFRESH_TTL_SECONDS:''},include:['tests/**/*.test.ts'],setupFiles:['tests/setup/reset-shared-caches.ts'],exclude:['tests/e2e/**']}});
