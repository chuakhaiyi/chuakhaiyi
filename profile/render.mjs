// Draws every profile card in light and dark into profile/cards/ and writes README.md.
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root));
const exists = (p) => access(new URL(p, root)).then(() => true, () => false);
const config = JSON.parse(await read('profile/config.json'));

// ---------- data ----------

let data = null;
if (await exists('profile/data/github.json')) {
  data = JSON.parse(await read('profile/data/github.json'));
  if (data.fetchedFor !== config.username) data = null;
}
const SAMPLE = !data;
if (SAMPLE) data = sampleData();

function sampleData() {
  const rnd = rng('sample-data');
  const end = Date.UTC(2026, 11, 12); // a Saturday, so the last week is full
  const days = [];
  for (let t = end - 370 * 864e5; t <= end; t += 864e5) {
    const weekend = [0, 6].includes(new Date(t).getUTCDay());
    const count = rnd() < (weekend ? 0.4 : 0.78) ? Math.ceil(rnd() ** 2 * 12) : 0;
    days.push({ date: new Date(t).toISOString().slice(0, 10), count, level: [0, 1, 1, 2, 2, 3, 3, 3, 4][Math.min(8, count)] });
  }
  return {
    totals: { commits: 412, prs: 23, issues: 9, stars: 14, repos: 16, followers: 12 },
    languages: [
      { name: 'TypeScript', size: 410 }, { name: 'Python', size: 260 }, { name: 'Kotlin', size: 140 },
      { name: 'CSS', size: 80 }, { name: 'HTML', size: 60 }, { name: 'C', size: 50 },
    ],
    calendar: { total: days.reduce((s, d) => s + d.count, 0), days },
  };
}

// ---------- helpers ----------

function rng(seed) {
  let a = createHash('sha1').update(seed).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n2 = (n) => +n.toFixed(2);
const W = 0.6; // JetBrains Mono advance width per em
const clip = (s, max) => (s.length > max ? s.slice(0, max - 1) + '…' : s);
function wrap(s, max, lines) {
  const out = [''];
  for (const word of s.split(/\s+/)) {
    const cur = out[out.length - 1];
    if (!cur || (cur + ' ' + word).length <= max) out[out.length - 1] = cur ? cur + ' ' + word : word;
    else out.push(word);
  }
  if (out.length > lines) (out.length = lines), (out[lines - 1] = out[lines - 1].slice(0, max - 1) + '…');
  return out.map((l) => clip(l, max));
}
const fmtDate = (iso, year = true) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year && { year: 'numeric' }), timeZone: 'UTC' });
const fmtNum = (n) => n.toLocaleString('en-US');

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
// n shades along the four filled contribution colours, from least to most ink.
function ramp(T, n) {
  const s = T.sq.slice(1);
  return Array.from({ length: n }, (_, i) => {
    const p = (i / (n - 1)) * (s.length - 1);
    const k = Math.min(s.length - 2, Math.floor(p));
    return mix(s[k], s[k + 1], p - k);
  });
}

