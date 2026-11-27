#!/usr/bin/env node
'use strict';
/*
 * Point the five workflow exports at your own ASTROHEALTH backend.
 *
 *   node scripts/set-backend-url.js http://127.0.0.1:4000
 *   node scripts/set-backend-url.js https://api.example.com
 *
 * The exports call http://host.docker.internal:4000 (n8n in Docker, backend on the host machine).
 * Rewritten copies are written to workflows.configured/ (git-ignored); the files in workflows/ are never modified.
 * Only the backend base URL is replaced. Credentials, webhooks and node logic are not touched.
 */
const fs = require('fs');
const path = require('path');

const DEFAULT_BASE = 'http://host.docker.internal:4000';
const target = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!target) { console.error('Usage: node scripts/set-backend-url.js <backend-base-url>'); process.exit(1); }

let base;
try {
  const u = new URL(target);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('protocol');
  base = u.origin + u.pathname.replace(/\/+$/, '');
} catch {
  console.error('Not a valid http(s) URL: ' + target);
  process.exit(1);
}

const srcDir = path.resolve(__dirname, '..', 'workflows');
const outDir = path.resolve(__dirname, '..', 'workflows.configured');
fs.mkdirSync(outDir, { recursive: true });

let total = 0;
for (const file of fs.readdirSync(srcDir).filter((f) => f.endsWith('.json')).sort()) {
  const text = fs.readFileSync(path.join(srcDir, file), 'utf8');
  JSON.parse(text); // fail early on a broken export
  const count = text.split(DEFAULT_BASE).length - 1;
  const out = text.split(DEFAULT_BASE).join(base);
  JSON.parse(out);
  fs.writeFileSync(path.join(outDir, file), out);
  total += count;
  console.log(file + ': ' + count + ' URL(s) -> ' + base);
}
console.log('\nDone. ' + total + ' replacement(s) written to ' + path.relative(process.cwd(), outDir));
console.log('Import the files from that folder into n8n.');
