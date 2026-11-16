import { defineConfig } from 'vitest/config';
import path from 'node:path';
export default defineConfig({resolve:{alias:{'@':path.resolve(__dirname,'src')}},test:{environment:'node',env:{JWT_SECRET:'vitest-only-signing-secret-not-for-deployment-2026'},include:['tests/**/*.test.ts'],exclude:['tests/e2e/**']}});