const THEMES = {
  light: { id: 'light', card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', muted: '#7A5E5A', glow: '#FFFFFF', sq: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'] },
  dark: { id: 'dark', card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', muted: '#A98F8B', glow: '#FFE1DE', sq: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'] },
};

// ---------- fonts ----------

const fontFiles = {
  400: await read('node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2'),
  700: await read('node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2'),
};
const fontCache = new Map();
async function fontFace(weight, chars) {
  const text = [...chars].sort().join('');
  const key = weight + text;
  if (!fontCache.has(key)) fontCache.set(key, (await subsetFont(fontFiles[weight], text, { targetFormat: 'woff2' })).toString('base64'));
  return `@font-face{font-family:J;font-weight:${weight};src:url(data:font/woff2;base64,${fontCache.get(key)}) format("woff2")}`;
}

// ---------- card builder ----------

function card(w, h, T, label, { period = 12, sample = false } = {}) {
  const els = [];
  const defs = [];
  const chars = { 400: new Set(' '), 700: new Set(' ') };
  const delays = new Set();
  const extraCss = [];
  const c = {
    w, h, T, els, defs, extraCss,
    add: (s) => els.push(s),
    d(sec) {
      const k = Math.max(0, Math.round(sec * 50));
      delays.add(k);
      return `d${k}`;
    },
    cls(anim, delay) {
      return anim ? ` class="${anim} ${c.d(delay)}"` : '';
    },
    text(x, y, str, { size = 18, fill = T.text, weight = 400, anchor = 'start', anim = 'f', delay = 0 } = {}) {
      for (const ch of String(str)) chars[weight].add(ch);
      els.push(`<text x="${n2(x)}" y="${n2(y)}" font-size="${size}" fill="${fill}"${weight === 700 ? ' font-weight="700"' : ''}${anchor === 'start' ? '' : ` text-anchor="${anchor}"`}${c.cls(anim, delay)}>${esc(str)}</text>`);
    },
    rect(x, y, rw, rh, fill, { rx = 3, anim = 'p', delay = 0, extra = '' } = {}) {
      els.push(`<rect x="${n2(x)}" y="${n2(y)}" width="${n2(rw)}" height="${n2(rh)}" rx="${rx}" fill="${fill}"${c.cls(anim, delay)}${extra}/>`);
    },
    async svg() {
      if (sample) {
        const tw = 11 * W * 13 + 20;
        c.rect(w - 24 - tw, 18, tw, 24, T.sq[0], { rx: 4, anim: null, extra: ` stroke="${T.border}"` });
        c.text(w - 24 - tw / 2, 34.5, 'Sample data', { size: 13, fill: T.muted, anchor: 'middle', anim: null });
      }
      const css = [
        await fontFace(400, chars[400]),
        await fontFace(700, chars[700]),
        `text{font-family:J,ui-monospace,monospace}`,
        `.p,.f,.dr,.fl{animation-duration:${period}s;animation-iteration-count:infinite;animation-fill-mode:backwards;animation-timing-function:cubic-bezier(.2,.8,.3,1)}`,
        `.p,.dr,.fl{transform-box:fill-box;transform-origin:center}`,
        `.p{animation-name:pop}.f{animation-name:fade}.dr{animation-name:drop}.fl{animation-name:flip}`,
        `@keyframes pop{0%{transform:scale(0);opacity:0}3%{transform:scale(1.25);opacity:1}5%,88%{transform:scale(1);opacity:1}93%,100%{transform:scale(0);opacity:0}}`,
        `@keyframes fade{0%{opacity:0}4%,88%{opacity:1}93%,100%{opacity:0}}`,
        `@keyframes drop{0%{transform:translateY(-70px);opacity:0}4%{transform:translateY(0);opacity:1}88%{transform:translateY(0);opacity:1}93%,100%{transform:translateY(0);opacity:0}}`,
        `@keyframes flip{0%{transform:scaleX(0)}4%,88%{transform:scaleX(1)}93%,100%{transform:scaleX(0)}}`,
        ...[...delays].sort((a, b) => a - b).filter(Boolean).map((k) => `.d${k}{animation-delay:${n2(k / 50)}s}`),
        ...extraCss,
        `@media (prefers-reduced-motion:reduce){*{animation:none!important}}`,
      ].join('');
      return (
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">` +
        `<title>${esc(label)}</title><style>${css}</style>${defs.length ? `<defs>${defs.join('')}</defs>` : ''}` +
        `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="14" fill="${T.card}" stroke="${T.border}"/>` +
        els.join('') +
        `</svg>`
      );
    },
  };
  return c;
}

function heading(c, x, y, title, delay = 0) {
  const T = c.T;
  [T.sq[2], T.sq[3], T.sq[4]].forEach((f, i) => c.rect(x + i * 15, y - 13, 11, 11, f, { rx: 2, delay: delay + i * 0.08 }));
  c.text(x + 56, y - 2, title, { size: 20, weight: 700, delay: delay + 0.2 });
}

// ---------- icons ----------

const iconsBySlug = new Map(Object.values(simpleIcons).filter((i) => i?.slug).map((i) => [i.slug, i]));
const lineIcons = {
  mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  gmail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  portfolio: 'M3 4h18v16H3zM3 9h18M6 6.5h1M8.5 6.5h1',
  repos: 'M3 5h7l2 2h9v12H3z',
  code: 'M8 6l-6 6 6 6M16 6l6 6-6 6',
};
// A logo as a 24x24 path, scaled to `size` at (x, y).
function icon(c, slug, x, y, size, fill) {
  const s = size / 24;
  const si = iconsBySlug.get(slug);
  if (si) return `<path transform="translate(${n2(x)} ${n2(y)}) scale(${n2(s)})" d="${si.path}" fill="${fill}"/>`;
  return `<path transform="translate(${n2(x)} ${n2(y)}) scale(${n2(s)})" d="${lineIcons[slug] ?? lineIcons.code}" fill="none" stroke="${fill}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
}

// ---------- 5x7 pixel font ----------

const PIXEL = Object.fromEntries(
  Object.entries({
    A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110',
    C: '01110 10001 10000 10000 10000 10001 01110', D: '11110 10001 10001 10001 10001 10001 11110',
    E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
    G: '01110 10001 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001',
    I: '01110 00100 00100 00100 00100 00100 01110', J: '00111 00010 00010 00010 00010 10010 01100',
    K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
    M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 10001 11001 10101 10011 10001 10001',
    O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000',
    Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
    S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100',
    U: '10001 10001 10001 10001 10001 10001 01110', V: '10001 10001 10001 10001 10001 01010 00100',
    W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
    Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
    0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110',
    2: '01110 10001 00001 00010 00100 01000 11111', 3: '11111 00010 00100 00010 00001 10001 01110',
    4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
    6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000',
    8: '01110 10001 10001 01110 10001 10001 01110', 9: '01110 10001 10001 01111 00001 00010 01100',
    ' ': '00000 00000 00000 00000 00000 00000 00000', '-': '00000 00000 00000 11111 00000 00000 00000',
    '.': '00000 00000 00000 00000 00000 01100 01100', '!': '00100 00100 00100 00100 00100 00000 00100',
  }).map(([k, v]) => [k, v.split(' ')]),
);
// Lit cells of a word as [col, row].
function pixelWord(word) {
  const cells = [];
  [...word.toUpperCase()].forEach((ch, i) =>
    (PIXEL[ch] ?? PIXEL[' ']).forEach((row, r) => [...row].forEach((bit, k) => bit === '1' && cells.push([i * 6 + k, r]))),
  );
  return { cells, cols: Math.max(1, word.length * 6 - 1) };
}

// ---------- photo ----------

async function photoPixels(n) {
  let buf;
  for (const p of [config.photo, 'profile/data/avatar.png']) if (p && (await exists(p))) { buf = await read(p); break; }
  // No photo yet: a plain placeholder bust so the card still renders.
  buf ??= Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#fff"/>` +
      `<ellipse cx="100" cy="215" rx="78" ry="62" fill="#4a3a38"/><ellipse cx="100" cy="92" rx="42" ry="50" fill="#d9a48f"/>` +
      `<path d="M56 86c0-40 88-48 88 0c0-14-12-10-18-26c-18 10-50 6-70 26z" fill="#2a1d1b"/>` +
      `<rect x="80" y="88" width="10" height="7" fill="#2a1d1b"/><rect x="110" y="88" width="10" height="7" fill="#2a1d1b"/>` +
      `<rect x="88" y="118" width="24" height="5" fill="#9a5a4f"/></svg>`,
  );
  const upright = await sharp(buf).rotate().flatten({ background: '#ffffff' }).png().toBuffer();
  const { width, height } = await sharp(upright).metadata();
  const crop = { x: 0.5, y: 0.45, size: 0.8, ...config.photoCrop };
  const s = Math.max(1, Math.round(Math.min(width, height) * crop.size));
  const left = Math.min(width - s, Math.max(0, Math.round(width * crop.x - s / 2)));
  const top = Math.min(height - s, Math.max(0, Math.round(height * crop.y - s / 2)));
  const px = await sharp(upright).extract({ left, top, width: s, height: s }).resize(n, n, { fit: 'fill' }).removeAlpha().raw().toBuffer();

  const rgb = (i) => [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]];
  const lum = (i) => 0.2126 * px[i * 3] + 0.7152 * px[i * 3 + 1] + 0.0722 * px[i * 3 + 2];
  // The background colour is the median of the border pixels.
  const border = [];
  for (let k = 0; k < n; k++) border.push(k, (n - 1) * n + k, k * n, k * n + n - 1);
  const bg = [0, 1, 2].map((ch) => border.map((i) => rgb(i)[ch]).sort((a, b) => a - b)[border.length >> 1]);
  const isBg = (i) => Math.hypot(...rgb(i).map((v, ch) => v - bg[ch])) < 42;
  let fg = [...Array(n * n).keys()].filter((i) => !isBg(i));
  if (fg.length < n * n * 0.1) fg = [...Array(n * n).keys()];
  const fgSet = new Set(fg);
  const ls = fg.map(lum).sort((a, b) => a - b);
  const lo = ls[Math.floor(ls.length * 0.03)], hi = ls[Math.floor(ls.length * 0.97)];
  // brightness 0..1 per pixel, or null for background
  return [...Array(n * n).keys()].map((i) => (fgSet.has(i) ? Math.min(1, Math.max(0, (lum(i) - lo) / Math.max(1, hi - lo))) : null));
}

