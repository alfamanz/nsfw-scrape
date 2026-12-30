import { Impit } from 'impit';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ===== e-hentai.org — gallery doujinshi/manga/manga (pure impit, no browser) =====
// home    : https://e-hentai.org/                      (25 gallery / page, cursor pagination)
// search  : https://e-hentai.org/?f_search=<q>          (supports e-hentai advanced search syntax)
// tag     : https://e-hentai.org/tag/<namespace>:<tag>  (e.g. tag/cosplay, tag/female:elf)
// detail  : https://e-hentai.org/g/<gid>/<token>/       -> metadata + tags + image-page links
//           image page: https://e-hentai.org/s/<hash>/<gid>-<order>  -> <img id="img" src=...>
// download: image page -> direct image (webp/jpg) -> saves to tmp
//
// Pagination note: e-hentai has NO ?page=N. It uses a cursor: ?next=<gid> (or ?f_search=..&next=<gid>).
// The page exposes  var nexturl="..."  and  <a id="unext" href="...">Next</a>.
// We expose ?page=N (walks the cursor chain) and ?next=<cursor-url> (direct, no walk).

const SITE = 'https://e-hentai.org';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let _it = null;
const client = () => (_it ||= new Impit({ browser: 'chrome', cookieJar: true }));

async function fetchPage(url, referer) {
  const r = await client().fetch(url, {
    headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', referer: referer || SITE + '/' },
    redirect: 'follow',
  });
  return { status: r.status, text: await r.text() };
}

function decodeHtml(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#8211;|&ndash;/g, '–').replace(/&#8212;|&mdash;/g, '—')
    .replace(/&#8220;|&ldquo;/g, '"').replace(/&#8221;|&rdquo;/g, '"')
    .replace(/&#039;|&apos;|&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ').trim();
}

const stripTags = (s) => decodeHtml(String(s || '').replace(/<[^>]*>/g, ' '));

// extract the next-page URL from a listing page ('' if none)
function nextUrlOf(html) {
  const m = String(html).match(/var nexturl="([^"]*)"/);
  if (m && m[1]) return m[1].replace(/&amp;/g, '&');
  const a = String(html).match(/<a id="unext" href="([^"]+)"/);
  if (a && a[1]) return a[1].replace(/&amp;/g, '&');
  return '';
}

// walk the cursor chain `page-1` times from a base listing URL (cached per base+page)
const _cursorCache = new Map();
async function pageUrl(base, page) {
  const want = Math.max(1, Number(page) || 1);
  if (want === 1) return base;
  let cur = base;
  let idx = 1;
  while (idx < want) {
    const ck = `${base}|${idx}`;
    if (_cursorCache.has(ck)) {
      cur = _cursorCache.get(ck);
    } else {
      const { text } = await fetchPage(cur);
      const nx = nextUrlOf(text);
      _cursorCache.set(ck, nx);
      cur = nx;
    }
    if (!cur) return '';
    idx++;
  }
  return cur;
}

