import { Impit } from 'impit';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ===== zone-archive.com — ZONE (z0ne) Flash-era cartoon archive =====
// Only the free TOUR pages on zone-preview.hentaikey.com are public:
//   /html/tour1.html  (106 cards)
//   /html/tour2.html  ( 53 cards)
//   /html/tour3.html  ( 20 cards)
//   tour4+ -> HTTP 500
// Each card is a tile: <a href="Name.jpg"> (full asset, MEMBERS ONLY -> 500)
//                      <a href="warning.html"><img src=".../images/thumbs/x.jpg" alt="...">
// The thumbnails ARE public (200 OK) and are the scrapeable public asset.
// Everything else sits behind hentaikey membership (warning.html).

const SITE = 'https://zone-archive.com';
const TOUR_BASE = 'https://www.zone-preview.hentaikey.com/html';
const THUMB_BASE = 'http://www.zone-preview.hentaikey.com/images/thumbs';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TOUR_PAGES = 3;

let _it = null;
const client = () => (_it ||= new Impit({ browser: 'chrome', cookieJar: true }));

async function fetchPage(url) {
  const r = await client().fetch(url, {
    headers: { 'user-agent': UA, accept: 'text/html,image/*', referer: SITE + '/' },
    redirect: 'follow',
  });
  return { status: r.status, text: await r.text(), url };
}

function decodeEntities(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&nbsp;/g, ' ');
}

const abs = (u) => {
  if (!u) return null;
  if (/^https?:/i.test(u)) return u;
  if (u.startsWith('./')) return TOUR_BASE + '/' + u.slice(2);
  if (u.startsWith('/')) return 'https://www.zone-preview.hentaikey.com' + u;
  return TOUR_BASE + '/' + u;
};

// Cards are the public thumbnails in /images/thumbs/. Some tiles also carry a
// (members-only) full-size anchor we can name, most do not — derive from the thumb name.
function parseTour(html) {
  const cards = [];
  const seen = new Set();

  // 1. full-size anchors present on this page: <a href="Name.jpg">
  const fulls = new Map(); // base(lower) -> name
  for (const m of String(html).matchAll(/<a[^>]+href="([^"]+\.(?:jpe?g|png|gif|webp))"[^>]*>/gi)) {
    const name = m[1];
    if (name === 'warning.html') continue;
    fulls.set(name.replace(/\.[^.]+$/, '').toLowerCase(), name);
  }

  // 2. every public thumb image
  for (const m of String(html).matchAll(/<img[^>]+src="([^"]+)"/gi)) {
    const src = abs(m[1]);
    if (!src || !/\/images\/thumbs\//i.test(src)) continue;
    if (seen.has(src.toLowerCase())) continue;
    seen.add(src.toLowerCase());
    const base = src.split('/').pop().replace(/\.[^.]+$/, '');
    const fullName = fulls.get(base.toLowerCase()) || `${base}.jpg`;
    cards.push({
      name: fullName,
      url: abs(fullName),
      thumb: src.replace(/^https:\/\//, 'http://'),
      alt: null,
    });
  }
  return cards;
}

async function tourCards(page) {
  const p = Math.max(1, Math.min(TOUR_PAGES, Number(page) || 1));
  const u = `${TOUR_BASE}/tour${p}.html`;
  const { status, text } = await fetchPage(u);
  if (status !== 200) return { status, cards: [], url: u };
  return { status, cards: parseTour(text), url: u };
}

