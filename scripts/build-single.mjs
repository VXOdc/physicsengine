// Bundles the production build into one self-contained HTML file that runs
// straight from disk (file://) with no server and no sibling asset files.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
const release = resolve(root, 'release');

execFileSync('npx', ['vite', 'build'], { cwd: root, stdio: 'inherit' });

let html = await readFile(resolve(dist, 'index.html'), 'utf8');

const assetPath = (url) => resolve(dist, url.replace(/^\//, ''));

const scriptMatch = html.match(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/);
if (!scriptMatch) throw new Error('Could not find the entry script in dist/index.html');
const js = await readFile(assetPath(scriptMatch[1]), 'utf8');
html = html.replace(
  scriptMatch[0],
  () => `<script type="module">\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`,
);

const cssMatch = html.match(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/);
if (cssMatch) {
  const css = await readFile(assetPath(cssMatch[1]), 'utf8');
  html = html.replace(cssMatch[0], () => `<style>\n${css.replace(/<\/style/gi, '<\\/style')}\n</style>`);
}

const iconMatch = html.match(/<link rel="icon"[^>]*href="([^"]+)"[^>]*>/);
if (iconMatch) {
  const svg = await readFile(assetPath(iconMatch[1]));
  html = html.replace(
    iconMatch[0],
    () => `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${svg.toString('base64')}" />`,
  );
}
html = html.replace(/<link rel="manifest"[^>]*>\s*/, '');

await mkdir(release, { recursive: true });
const out = resolve(release, 'PhysicsOne-3D.html');
await writeFile(out, html);
console.log(`Wrote ${out} (${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} MB)`);
