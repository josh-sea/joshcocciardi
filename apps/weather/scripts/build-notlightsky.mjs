// Builds notlight sky: the same app as Weather, exported with
// EXPO_PUBLIC_FLAVOR=notlightsky into dist-notlightsky/, then given its own
// page title, manifest and icons from public-notlightsky/.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const out = path.join(root, 'dist-notlightsky');

execSync('npx expo export -p web --clear --output-dir dist-notlightsky', {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, EXPO_PUBLIC_FLAVOR: 'notlightsky' },
});

fs.cpSync(path.join(root, 'public-notlightsky'), out, { recursive: true });

const indexPath = path.join(out, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
const swaps = [
  [/<title>[^<]*<\/title>/, '<title>notlight sky</title>'],
  [/(<meta name="apple-mobile-web-app-title" content=")[^"]*(")/, '$1notlight sky$2'],
  [/open Weather full screen/, 'open notlight sky full screen'],
  [/(<meta name="theme-color" content=")[^"]*(")/, '$1#0e0f16$2'],
];
for (const [from, to] of swaps) {
  if (!from.test(html)) throw new Error(`index.html: no match for ${from}`);
  html = html.replace(from, to);
}
html = html.replace(
  '</head>',
  '    <meta name="description" content="Down-to-the-minute rain from our own radar nowcast, a live weather map, and the week ahead on one page." />\n  </head>',
);
fs.writeFileSync(indexPath, html);
console.log('notlight sky built in dist-notlightsky/');
