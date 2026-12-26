import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

let failures = 0;

function pass(msg) {
  console.log(`PASS: ${msg}`);
}

function fail(msg) {
  console.error(`FAIL: ${msg}`);
  failures += 1;
}

function collectFiles(dir, exts) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

// 1. Syntax check all .js and .mjs files in js/, tests/, scripts/
const jsFiles = [
  ...collectFiles(path.join(ROOT, 'js'), ['.js', '.mjs']),
  ...collectFiles(path.join(ROOT, 'tests'), ['.js', '.mjs']),
  ...collectFiles(path.join(ROOT, 'scripts'), ['.js', '.mjs']),
];

if (jsFiles.length === 0) {
  fail('No JS/MJS files found in js/, tests/, or scripts/');
} else {
  for (const file of jsFiles) {
    const rel = path.relative(ROOT, file);
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
      pass(`Syntax check ${rel}`);
    } catch (err) {
      fail(`Syntax error in ${rel}: ${err.stderr?.toString() || err.message}`);
    }
  }
}

// 2. Parse index.html for local href/src references and verify they exist
const indexPath = path.join(ROOT, 'index.html');
if (!fs.existsSync(indexPath)) {
  fail('Missing index.html');
} else {
  const html = fs.readFileSync(indexPath, 'utf8');
  const attrRegex = /\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  const checkedRefs = new Set();
  let match;
  while ((match = attrRegex.exec(html)) !== null) {
    const rawRef = (match[1] ?? match[2] ?? '').trim();
    if (
      !rawRef ||
      rawRef.startsWith('#') ||
      rawRef.startsWith('http://') ||
      rawRef.startsWith('https://') ||
      rawRef.startsWith('//') ||
      rawRef.startsWith('data:') ||
      rawRef.startsWith('mailto:') ||
      rawRef.startsWith('tel:') ||
      rawRef.startsWith('javascript:')
    ) {
      continue;
    }

    const cleanRef = rawRef.split(/[?#]/)[0];
    if (!cleanRef) continue;
    if (checkedRefs.has(cleanRef)) continue;
    checkedRefs.add(cleanRef);

    const resolved = path.resolve(ROOT, cleanRef.replace(/^\/+/, ''));
    if (!resolved.startsWith(ROOT)) {
      fail(`index.html reference escapes project root: ${rawRef}`);
      continue;
    }
    if (!fs.existsSync(resolved)) {
      fail(`index.html references missing file: ${rawRef}`);
    } else {
      pass(`Local reference exists: ${rawRef}`);
    }
  }
}

// 3. Privacy guard: scan public files for real tenant names and meter readings.
// The owner approved the four room labels for display in the dashboard.
// Encoded via code points so the guard script itself contains no plain-text private strings.
const forbiddenTerms = [
  [0x85cd, 0x5c0f, 0x59d0], // real tenant 1
  [0x90b1, 0x5c0f, 0x59d0], // real tenant 2
  [0x5289, 0x5c0f, 0x59d0], // real tenant 3
  [0x9673, 0x5c0f, 0x59d0], // real tenant 4
  [0x32, 0x34, 0x38, 0x37, 0x30], // real meter 1
  [0x33, 0x31, 0x34, 0x35, 0x37], // real meter 2
].map((cps) => String.fromCodePoint(...cps));

const publicFilesToScan = [
  path.join(ROOT, 'index.html'),
  path.join(ROOT, 'style.css'),
  path.join(ROOT, 'README.md'),
  ...collectFiles(path.join(ROOT, 'js'), ['.js', '.mjs']),
  ...collectFiles(path.join(ROOT, 'tests'), ['.js', '.mjs']),
];

for (const file of publicFilesToScan) {
  if (!fs.existsSync(file)) {
    fail(`Expected public file missing for privacy scan: ${path.relative(ROOT, file)}`);
    continue;
  }
  const content = fs.readFileSync(file, 'utf8');
  const rel = path.relative(ROOT, file);
  const hits = forbiddenTerms.filter((term) => content.includes(term));
  if (hits.length > 0) {
    fail(`Privacy guard violation in ${rel}: found ${hits.length} forbidden string(s)`);
  } else {
    pass(`Privacy guard clean: ${rel}`);
  }
}

// 4. Verify .gitignore excludes private-data/
const gitignorePath = path.join(ROOT, '.gitignore');
if (!fs.existsSync(gitignorePath)) {
  fail('Missing .gitignore');
} else {
  const gitignore = fs.readFileSync(gitignorePath, 'utf8');
  if (!/^\s*private-data\/?\s*$/m.test(gitignore)) {
    fail('.gitignore must ignore private-data/');
  } else {
    pass('.gitignore excludes private-data/');
  }
}

if (failures > 0) {
  console.error(`\ncheck-site failed with ${failures} error(s).`);
  process.exit(1);
}

console.log('\nAll site checks passed!');