function parseCard(tr) {
  const linkM = tr.match(/href="(https:\/\/e-hentai\.org\/g\/(\d+)\/([a-z0-9]+)\/)"/);
  if (!linkM) return null;
  const titleM = tr.match(/class="glink">([\s\S]*?)<\/div>/);
  const title = titleM ? stripTags(titleM[1]) : (decodeHtml((tr.match(/alt="([^"]*)"/) || [])[1]));
  const catM = tr.match(/class="cn ct\d+"[^>]*>([^<]+)</);
  const tags = [...tr.matchAll(/class="gt" title="([^"]+)"/g)].map(m => decodeHtml(m[1]));
  const pagesM = tr.match(/<div>\s*(\d+)\s*pages?\s*<\/div>/i);
  const thumbM = tr.match(/src="(https:\/\/ehgt\.org\/[^"]+)"/);
  const postedM = tr.match(/id="posted_\d+"[^>]*>([^<]+)</);
  const gid = linkM[2];
  return {
    id: gid,
    token: linkM[3],
    url: linkM[1],
    title,
    category: catM ? decodeHtml(catM[1]) : null,
    pages: pagesM ? Number(pagesM[1]) : null,
    tags,
    thumb: thumbM ? thumbM[1] : null,
    posted: postedM ? decodeHtml(postedM[1]) : null,
  };
}

function parseCards(html) {
  const cards = [];
  const rows = String(html).split('<tr>');
  for (const tr of rows) {
    if (!tr.includes('gl3c glname')) continue;
    const c = parseCard(tr);
    if (c) cards.push(c);
  }
  return cards;
}

function normInput({ url, id, token } = {}) {
  if (url) {
    const m = String(url).match(/e-hentai\.org\/g\/(\d+)\/([a-z0-9]+)/i);
    if (m) return { gid: m[1], token: m[2], url: `${SITE}/g/${m[1]}/${m[2]}/` };
    if (/^\d+$/.test(String(url))) return { gid: String(url), token: token || 'x', url: null };
  }
  if (id) {
    const m = String(id).match(/(\d+)\/([a-z0-9]+)/);
    if (m) return { gid: m[1], token: m[2], url: `${SITE}/g/${m[1]}/${m[2]}/` };
    return { gid: String(id), token: token || 'x', url: null };
  }
  return null;
}

// parse a gallery detail page
function parseGallery(html, url) {
  const gidM = url.match(/\/g\/(\d+)\/([a-z0-9]+)/) || String(html).match(/\/g\/(\d+)\/([a-z0-9]+)/);
  const titleM = html.match(/<h1 id="gn">([\s\S]*?)<\/h1>/);
  const catM = html.match(/<div class="cs cta"[^>]*>([^<]+)<\/div>/) || html.match(/<div class="cn ct\d+"[^>]*>([^<]+)<\/div>/);
  const uploaderM = html.match(/e-hentai\.org\/uploader\/([^"]+)">([^<]+)</);

  const metas = {};
  for (const m of html.matchAll(/<td class="gdt1">\s*([^<:]+):\s*<\/td>\s*<td class="gdt2"[^>]*>([\s\S]*?)<\/td>/g)) {
    metas[decodeHtml(m[1]).toLowerCase()] = stripTags(m[2]);
  }
  const ratingM = html.match(/id="rating_label"[^>]*>([^<]+)</);
  const favM = html.match(/id="favcount"[^>]*>([^<]+)</);
  const pagesM = html.match(/(\d+)\s*pages?\s*</i) || (metas['length'] || '').match(/(\d+)\s*pages?/i);
  const showingM = html.match(/Showing\s+\d+\s*-\s*(\d+)\s+of\s+(\d+)\s+images/i);

  // tags: each tag is <div id="td_<ns>:<tag>" ...> — id is already namespace-qualified
  const tags = {};
  for (const m of html.matchAll(/<div id="td_([^"]+)"/g)) {
    const t = decodeHtml(m[1]);
    const i = t.indexOf(':');
    if (i > 0) {
      const ns = t.slice(0, i);
      const val = t.slice(i + 1).replace(/_/g, ' ');
      if (!(tags[ns] ||= []).includes(val)) tags[ns].push(val);
    }
  }

  // image page links (page 1 of the gallery; 20 per page)
  const imagePages = [];
  for (const m of html.matchAll(/href="(https:\/\/e-hentai\.org\/s\/[a-z0-9]+\/\d+-\d+)"/g)) {
    const u = m[1];
    if (!imagePages.includes(u)) imagePages.push(u);
  }
  // page-count / pager links  ?p=N
  const pageNums = [...new Set([...html.matchAll(/\?p=(\d+)"/g)].map(m => Number(m[1])))].sort((a, b) => a - b);
  const lastPage = pageNums.length ? pageNums[pageNums.length - 1] : 0;

  return {
    gid: gidM ? gidM[1] : null,
    token: gidM ? gidM[2] : null,
    title: titleM ? stripTags(titleM[1]) : null,
    category: catM ? decodeHtml(catM[1]) : null,
    uploader: uploaderM ? decodeHtml(uploaderM[2]) : null,
    uploader_url: uploaderM ? `https://e-hentai.org/uploader/${uploaderM[1]}` : null,
    posted: metas['posted'] || null,
    language: metas['language'] || null,
    file_size: metas['file size'] || null,
    length: metas['length'] || null,
    parent: metas['parent'] || null,
    favorited: favM ? decodeHtml(favM[1]) : (metas['favorited'] || null),
    rating: ratingM ? decodeHtml(ratingM[1]).replace(/^Average:\s*/i, '') : null,
    pages: pagesM ? Number(pagesM[1]) : (showingM ? Number(showingM[2]) : null),
    images_per_page: 20,
    last_page: lastPage,
    tags,
    image_pages: imagePages, // first page's image-page links (20)
  };
}

async function resolveImageUrl(imgPageUrl) {
  const { status, text } = await fetchPage(imgPageUrl);
  if (status !== 200) throw new Error(`image page status ${status}`);
  const m = text.match(/<img id="img"[^>]+src="([^"]+)"/);
  if (!m) {
    // gif/animated or rate-limit page
    const alt = text.match(/id="img"[^>]*src="([^"]+)"/);
    if (alt) return alt[1];
    throw new Error('img src tidak ditemukan (rate-limit / removed)');
  }
  return m[1].replace(/&amp;/g, '&');
}

const extOf = (u, ct) => {
  const m = String(u).match(/\.(webp|jpg|jpeg|png|gif)(?:\?|$)/i);
  if (m) return m[1].toLowerCase();
  if (ct && ct.includes('webp')) return 'webp';
  if (ct && ct.includes('png')) return 'png';
  if (ct && ct.includes('gif')) return 'gif';
  return 'jpg';
};

const api = {
  name: 'ehentai',

  // GET /ehentai/home?page=1   (page via cursor chain, or ?next=<cursor url>)
  async home({ page = 1, next } = {}) {
    let url;
    if (next) url = String(next).startsWith('http') ? next : `${SITE}/?${String(next).replace(/^\?/, '')}`;
    else url = await pageUrl(`${SITE}/`, page);
    if (!url) return { site: 'ehentai', page: Number(page), cards: [], next: null };
    const { status, text } = await fetchPage(url);
    if (status !== 200) return { error: `status ${status}`, url };
    return { site: 'ehentai', page: Number(page), url, cards: parseCards(text), next: nextUrlOf(text) || null };
  },

  // GET /ehentai/search?q=cosplay&page=1   (e-hentai advanced syntax supported, e.g. q="language:english tag:cosplay")
  async search({ q = '', page = 1, next } = {}) {
    let url;
    if (next) url = String(next).startsWith('http') ? next : `${SITE}/?${String(next).replace(/^\?/, '')}`;
    else url = await pageUrl(`${SITE}/?f_search=${encodeURIComponent(q)}`, page);
    if (!url) return { site: 'ehentai', query: q, page: Number(page), cards: [], next: null };
    const { status, text } = await fetchPage(url);
    if (status !== 200) return { error: `status ${status}`, url };
    return { site: 'ehentai', query: q, page: Number(page), url, cards: parseCards(text), next: nextUrlOf(text) || null };
  },

  // GET /ehentai/tag?tag=cosplay&page=1   (tag may be "cosplay" or "female:elf" or "language:english")
  async tag({ tag = '', page = 1, next } = {}) {
    if (!tag) return { error: 'butuh ?tag=' };
    let base;
    let url;
    if (next) {
      url = String(next).startsWith('http') ? next : `${SITE}/?${String(next).replace(/^\?/, '')}`;
    } else {
      const t = tag.includes(':') ? tag : `tag:${tag}`;
      base = `${SITE}/tag/${encodeURIComponent(t)}`;
      url = await pageUrl(base, page);
    }
    if (!url) return { site: 'ehentai', tag, page: Number(page), cards: [], next: null };
    const { status, text } = await fetchPage(url);
    if (status !== 200) return { error: `status ${status}`, url };
    return { site: 'ehentai', tag, page: Number(page), url, cards: parseCards(text), next: nextUrlOf(text) || null };
  },

  // GET /ehentai/detail?url=https://e-hentai.org/g/<gid>/<token>/   (or ?id=<gid>/<token>)
  //   ?images=first|all|none  resolve direct image URLs (default: first page = 20)
  //   ?p=N                    read a specific gallery page (pagination of image thumbs)
  async detail({ url, id, images = 'first', p } = {}) {
    const n = normInput({ url, id });
    if (!n) return { error: 'butuh ?url=https://e-hentai.org/g/<gid>/<token>/' };
    if (!n.url) {
      // we only have a gid — resolve the token from the gallery URL redirect
      const r = await client().fetch(`${SITE}/g/${n.gid}`, { headers: { 'user-agent': UA, referer: SITE + '/' }, redirect: 'follow' });
      const finalUrl = r.url || '';
      const m = String(finalUrl).match(/\/g\/(\d+)\/([a-z0-9]+)/i);
      if (!m) return { error: 'token tidak bisa di-resolve, pakai ?url= lengkap' };
      n.token = m[2]; n.url = `${SITE}/g/${m[1]}/${m[2]}/`;
    }
    const pageIdx = Math.max(0, Number(p || 0));
    const target = pageIdx > 0 ? `${n.url}?p=${pageIdx}` : n.url;
    const { status, text } = await fetchPage(target);
    if (status !== 200) return { error: `status ${status}`, url: target };

    const g = parseGallery(text, n.url);
    g.url = n.url;
    g.page = pageIdx;

    if (images === 'none') return { site: 'ehentai', ...g };

    // collect image page links to resolve (current page only when ?p= given, otherwise p0..last)
    let pages = [...g.image_pages];
    if (images === 'all') {
      for (let i = 1; i <= g.last_page; i++) {
        const r = await fetchPage(`${n.url}?p=${i}`);
        if (r.status !== 200) continue;
        for (const m of r.text.matchAll(/href="(https:\/\/e-hentai\.org\/s\/[a-z0-9]+\/\d+-\d+)"/g)) {
          if (!pages.includes(m[1])) pages.push(m[1]);
        }
      }
    }

    const resolved = [];
    for (const ip of pages) {
      try {
        resolved.push({ page: ip, image: await resolveImageUrl(ip) });
      } catch (e) {
        resolved.push({ page: ip, error: e.message });
      }
    }
    g.images = resolved;
    return { site: 'ehentai', ...g };
  },

  // GET /ehentai/download?url=<gallery url>&index=0&all=0&max=20
  //   all=1 -> download up to max images (default 20), index -> single image page index
  async download({ url, id, index = 0, all = 0, max = 20 } = {}) {
    const d = await api.detail({ url, id, images: 'all' });
    if (d.error) return d;
    const imgs = d.images || [];
    if (!imgs.length) return { error: 'tidak ada image', id: d.gid };
    const wanted = (all === true || String(all) === '1' || all === 1)
      ? imgs.slice(0, Math.max(1, Number(max) || 20)).map((_, i) => i)
      : [Math.min(Math.max(0, Number(index) || 0), imgs.length - 1)];

    const outDir = path.join(os.tmpdir(), 'ehentai');
    fs.mkdirSync(outDir, { recursive: true });
    const files = [];
    for (const i of wanted) {
      const it = imgs[i];
      if (!it || !it.image) { files.push({ index: i, error: (it && it.error) || 'no image' }); continue; }
      try {
        const r = await client().fetch(it.image, { headers: { 'user-agent': UA, referer: it.page } });
        const buf = Buffer.from(await r.arrayBuffer());
        const ext = extOf(it.image, r.headers.get('content-type'));
        const fp = path.join(outDir, `ehentai-${d.gid}-${String(i + 1).padStart(3, '0')}.${ext}`);
        fs.writeFileSync(fp, buf);
        files.push({ index: i, file: fp, bytes: buf.length, image: it.image });
      } catch (e) {
        files.push({ index: i, error: e.message });
      }
    }
    return { site: 'ehentai', id: d.gid, title: d.title, files };
  },
};

export default api;