// ---------- cards ----------

async function headerCard(T, photo) {
  const c = card(1280, 420, T, `${config.name}: ${config.role}, ${config.location}`, { period: 13 });
  const shades = ramp(T, 7);
  // Photo: 40x40 squares; more ink = darker in light mode, brighter in dark mode.
  const N = 40, cell = 9, x0 = 40, y0 = 30;
  photo.forEach((b, i) => {
    const col = i % N, row = Math.floor(i / N);
    const fill = b === null ? T.sq[0] : shades[Math.round((T.id === 'light' ? 1 - b : b) * 6)];
    c.rect(x0 + col * cell, y0 + row * cell, cell - 1.6, cell - 1.6, fill, { rx: 1.6, delay: Math.hypot(col - 19.5, row - 19.5) * 0.035 });
  });

  // Name on a contribution graph.
  const gx = 450, gw = 790;
  c.text(gx, 66, `@${config.username}`, { size: 18, fill: T.muted, delay: 0.1 });
  const word = pixelWord(config.name);
  const cols = Math.max(36, word.cols + 4), rows = 9;
  const step = Math.min(22, Math.floor(gw / cols)), sz = step - 4, gy = 92;
  const rnd = rng('header-' + config.username);
  for (let col = 0; col < cols; col++)
    for (let row = 0; row < rows; row++) {
      const r = rnd();
      const lvl = r < 0.62 ? 0 : 1; // kept faint so the name reads
      c.rect(gx + col * step, gy + row * step, sz, sz, T.sq[lvl], { delay: col * 0.025 + rnd() * 0.15 });
    }
  const lit = word.cells.map(([col, row]) => [gx + (col + 2) * step, gy + (row + 1) * step]).sort((a, b) => a[0] - b[0]);
  for (const [x, y] of lit) c.rect(x, y, sz, sz, T.sq[4], { delay: 1.3 + ((x - gx) / step) * 0.055 });
  // A soft light sweeps across the lit squares once they are built.
  const gridW = cols * step;
  c.defs.push(
    `<linearGradient id="sw" x1="0" x2="1"><stop offset="0" stop-color="${T.glow}" stop-opacity="0"/><stop offset=".5" stop-color="${T.glow}" stop-opacity="${T.id === 'light' ? 0.6 : 0.45}"/><stop offset="1" stop-color="${T.glow}" stop-opacity="0"/></linearGradient>`,
    `<clipPath id="nc">${lit.map(([x, y]) => `<rect x="${x}" y="${y}" width="${sz}" height="${sz}" rx="3"/>`).join('')}</clipPath>`,
  );
  c.add(`<g clip-path="url(#nc)"><rect class="sw" x="${gx - 200}" y="${gy}" width="140" height="${rows * step}" fill="url(#sw)"/></g>`);
  c.extraCss.push(`.sw{animation:sweep 13s ease-in-out infinite}@keyframes sweep{0%,30%{transform:translateX(0)}50%,100%{transform:translateX(${gridW + 300}px)}}`);

  const roleSize = Math.min(26, Math.floor(gw / (config.role.length * W)));
  c.text(gx, gy + rows * step + 44, config.role, { size: roleSize, weight: 700, delay: 2.6 });
  const pin = ['01110', '11011', '11111', '01110', '00100'];
  const py = gy + rows * step + 72;
  pin.forEach((row, r) => [...row].forEach((b, k) => b === '1' && c.rect(gx + k * 3.6, py + r * 3.6, 3, 3, T.sq[3], { rx: 0.6, delay: 2.8 })));
  c.text(gx + 28, py + 16, config.location, { size: 19, fill: T.muted, delay: 2.9 });
  return c.svg();
}

