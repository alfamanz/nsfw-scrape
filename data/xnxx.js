import { Impit } from 'impit';
import { load } from 'cheerio';

const BASE = 'https://www.xnxx.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let _it = null;
function client() {
  if (!_it) _it = new Impit({ browser: 'chrome' });
  return _it;
}

export async function get(url) {
  for (let a = 1; a <= 3; a++) {
    try {
      const r = await client().fetch(url, {
        headers: {
          accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
          'accept-language': 'en-US,en;q=0.9',
          'user-agent': UA,
          referer: BASE + '/',
        },
        redirect: 'follow',
      });
      if (r.status === 200) return await r.text();
    } catch (e) { /* retry */ }
    await sleep(1500 * a);
  }
  return null;
}

function abs(href) {
  if (!href) return null;
  return href.startsWith('http') ? href : BASE + href;
}

function parseCards($) {
  const out = [];
  $('div.thumb-block').each((_, el) => {
    const $el = $(el);
    const $a = $el.find('.thumb a').first();
    const href = $a.attr('href');
    if (!href) return;
    const $img = $a.find('img').first();
    const $under = $el.find('.thumb-under');
    const titleEl = $under.find('p a').first();
    const meta = $under.find('p.metadata').first().text().replace(/\s+/g, ' ').trim();
    const idMatch = href.match(/\/video-([a-z0-9]+)\//i);
    out.push({
      id: idMatch?.[1] || $img.attr('data-videoid') || null,
      title: (titleEl.attr('title') || titleEl.text() || $a.attr('title') || $img.attr('alt') || '').replace(/\s+/g, ' ').trim() || null,
      url: abs(href),
      thumb: $img.attr('data-src') || $img.attr('src') || null,
      preview: $img.attr('data-pvv') || null,
      uploader: $el.find('.uploader .name').first().text().trim() || null,
      meta,
      duration: meta.match(/(\d+\s*(?:min|sec|hour)s?)/i)?.[1] || null,
      quality: meta.match(/(\d{3,4}p)/i)?.[1] || null,
      views: meta.match(/([\d.]+[KMB]?)\s*👁|([\d.]+[KMB]?)\s*(?=\d)/)?.[0]?.trim() || null,
    });
  });
  return out;
}

function parseNext($) {
  // explicit next control
  let href = $('a.next, a[rel="next"], a.no-page.next').first().attr('href');
  if (href) return abs(href);
  // pagination: the link right after the active/current one
  const links = $('.pagination a, ul.pagination a').toArray();
  for (let i = 0; i < links.length; i++) {
    const $a = $(links[i]);
    if ($a.is('.active, .current') || ($a.attr('href') || '') === '') {
      const h = $(links[i + 1]).attr('href');
      if (h) return abs(h);
    }
  }
  return null;
}

// ---- detail: pull video stream urls from the player page ----

function extractStreams(html) {
  const streams = {};
  // html5player.setVideoUrlHigh('...') / setVideoUrlHLS / setVideoUrlLow / HD / SD
  const patterns = {
    hls: /setVideoUrlHLS\(['"]([^'"]+)['"]\)/,
    high: /setVideoUrl(?:High|HD)\(['"]([^'"]+)['"]\)/,
    low: /setVideoUrl(?:Low|SD)\(['"]([^'"]+)['"]\)/,
  };
  const unesc = (s) => s.replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
  for (const [k, re] of Object.entries(patterns)) {
    const m = html.match(re);
    if (m) streams[k] = unesc(m[1]);
  }
  // JSON-LD contentUrl fallback
  if (!streams.high && !streams.hls) {
    const ld = html.match(/"contentUrl"\s*:\s*"([^"]+)"/);
    if (ld) streams.high = unesc(ld[1]);
  }
  // Broad scan: collect every mp4/m3u8 URL and label by quality in the path/name.
  const all = new Set();
  const urls = html.match(/https?:[^"'\\\s]+\.(?:mp4|m3u8)[^"'\\\s]*/gi) || [];
  for (const raw of urls) {
    const u = unesc(raw);
    all.add(u);
    if (/\.m3u8/i.test(u) && !streams.hls) streams.hls = u;
    const q = u.match(/(?:video_|[_/])(\d{3,4})p\.(?:mp4|m3u8)/i)?.[1];
    if (q && !streams[q + 'p']) streams[q + 'p'] = u;
  }
  streams.all = [...all].slice(0, 25);
  return streams;
}

function parseDetail(html) {
  const $ = load(html);
  const txt = (sel) => $(sel).first().text().replace(/\s+/g, ' ').trim() || null;

  // metadata block (duration / views / quality / rating)
  const meta = $('span.metadata, .video-infos .metadata, #video-content .metadata').first().text().replace(/\s+/g, ' ').trim();

  const tags = [...new Set(
    $('.video-tags a, a[href*="/tags/"], a[href*="/video-categories/"], .is-keyword a')
      .map((_, a) => $(a).text().replace(/\s+/g, ' ').trim()).get()
  )].filter(Boolean).slice(0, 30);

  return {
    title: txt('h2.page-title, h1.page-title, .video-content h2') || txt('title')?.replace(/\s*-\s*XNXX\.COM.*$/i, ''),
    uploader: txt('.video-content .uploader .name, .username-link, a[href*="/porn-maker/"]'),
    duration: meta.match(/(\d+\s*(?:min|sec|hour)s?)/i)?.[1] || txt('.duration') || null,
    quality: meta.match(/(\d{3,4}p)/i)?.[1] || null,
    views: txt('.video-infos .views, span[data-role="views"]') || meta.match(/([\d.,]+[KMB]?)\s*👁/)?.[1] || null,
    rating: meta.match(/(\d+%)/)?.[1] || null,
    tags,
    description: txt('.video-description, #video-content .description')?.slice(0, 600) || null,
    thumb: $('meta[property="og:image"]').attr('content') || null,
    related: parseCards($).slice(0, 40),
    streams: extractStreams(html),
  };
}

// ---- public API of this plugin ----

const num = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; };

export async function home(params = {}) {
  const page = num(params.page, 1);
  // XNXX homepage is lazy-loaded via JS (empty in static HTML);
  // use the server-rendered /best feed instead.
  let url = `${BASE}/best`;
  if (page > 1) {
    const h0 = await get(url);
    if (h0) {
      const $0 = load(h0);
      const pagHref = $0('.pagination a[href*="/best/"]').first().attr('href');
      const m = pagHref?.match(/(\/best\/[^/]+)\//);
      if (m) url = `${BASE}${m[1]}/${page - 1}`;
    }
  }
  const h = await get(url);
  if (!h) return { error: 'fetch failed' };
  const $ = load(h);
  return { page, feed: 'best', cards: parseCards($), next: parseNext($) };
}

export async function search(params = {}) {
  const q = params.q || 'xxx';
  const page = num(params.page, 1);
  const maxPages = num(params.maxPages, 1);
  const pages = [];
  // XNXX pagination is offset-based: displayed page N lives at /search/<q>/<N-1> (page 1 = no suffix)
  let url = page > 1 ? `${BASE}/search/${encodeURIComponent(q)}/${page - 1}` : `${BASE}/search/${encodeURIComponent(q)}`;
  for (let p = 0; p < maxPages && url; p++) {
    const h = await get(url);
    if (!h) break;
    const $ = load(h);
    const cards = parseCards($);
    const next = parseNext($);
    pages.push({ page: page + p, url, cards, next });
    url = next;
    if (url) await sleep(1000 + Math.random() * 1000);
  }
  return { query: q, pages };
}

export async function detail(params = {}) {
  let url = params.url || null;
  const id = params.id || params.viewkey || null;
  if (!url) {
    if (!id) return { error: 'url required (e.g. https://www.xnxx.com/video-1j3kx7c2/alone_time_with_friends_mom)' };
    const slug = id.startsWith('video-') ? id : `video-${id}`;
    url = `${BASE}/${slug}`;
  }
  const h = await get(url);
  if (!h) return { error: 'fetch failed', url };
  return { url, id: id || url.match(/\/video-([a-z0-9]+)\//i)?.[1] || null, ...parseDetail(h) };
}

export default { name: 'xnxx', home, search, detail };
