import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed.ts' },
  // Image builds generate types offline. Only database commands require a URL.
  datasource: { url: process.env.DATABASE_URL },
});
