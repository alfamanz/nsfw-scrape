#!/usr/bin/env node
// Repo self-containment check — run before committing.
// Fails if any tracked file imports something outside the repository,
// or if a tracked file is missing, or if a scraper module fails to load.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').map(s => s.trim()).filter(Boolean);

let failures = 0;
const fail = (msg) => { console.error('✗ ' + msg); failures++; };

// 1. every tracked file must exist on disk
for (const rel of tracked) {
  if (!fs.existsSync(path.join(ROOT, rel))) fail(`tracked file missing: ${rel}`);
}

// 2. every relative import in tracked JS/MJS must resolve inside the repo
const importRe = /(?:from\s+|import\s*\(|require\s*\()\s*['"](\.\.?\/[^'"]+)['"]/g;
for (const rel of tracked) {
  if (!/\.(js|mjs|cjs)$/.test(rel)) continue;
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  for (const m of src.matchAll(importRe)) {
    const target = path.resolve(ROOT, path.dirname(rel), m[1]);
    const inside = target === ROOT || target.startsWith(ROOT + path.sep);
    if (!inside) fail(`${rel}: import escapes repo -> ${m[1]}`);
    else if (!fs.existsSync(target) && !fs.existsSync(target + '.js') && !fs.existsSync(target + '.mjs')) {
      fail(`${rel}: import target not found -> ${m[1]}`);
    }
  }
}

// 3. every scraper module must import cleanly (no runtime import errors)
const dataDir = path.join(ROOT, 'data');
for (const f of fs.readdirSync(dataDir).filter(f => f.endsWith('.js') && !f.startsWith('_'))) {
  try {
    await import(pathToFileURL(path.join(dataDir, f)).href);
  } catch (e) {
    fail(`data/${f}: failed to import — ${e.message}`);
  }
}

// 4. server.mjs must reference only in-repo files it needs
for (const m of fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8').matchAll(importRe)) {
  const target = path.resolve(ROOT, m[1]);
  if (!fs.existsSync(target)) fail(`server.mjs: missing ${m[1]}`);
}

if (failures) {
  console.error(`\n${failures} problem(s). Not safe to commit/push.`);
  process.exit(1);
}
console.log(`✓ repo is self-contained (${tracked.length} tracked files, all imports resolve in-repo)`);
