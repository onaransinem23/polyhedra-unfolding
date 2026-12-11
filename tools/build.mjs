// Build: bundle js/ + vendored Three.js into one classic script (dist/app.js), so index.html
// works when opened directly from disk (file://), where browsers block ES modules.
// Also writes dist/polyhedral-unfoldings.html: a single self-contained file (HTML + CSS + JS).
// Usage: npm run build   (run after every change in js/ or css/)
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(root, 'dist'), { recursive: true });
await build({
  entryPoints: [join(root, 'js/main.js')],
  bundle: true, format: 'iife', minify: true, legalComments: 'eof', target: 'es2020',
  alias: {
    three: join(root, 'vendor/three/three.module.js'),
    'three/addons/controls/TrackballControls.js': join(root, 'vendor/three/controls/TrackballControls.js'),
  },
  outfile: join(root, 'dist/app.js'),
  logLevel: 'warning',
});

const html = readFileSync(join(root, 'index.html'), 'utf8');
const css = readFileSync(join(root, 'css/style.css'), 'utf8');
const js = readFileSync(join(root, 'dist/app.js'), 'utf8').replace(/<\/script/gi, '<\\/script');
const single = html
  .replace('<link rel="stylesheet" href="css/style.css">', () => `<style>\n${css}\n</style>`)
  .replace('<script src="dist/app.js" defer></script>', () => `<script>\n${js}\n</script>`)
  .replace(/<a href="PROJECT\.md"[^>]*>.*?<\/a>/, '');
if (single === html) throw new Error('standalone build: placeholders not found in index.html');
writeFileSync(join(root, 'dist/polyhedral-unfoldings.html'), single);
console.log('built dist/app.js and dist/polyhedral-unfoldings.html');
