// Copies Battle Map's pure modules into functions/lorekeeper/battlemap as
// CommonJS, so the Dungeon Master's engine measures distance and finds paths
// with exactly the code the players' browsers use. Functions deploy only what
// is under functions/, so the code has to live there.
//
//   node scripts/sync-battlemap.mjs           write the copies
//   node scripts/sync-battlemap.mjs --check   fail if they are out of date

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const from = new URL('apps/battle-map/js/', root);
const to = new URL('functions/lorekeeper/battlemap/', root);
export const FILES = ['terrain', 'tokens', 'map', 'prompt'];

export const convert = (name, src) => {
  const names = [];
  const body = src
    .replace(/^import (\{[^}]*\}) from '\.\/(\w+)\.js';$/gm, "const $1 = require('./$2');")
    .replace(/^import \* as (\w+) from '\.\/(\w+)\.js';$/gm, "const $1 = require('./$2');")
    .replace(/^export (const|let|function|class) (\w+)/gm, (_, kind, id) => { names.push(id); return `${kind} ${id}`; });
  const left = body.match(/^(import|export)\b.*$/m);
  if (left) throw new Error(`${name}.js: cannot convert "${left[0]}"`);
  return `// Generated from apps/battle-map/js/${name}.js by scripts/sync-battlemap.mjs.\n// Do not edit: change the original and run the script.\n\n${body}\nmodule.exports = { ${names.join(', ')} };\n`;
};

export const stale = () => FILES.filter((f) => {
  let have = '';
  try { have = readFileSync(new URL(`${f}.js`, to), 'utf8'); } catch { /* missing */ }
  return have !== convert(f, readFileSync(new URL(`${f}.js`, from), 'utf8'));
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const old = stale();
    if (old.length) { console.error(`Out of date: ${old.join(', ')}. Run node scripts/sync-battlemap.mjs`); process.exit(1); }
    console.log('Battle Map copies are up to date.');
  } else {
    mkdirSync(to, { recursive: true });
    for (const f of FILES) writeFileSync(new URL(`${f}.js`, to), convert(f, readFileSync(new URL(`${f}.js`, from), 'utf8')));
    console.log(`Wrote ${FILES.length} files to functions/lorekeeper/battlemap.`);
  }
}
