import { defineConfig } from 'vitest/config';
import path from 'node:path';
export default defineConfig({resolve:{alias:{'@':path.resolve(__dirname,'src')}},test:{environment:'node',env:{JWT_SECRET:'vitest-only-signing-secret-not-for-deployment-2026',UNIFI_CAMPAIGN_SHARE_MS:'0',REQUEST_RATE_LIMIT_ENABLED:'false'},include:['tests/**/*.test.ts'],setupFiles:['tests/setup/reset-shared-caches.ts'],exclude:['tests/e2e/**']}});
