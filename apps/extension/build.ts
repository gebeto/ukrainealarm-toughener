// Builds the loadable extension into dist/: the content script and popup bundled as classic
// scripts (with @air-tough/threat-core inlined), plus manifest.json and popup.html.
// Usage: bun run build   (then Load unpacked → apps/extension/dist)
import { cp, exists, rm } from 'node:fs/promises';
import path from 'node:path';

const root = import.meta.dir;
const outdir = path.join(root, 'dist');

await rm(outdir, { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: [path.join(root, 'src/content.js'), path.join(root, 'src/popup.js')],
  outdir,
  root: path.join(root, 'src'),
  target: 'browser',
  // Manifest content scripts cannot be ES modules, so every entry is a self-contained classic script.
  format: 'iife',
  splitting: false,
  minify: false,
  sourcemap: 'none',
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

for (const file of ['manifest.json', 'popup.html']) await cp(path.join(root, file), path.join(outdir, file));

// Every file the manifest references must exist, or the extension would not load.
const manifest = await Bun.file(path.join(outdir, 'manifest.json')).json();
const referenced: string[] = [
  ...(manifest.content_scripts ?? []).flatMap((c: { js?: string[]; css?: string[] }) => [...(c.js ?? []), ...(c.css ?? [])]),
  ...(manifest.web_accessible_resources ?? []).flatMap((w: { resources?: string[] }) => w.resources ?? []),
  ...(manifest.action?.default_popup ? [manifest.action.default_popup] : []),
];
const missing = [];
for (const file of referenced) if (!(await exists(path.join(outdir, file)))) missing.push(file);
if (missing.length) {
  console.error(`build: files referenced by manifest.json are missing from dist/: ${missing.join(' ')}`);
  process.exit(1);
}

console.log(`built ${path.relative(process.cwd(), outdir) || 'dist'} (v${manifest.version})`);