async function aboutCard(T) {
  const items = config.about;
  const step = 56, y0 = 112;
  const c = card(1280, y0 + (items.length - 1) * step + 48, T, 'About: ' + items.map((i) => `${i.message} (${i.date})`).join('; '), { period: 12 });
  heading(c, 40, 52, '~/about');
  c.text(1240, 50, 'git log --graph', { size: 16, fill: T.muted, anchor: 'end', delay: 0.2 });
  const gx = 58;
  // Branch line: small squares from the first commit down to the last.
  for (let y = y0 + 4; y < y0 + (items.length - 1) * step - 8; y += 9) {
    const t = (y - y0) / step;
    c.rect(gx + 3, y, 5, 5, T.sq[2], { rx: 1, delay: 0.4 + t * 0.55 });
  }
  items.forEach((it, i) => {
    const y = y0 + i * step, d = 0.4 + i * 0.55;
    c.rect(gx - 2, y - 13, 15, 15, i === 0 ? T.sq[4] : T.sq[3], { delay: d });
    const hash = createHash('sha1').update(it.message).digest('hex').slice(0, 7);
    let x = 96;
    c.text(x, y, hash, { size: 19, fill: T.sq[3], weight: 700, delay: d + 0.08 });
    x += 8 * W * 19;
    if (i === 0) {
      c.text(x, y, '(HEAD -> main)', { size: 19, fill: T.sq[4], weight: 700, delay: d + 0.12 });
      x += 15 * W * 19;
    }
    const dateW = it.date.length * W * 17;
    c.text(x, y, clip(it.message, Math.floor((1240 - dateW - 30 - x) / (W * 19))), { size: 19, delay: d + 0.16 });
    c.text(1240, y, it.date, { size: 17, fill: T.muted, anchor: 'end', delay: d + 0.2 });
  });
  return c.svg();
}