async function allCards() {
  const out = [];
  for (let p = 1; p <= TOUR_PAGES; p++) {
    const { cards } = await tourCards(p);
    out.push(...cards);
  }
  const seen = new Set();
  return out.filter(c => { const k = c.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

function findCard(list, { url, name } = {}) {
  const q = name || url;
  if (!q) return null;
  const base = String(q).split('/').pop().toLowerCase();
  return list.find(c => c.name.toLowerCase() === base)
    || list.find(c => c.name.toLowerCase().replace(/\.(jpe?g|png|gif)$/i, '') === base.replace(/\.(jpe?g|png|gif)$/i, ''));
}

const extOf = (u, ct) => {
  const m = String(u).match(/\.(webp|jpg|jpeg|png|gif)(?:\?|$)/i);
  if (m) return m[1].toLowerCase().replace('jpeg', 'jpg');
  if (ct && ct.includes('webp')) return 'webp';
  if (ct && ct.includes('png')) return 'png';
  if (ct && ct.includes('gif')) return 'gif';
  return 'jpg';
};

const api = {
  name: 'zonearchive',

  // GET /zonearchive/home?page=1   (tour page 1..3)
  async home({ page = 1 } = {}) {
    const p = Math.max(1, Math.min(TOUR_PAGES, Number(page) || 1));
    const { cards, url } = await tourCards(p);
    return {
      site: 'zonearchive',
      page: p,
      pages: TOUR_PAGES,
      url,
      cards: cards.map(c => ({ name: c.name, thumb: c.thumb, url: c.url })),
      next: p < TOUR_PAGES ? p + 1 : null,
      note: 'full-size assets are members-only; thumbnails are the public assets',
    };
  },

  // GET /zonearchive/search?q=name   (no site search — filter the public tour index)
  async search({ q = '' } = {}) {
    const list = await allCards();
    const needle = String(q || '').toLowerCase().trim();
    const hits = needle ? list.filter(c => c.name.toLowerCase().includes(needle)) : list;
    return {
      site: 'zonearchive',
      query: q,
      total: hits.length,
      cards: hits.map(c => ({ name: c.name, thumb: c.thumb, url: c.url })),
    };
  },

  // GET /zonearchive/detail?url=<full url>   or  ?name=Name.jpg
  async detail({ url, name } = {}) {
    const list = await allCards();
    const c = findCard(list, { url, name });
    if (!c) return { error: 'card tidak ditemukan (pakai ?name=Name.jpg atau ?url=)', name: name || url };
    return {
      site: 'zonearchive',
      name: c.name,
      url: c.url,
      thumb: c.thumb,
      title: c.name.replace(/\.[^.]+$/, ''),
    };
  },

  // GET /zonearchive/download?name=Name.jpg&index=0&all=1&max=10&src=thumb|full
  //   src=thumb (default) -> public thumbnail
  //   src=full            -> attempts the members-only asset (500 unless you have access)
  async download({ url, name, index = 0, all = 0, max = 10, src = 'thumb' } = {}) {
    let targets;
    if (/tour\d+\.html/i.test(String(url || ''))) {
      const pg = Number((String(url).match(/tour(\d+)/i) || [])[1] || 1);
      const { cards } = await tourCards(pg);
      targets = cards;
    } else if (url || name) {
      const d = await api.detail({ url, name });
      if (d.error) return d;
      targets = [{ name: d.name, url: d.url, thumb: d.thumb }];
    } else {
      targets = await allCards();
    }
    if (!targets.length) return { error: 'tidak ada image' };

    const wanted = (all === true || String(all) === '1' || all === 1)
      ? targets.slice(0, Math.max(1, Number(max) || 10))
      : [targets[Math.min(Math.max(0, Number(index) || 0), targets.length - 1)]];

    const outDir = path.join(os.tmpdir(), 'zonearchive');
    fs.mkdirSync(outDir, { recursive: true });
    const files = [];
    for (const c of wanted) {
      const link = src === 'full' ? c.url : c.thumb;
      if (!link) { files.push({ name: c.name, error: 'tidak ada thumb' }); continue; }
      try {
        const r = await client().fetch(link, { headers: { 'user-agent': UA, referer: TOUR_BASE + '/' } });
        if (r.status !== 200) { files.push({ name: c.name, status: r.status, error: 'asset privat (members only)', url: link }); continue; }
        const buf = Buffer.from(await r.arrayBuffer());
        const ext = extOf(link, r.headers.get('content-type'));
        const base = String(c.name).replace(/\.[^.]+$/, '').replace(/[^\w.\-]+/g, '_');
        const fp = path.join(outDir, `za-${base}.${ext}`);
        fs.writeFileSync(fp, buf);
        files.push({ name: c.name, file: fp, bytes: buf.length, url: link });
      } catch (e) {
        files.push({ name: c.name, error: e.message, url: link });
      }
    }
    return { site: 'zonearchive', src, files };
  },
};

export default api;
