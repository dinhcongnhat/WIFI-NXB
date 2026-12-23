#!/usr/bin/env node
// Minimal `npm run <script> [-- args]` for the runtime image.
// npm itself is not shipped there: its bundled tar/glob/minimatch carry CVEs and the container
// only ever uses npm to start package.json scripts (deploy-app-container.sh, Dockerfile CMD).
// Like npm: runs the script with `sh -c` from /app, node_modules/.bin on PATH, forwards signals.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [cmd, name, ...rest] = process.argv.slice(2);
if ((cmd !== 'run' && cmd !== 'run-script') || !name) {
  console.error("npm (runtime shim): only 'npm run <script>' is available in this image");
  process.exit(1);
}
const scripts = JSON.parse(readFileSync('/app/package.json', 'utf8')).scripts ?? {};
if (!(name in scripts)) {
  console.error(`npm (runtime shim): missing script: ${name}`);
  process.exit(1);
}
const args = rest[0] === '--' ? rest.slice(1) : rest;
const child = spawn('sh', ['-c', `${scripts[name]} "$@"`, 'sh', ...args], {
  cwd: '/app',
  stdio: 'inherit',
  env: { ...process.env, PATH: `/app/node_modules/.bin:${process.env.PATH}`, npm_lifecycle_event: name },
});
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => child.kill(sig));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
