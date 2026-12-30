import { Impit } from 'impit';
import { load } from 'cheerio';

const BASE = 'https://www.pornhub.com';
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
        headers: { accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'accept-language': 'en-US,en;q=0.9', 'user-agent': UA },
        redirect: 'follow',
      });
      if (r.status === 200) return await r.text();
    } catch (e) { /* retry */ }
    await sleep(1500 * a);
  }
  return null;
}

function parseCards($) {
  const out = [];
  $('li.videoBox, li.pcVideoListItem.videoblock').each((_, el) => {
    const $el = $(el);
    const href = $el.find('a[href*="view_video.php"]').first().attr('href');
    if (!href) return;
    out.push({
      videoId: $el.attr('data-video-id') || null,
      viewkey: href.match(/viewkey=([\w]+)/)?.[1] || null,
      title: $el.find('[class*="title"]').first().text().replace(/\s+/g, ' ').trim(),
      url: BASE + href,
      duration: $el.find('.duration, [class*="duration"]').first().text().trim(),
      thumb: $el.find('img').first().attr('src') || $el.find('img').first().attr('data-thumb_url') || null,
      views: $el.find('.views var, [class*="view"]').first().text().trim() || null,
    });
  });
  return out;
}

function parseNext($) {
  const href = $('a.orangeButton:contains("Next"), a[rel="next"], li.next a, a.nextButton').first().attr('href');
  return href ? BASE + href : null;
}

function extractFlashvars(html) {
  const i = html.indexOf('flashvars_');
  if (i < 0) return null;
  const s = html.indexOf('{', i);
  if (s < 0) return null;
  // string-aware brace scan
  let depth = 0, end = -1, inStr = false, esc = false;
  for (let j = s; j < html.length; j++) {
    const c = html[j];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { end = j; break; } }
  }
  if (end < 0) return null;
  const unesc = html.slice(s, end + 1).replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
  try { return JSON.parse(unesc); } catch {}
  // fallback: some string values contain raw HTML; extract mediaDefinitions array separately
  const key = '"mediaDefinitions":';
  const mi = unesc.indexOf(key);
  if (mi < 0) return null;
  const arr = unesc.slice(mi + key.length);
  let d = 0, e2 = -1, is2 = false, es = false;
  for (let j = 0; j < arr.length; j++) {
    const c = arr[j];
    if (is2) {
      if (es) es = false;
      else if (c === '\\') es = true;
      else if (c === '"') is2 = false;
      continue;
    }
    if (c === '"') is2 = true;
    else if (c === '[') d++;
    else if (c === ']') { d--; if (d === 0) { e2 = j; break; } }
  }
  if (e2 < 0) return null;
  try { return { mediaDefinitions: JSON.parse(arr.slice(0, e2 + 1)) }; } catch { return null; }
}

function parseDetail(html) {
  const $ = load(html);
  let media = [];
  const fv = extractFlashvars(html);
  if (fv?.mediaDefinitions) {
    media = fv.mediaDefinitions
      .filter(m => m.videoUrl)
      .map(m => ({ quality: String(m.quality), format: m.format, url: m.videoUrl }));
  } else {
    const raw = html.match(/"mediaDefinitions":\[.*?\](?=,")/s)?.[0];
    if (raw) { try { media = JSON.parse(raw).map(m => ({ quality: String(m.quality), format: m.format, url: m.videoUrl })); } catch {} }
  }
  const txt = (sel) => $(sel).first().text().replace(/\s+/g, ' ').trim() || null;
  const viewsText = txt('[itemprop="interactionCount"]') || txt('.count') || null;
  return {
    title: txt('h1[itemprop="name"], h1.title'),
    description: txt('.video-description, [class*="description"]')?.slice(0, 500) || null,
    duration: txt('.duration'),
    views: viewsText,
    likes: txt('.votesUp, [class*="voteUp"]'),
    dislikes: txt('.votesDown'),
    tags: [...new Set($('.video-tags a, a.tag, a[href*="/video?c="]').map((_, a) => $(a).text().replace(/\s+/g, ' ').trim()).get())].filter(Boolean).slice(0, 25),
    related: parseCards($).slice(0, 40),
    media,
  };
}

// ---- public API of this plugin ----

const num = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; };

export async function home(params = {}) {
  const page = num(params.page, 1);
  const url = page > 1 ? `${BASE}/video?page=${page}` : `${BASE}/`;
  const h = await get(url);
  if (!h) return { error: 'fetch failed' };
  const $ = load(h);
  return { page, cards: parseCards($), next: parseNext($) };
}

export async function search(params = {}) {
  const q = params.q || 'xxx';
  const page = num(params.page, 1);
  const maxPages = num(params.maxPages, 1);
  const pages = [];
  let url = page > 1 ? `${BASE}/video/search?search=${encodeURIComponent(q)}&page=${page}` : `${BASE}/video/search?search=${encodeURIComponent(q)}`;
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
  let viewkey = params.viewkey || params.id || null;
  // allow a full video URL (e.g. https://www.pornhub.com/view_video.php?viewkey=ph...)
  if (!viewkey && url) viewkey = url.match(/viewkey=([\w]+)/)?.[1] || null;
  if (!url) {
    if (!viewkey) return { error: 'url or viewkey required' };
    url = `${BASE}/view_video.php?viewkey=${viewkey}`;
  }
  const h = await get(url);
  if (!h) return { error: 'fetch failed', url, viewkey };
  return { viewkey: viewkey || url.match(/viewkey=([\w]+)/)?.[1] || null, url, ...parseDetail(h) };
}

export default { name: 'pornhub', home, search, detail };