async function stackCard(T) {
  const items = config.stack.slice(0, 16);
  const perRow = 8, gap = 16, tw = (1200 - gap * (perRow - 1)) / perRow, th = 124, y0 = 80;
  const rows = Math.ceil(items.length / perRow);
  const c = card(1280, y0 + rows * (th + gap) + 20, T, 'Stack: ' + items.map((i) => i.name).join(', '), { period: 12 });
  heading(c, 40, 52, '~/stack');
  items.forEach((it, i) => {
    const x = 40 + (i % perRow) * (tw + gap), y = y0 + Math.floor(i / perRow) * (th + gap);
    c.add(`<g${c.cls('fl', 0.3 + i * 0.12)}>`);
    c.rect(x, y, tw, th, T.card, { rx: 8, anim: null, extra: ` stroke="${T.border}" stroke-width="2"` });
    c.rect(x + 8, y + 8, 6, 6, T.sq[3], { rx: 1, anim: null });
    c.add(icon(c, it.icon, x + tw / 2 - 21, y + 22, 42, T.text));
    c.text(x + tw / 2, y + th - 20, clip(it.name, 12), { size: 16, anchor: 'middle', anim: null });
    c.add('</g>');
  });
  return c.svg();
}

async function statsCard(T) {
  const t = data.totals;
  const metrics = [['Commits', t.commits], ['PRs', t.prs], ['Issues', t.issues], ['Stars', t.stars], ['Repos', t.repos]];
  const c = card(630, 380, T, 'Stats: ' + metrics.map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ') + (SAMPLE ? ' (sample data)' : ''), { period: 12, sample: SAMPLE });
  heading(c, 32, 50, '~/stats');
  const maxRows = 10, bs = 18, bg = 4, base = 316;
  const top = Math.log10(Math.max(10, ...metrics.map((m) => m[1])) + 1);
  const shades = ramp(T, 7);
  const colW = (630 - 64) / metrics.length;
  metrics.forEach(([name, v], m) => {
    const rows = v > 0 ? Math.max(1, Math.round((Math.log10(v + 1) / top) * maxRows)) : 0;
    const cx = 32 + colW * m + colW / 2, x = cx - bs - bg / 2;
    for (let r = 0; r < rows; r++)
      for (let k = 0; k < 2; k++)
        c.rect(x + k * (bs + bg), base - (r + 1) * (bs + bg), bs, bs, shades[Math.min(6, 1 + Math.floor((r * 6) / maxRows))], { rx: 3, anim: 'dr', delay: 0.3 + m * 0.3 + r * 0.07 + k * 0.03 });
    if (!rows) c.rect(x, base - bs - bg, bs * 2 + bg, 4, T.sq[0], { rx: 2, anim: 'f', delay: 0.3 + m * 0.3 });
    c.text(cx, base - rows * (bs + bg) - (rows ? 14 : 22), fmtNum(v), { size: 22, weight: 700, anchor: 'middle', delay: 0.4 + m * 0.3 + rows * 0.07 });
    c.text(cx, base + 30, name, { size: 16, fill: T.muted, anchor: 'middle', delay: 0.3 + m * 0.3 });
  });
  return c.svg();
}

function languageShares() {
  const langs = data.languages.filter((l) => l.size > 0);
  const total = langs.reduce((s, l) => s + l.size, 0);
  if (!total) return [];
  const top = langs.slice(0, 5);
  const rest = langs.slice(5).reduce((s, l) => s + l.size, 0);
  if (rest) top.push({ name: 'Other', size: rest });
  // Largest remainder, so the squares add up to exactly 100.
  const raw = top.map((l) => ({ name: l.name, exact: (l.size / total) * 100 }));
  raw.forEach((l) => (l.pct = Math.floor(l.exact)));
  let left = 100 - raw.reduce((s, l) => s + l.pct, 0);
  [...raw].sort((a, b) => (b.exact % 1) - (a.exact % 1)).forEach((l) => left-- > 0 && l.pct++);
  return raw.filter((l) => l.pct > 0);
}

async function languagesCard(T) {
  const langs = languageShares();
  const c = card(630, 380, T, 'Languages: ' + (langs.map((l) => `${l.name} ${l.pct}%`).join(', ') || 'none yet') + (SAMPLE ? ' (sample data)' : ''), { period: 12, sample: SAMPLE });
  heading(c, 32, 50, '~/languages');
  const shades = ramp(T, 7);
  const colours = [6, 5, 4, 3, 2, 0].map((i) => shades[i]);
  const fills = langs.flatMap((l, k) => Array(l.pct).fill(colours[k]));
  const cell = 27, x0 = 32, y0 = 82;
  for (let i = 0; i < 100; i++) {
    const x = x0 + (i % 10) * cell, y = y0 + Math.floor(i / 10) * cell;
    c.rect(x, y, cell - 5, cell - 5, T.sq[0], { rx: 3, anim: null });
    if (fills[i]) c.rect(x, y, cell - 5, cell - 5, fills[i], { rx: 3, delay: 0.3 + i * 0.03 });
  }
  langs.forEach((l, k) => {
    const y = 104 + k * 38, d = 0.3 + langs.slice(0, k).reduce((s, x) => s + x.pct, 0) * 0.03;
    c.rect(340, y - 15, 18, 18, colours[k], { rx: 3, delay: d });
    c.text(370, y, clip(l.name, 13), { size: 18, delay: d });
    c.text(598, y, `${l.pct}%`, { size: 18, fill: T.muted, anchor: 'end', delay: d });
  });
  if (!langs.length) c.text(340, 104, 'No language data', { size: 18, fill: T.muted });
  return c.svg();
}

function streaks(days) {
  let longest = { len: 0 }, run = null;
  days.forEach((d, i) => {
    if (d.count > 0) {
      run = run ?? { start: i, len: 0 };
      run.len++;
      if (run.len > longest.len) longest = { ...run };
    } else run = null;
  });
  // The current streak can still be extended today, so an empty last day does not break it.
  let end = days.length - 1;
  if (end >= 0 && days[end].count === 0) end--;
  let start = end;
  while (start >= 0 && days[start].count > 0) start--;
  return { longest, current: { start: start + 1, len: end - start } };
}

async function streakCard(T) {
  const days = data.calendar.days;
  const { longest, current } = streaks(days);
  const span = (a, b) => `${fmtDate(a, a.slice(0, 4) !== b.slice(0, 4))} - ${fmtDate(b)}`;
  const range = (s) => (s.len ? span(days[s.start].date, days[s.start + s.len - 1].date) : 'No streak yet');
  const label = `Contributions: ${fmtNum(data.calendar.total)} in the last year, current streak ${current.len} days, longest streak ${longest.len} days` + (SAMPLE ? ' (sample data)' : '');
  const c = card(1280, 300, T, label, { period: 14, sample: SAMPLE });
  heading(c, 40, 52, '~/contributions');
  const step = 17, sz = 13, x0 = 40, y0 = 104;
  const offset = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
  const pos = (i) => [x0 + Math.floor((i + offset) / 7) * step, y0 + ((i + offset) % 7) * step];
  let lastMonth = -1;
  days.forEach((d, i) => {
    const [x, y] = pos(i);
    const month = +d.date.slice(5, 7);
    if (month !== lastMonth && (i + offset) % 7 === 0 && x < x0 + 52 * step - 20) {
      lastMonth = month;
      c.text(x, y0 - 10, fmtDate(d.date, false).slice(0, 3), { size: 13, fill: T.muted, delay: (x - x0) * 0.0012 });
    }
    c.rect(x, y, sz, sz, T.sq[d.level], { rx: 2.5, delay: ((x - x0) / step) * 0.018 + ((i + offset) % 7) * 0.02 });
  });
  const per = Math.min(0.12, 3.2 / Math.max(1, longest.len));
  for (let k = 0; k < longest.len; k++) {
    const [x, y] = pos(longest.start + k);
    c.rect(x - 1, y - 1, sz + 2, sz + 2, T.sq[4], { rx: 3, delay: 1.4 + k * per, extra: ` stroke="${T.text}" stroke-width="1.5"` });
  }
  const ly = y0 + 7 * step + 24;
  c.text(x0, ly, 'Less', { size: 13, fill: T.muted, delay: 1 });
  T.sq.forEach((f, k) => c.rect(x0 + 44 + k * step, ly - 11, sz, sz, f, { rx: 2.5, delay: 1 + k * 0.05 }));
  c.text(x0 + 52 + 5 * step, ly, 'More', { size: 13, fill: T.muted, delay: 1.3 });
  c.rect(x0 + 120 + 5 * step, ly - 11, sz, sz, T.sq[4], { rx: 2.5, delay: 1.3, extra: ` stroke="${T.text}" stroke-width="1.5"` });
  c.text(x0 + 140 + 5 * step, ly, 'Longest streak', { size: 13, fill: T.muted, delay: 1.3 });

  const px = 1000;
  [
    ['Total contributions', fmtNum(data.calendar.total), span(days[0].date, days[days.length - 1].date)],
    ['Current streak', `${current.len} day${current.len === 1 ? '' : 's'}`, range(current)],
    ['Longest streak', `${longest.len} day${longest.len === 1 ? '' : 's'}`, range(longest)],
  ].forEach(([k, v, sub], i) => {
    const y = 96 + i * 66, d = 0.6 + i * 0.3;
    c.rect(px - 18, y - 10, 6, 52, i === 2 ? T.sq[4] : T.sq[2], { rx: 2, delay: d });
    c.text(px, y, k, { size: 14, fill: T.muted, delay: d });
    c.text(px, y + 26, v, { size: 24, weight: 700, delay: d + 0.1 });
    c.text(px, y + 46, sub, { size: 13, fill: T.muted, delay: d + 0.2 });
  });
  return c.svg();
}

async function projectsHeadingCard(T) {
  const c = card(1280, 110, T, 'Projects', { period: 12 });
  heading(c, 40, 64, '~/projects');
  c.text(268, 62, `${config.projects.length} repos I'm proud of`, { size: 17, fill: T.muted, delay: 0.4 });
  const rnd = rng('projects-strip');
  for (let k = 0; k < 30; k++) for (let r = 0; r < 3; r++) c.rect(770 + k * 16, 33 + r * 16, 12, 12, T.sq[Math.floor(rnd() * 5)], { rx: 2, delay: 0.2 + k * 0.03 + r * 0.03 });
  return c.svg();
}

async function projectCard(T, p, idx) {
  const c = card(630, 220, T, `${p.name}: ${p.description} (${p.language})`, { period: 12 });
  const rnd = rng('project-' + p.name);
  for (let k = 0; k < 8; k++) c.rect(598 - (7 - k) * 15, 30, 11, 11, T.sq[1 + Math.floor(rnd() * 4)], { rx: 2, delay: 0.1 + k * 0.05 + idx * 0.1 });
  c.add(icon(c, 'repos', 32, 30, 22, T.sq[3]));
  c.text(66, 49, clip(p.name, 26), { size: 23, weight: 700, delay: 0.2 });
  wrap(p.description, 52, 3).forEach((line, i) => c.text(32, 92 + i * 25, line, { size: 17, fill: T.muted, delay: 0.4 + i * 0.1 }));
  const y = 186;
  c.rect(32, y - 13, 14, 14, T.sq[3], { rx: 3, delay: 0.7 });
  c.text(54, y, p.language, { size: 16, delay: 0.75 });
  let x = 54 + p.language.length * W * 16 + 22;
  (p.tags ?? []).slice(0, 3).forEach((tag, i) => {
    const tw = tag.length * W * 14 + 18;
    if (x + tw > 600) return;
    c.rect(x, y - 19, tw, 26, T.sq[0], { rx: 5, delay: 0.8 + i * 0.1, extra: ` stroke="${T.border}"` });
    c.text(x + tw / 2, y - 1, tag, { size: 14, fill: T.muted, anchor: 'middle', delay: 0.85 + i * 0.1 });
    x += tw + 10;
  });
  return c.svg();
}

async function linkCard(T, l, idx) {
  const c = card(300, 84, T, l.label, { period: 12 });
  c.rect(16, 16, 52, 52, T.sq[0], { rx: 8, delay: 0.1 + idx * 0.15 });
  c.add(`<g${c.cls('p', 0.2 + idx * 0.15)}>${icon(c, l.icon, 28, 28, 28, T.text)}</g>`);
  c.text(84, 51, clip(l.label, 10), { size: 22, weight: 700, delay: 0.3 + idx * 0.15 });
  for (let k = 0; k < 3; k++) for (let r = 0; r < 3; r++)
    c.rect(246 + k * 11, 26 + r * 11, 8, 8, T.sq[(k + r) % 2 ? 2 : 3 + ((k * r) % 2)], { rx: 1.5, delay: 0.4 + idx * 0.15 + (k + r) * 0.06 });
  return c.svg();
}

async function footerCard(T) {
  const c = card(1280, 180, T, 'git push origin main: Everything up-to-date', { period: 12 });
  c.text(40, 58, '$', { size: 22, fill: T.sq[3], weight: 700, delay: 0.2 });
  [...'git push origin main'].forEach((ch, i) => c.text(40 + (2 + i) * W * 22, 58, ch, { size: 22, delay: 0.4 + i * 0.06 }));
  const bars = 40;
  for (let k = 0; k < bars; k++) c.rect(40 + k * 24, 82, 18, 18, T.sq[k < bars - 1 ? 3 : 4], { rx: 3, delay: 1.8 + k * 0.05 });
  c.text(1020, 97, `100% (${bars}/${bars}), done.`, { size: 17, fill: T.muted, delay: 3.9 });
  c.text(40, 146, 'Everything up-to-date', { size: 22, weight: 700, delay: 4.2 });
  return c.svg();
}

// ---------- write ----------

const cardsDir = new URL('profile/cards/', root);
await rm(cardsDir, { recursive: true, force: true });
await mkdir(cardsDir, { recursive: true });

const photos = { light: await photoPixels(40) };
photos.dark = photos.light;

const jobs = [
  ['header', (T) => headerCard(T, photos[T.id])],
  ['about', aboutCard],
  ['stack', stackCard],
  ['stats', statsCard],
  ['languages', languagesCard],
  ['streak', streakCard],
  ['projects', projectsHeadingCard],
  ...config.projects.map((p, i) => [`project-${i + 1}`, (T) => projectCard(T, p, i)]),
  ...config.links.map((l, i) => [`link-${i + 1}`, (T) => linkCard(T, l, i)]),
  ['footer', footerCard],
];

for (const [name, draw] of jobs)
  for (const T of Object.values(THEMES)) {
    const svg = await draw(T);
    // Self-check: librsvg rejects malformed XML, so every card must rasterise.
    await sharp(Buffer.from(svg)).png().toBuffer().catch((e) => {
      throw new Error(`${name}-${T.id}.svg is not a valid SVG: ${e.message}`);
    });
    await writeFile(new URL(`${name}-${T.id}.svg`, cardsDir), svg);
  }

const pic = (name, width, alt) =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`;
const linked = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
const langs = languageShares();
const t = data.totals;

const readme = [
  `<!-- Generated by profile/render.mjs. Edit profile/config.json instead. -->`,
  `<div align="center">`,
  '',
  pic('header', '100%', `${config.name}: ${config.role}, ${config.location}`),
  pic('about', '100%', 'About me: ' + config.about.map((a) => `${a.message} (${a.date})`).join('; ')),
  pic('stack', '100%', 'My stack: ' + config.stack.map((s) => s.name).join(', ')),
  pic('stats', '49%', `GitHub stats: ${t.commits} commits, ${t.prs} pull requests, ${t.issues} issues, ${t.stars} stars, ${t.repos} repos${SAMPLE ? ' (sample data)' : ''}`) +
    '\n' +
    pic('languages', '49%', 'Languages: ' + langs.map((l) => `${l.name} ${l.pct}%`).join(', ') + (SAMPLE ? ' (sample data)' : '')),
  pic('streak', '100%', `${fmtNum(data.calendar.total)} contributions in the last year, with my longest streak highlighted${SAMPLE ? ' (sample data)' : ''}`),
  pic('projects', '100%', 'Projects'),
  ...Array.from({ length: Math.ceil(config.projects.length / 2) }, (_, r) =>
    config.projects.slice(r * 2, r * 2 + 2).map((p, k) => linked(p.url, pic(`project-${r * 2 + k + 1}`, '49%', `${p.name}: ${p.description}`))).join('\n'),
  ),
  config.links.map((l, i) => linked(l.url, pic(`link-${i + 1}`, '23%', l.label))).join('\n'),
  pic('footer', '100%', 'git push origin main: Everything up-to-date'),
  '',
  `</div>`,
  '',
].join('\n');
await writeFile(new URL('README.md', root), readme);

console.log(`render: wrote ${jobs.length * 2} cards and README.md${SAMPLE ? ' (sample data)' : ''}.`);
