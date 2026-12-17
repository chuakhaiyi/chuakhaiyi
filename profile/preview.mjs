// Local preview: README.md in light and dark at GitHub's README width. Run `npm run preview`.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.env.PORT ?? 4173);
const types = { '.svg': 'image/svg+xml', '.md': 'text/plain; charset=utf-8', '.html': 'text/html; charset=utf-8' };

const page = `<!doctype html><meta charset="utf-8"><title>Profile preview</title>
<style>
  body{margin:0;font:14px system-ui;display:flex;flex-wrap:wrap;gap:24px;padding:24px;background:#888}
  section{width:830px;padding:24px;border-radius:8px}
  #light{background:#fff;color:#1f2328} #dark{background:#0d1117;color:#e6edf3}
  h2{margin:0 0 12px;font-size:14px}
</style>
<section id="light"><h2>Light (830px, GitHub README width)</h2><div></div></section>
<section id="dark"><h2>Dark</h2><div></div></section>
<script type="module">
  const html = await (await fetch('/README.md', { cache: 'no-store' })).text();
  for (const mode of ['light', 'dark']) {
    const box = document.querySelector('#' + mode + ' div');
    box.innerHTML = html;
    for (const pic of box.querySelectorAll('picture')) {
      const source = pic.querySelector('source'), img = pic.querySelector('img');
      img.src = (mode === 'dark' ? source.srcset : img.getAttribute('src')) + '?t=' + Date.now();
      source.remove();
    }
  }
</script>`;

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
  if (!path || path === '.') return res.writeHead(200, { 'content-type': types['.html'] }).end(page);
  if (path.split(/[/\\]/).includes('..') || !(path === 'README.md' || path.startsWith('profile'))) return res.writeHead(404).end();
  try {
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(await readFile(root + path));
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`preview: http://localhost:${port}`));
