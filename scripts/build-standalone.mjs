// Builds dist/flute-coach.html: the whole app in one file that opens by
// double-click (file://), where the browser can ask for the microphone.
// Also writes the same file to docs/index.html, which GitHub Pages serves
// over https so the app works on phones (they only allow the microphone on
// https pages).
//
//   node scripts/build-standalone.mjs
//
// Modules are inlined in dependency order with their import lines removed and
// `export` dropped. They share one scope, so top-level names must be unique;
// a clash fails the build with a syntax error rather than at runtime.

import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const entry = join(root, 'src/app.js');

const ordered = [];
const seen = new Set();
function visit(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const source = readFileSync(file, 'utf8');
  for (const m of source.matchAll(/^import[\s\S]*?from\s+'(\.[^']+)';/gm)) visit(resolve(dirname(file), m[1]));
  ordered.push({ file, source });
}
visit(entry);

const body = ordered
  .map(({ file, source }) => {
    const code = source
      .replace(/^import[\s\S]*?from\s+'[^']+';\n/gm, '')
      .replace(/^export (?=(async )?function |const |let |class )/gm, '');
    return `// ---- ${file.slice(root.length + 1)} ----\n${code}`;
  })
  .join('\n');

// Fail on clashes or syntax errors before writing anything.
const check = join(root, 'dist/.bundle-check.mjs');
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(check, body);
try {
  execFileSync(process.execPath, ['--check', check], { stdio: 'inherit' });
} finally {
  rmSync(check);
}

const page = readFileSync(join(root, 'index.html'), 'utf8').replace(
  '<script type="module" src="src/app.js"></script>',
  () => `<script type="module">\n${body.replaceAll('</script', '<\\/script')}\n</script>`,
);
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#2c6e5c">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Flute Coach">
</head>
<body>
${page}
</body>
</html>
`;
writeFileSync(join(root, 'dist/flute-coach.html'), html);
mkdirSync(join(root, 'docs'), { recursive: true });
writeFileSync(join(root, 'docs/index.html'), html);
console.log(`dist/flute-coach.html and docs/index.html: ${ordered.length} modules, ${(html.length / 1024).toFixed(0)} KB`);
