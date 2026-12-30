import { Impit } from 'impit';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ===== dlsite.com — 同人ゲーム/ボイス/ASMR (L2D・eroge・ASMR) — pure Node =====
// Listings : /maniax/fsr (search + filters)  -> cards (RJ, title, thumb, circle, price)
// Detail   : /maniax/work/=/product_id/RJxxx.html -> schema.org Product JSON-LD
//            -> name, sku(RJ), brand(circle), price, sample CG images, rating
// Media    : free sample CG images (img.dlsite.jp). Full works are paid.

const SITE = 'https://www.dlsite.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let _it = null;
const client = () => (_it ||= new Impit({ browser: 'chrome', cookieJar: true }));

async function fetchHtml(url) {
  const r = await client().fetch(url, {
    headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', referer: SITE + '/maniax/' },
    redirect: 'follow',
  });
  return { status: r.status, text: await r.text() };
}

function decodeEntities(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#8211;|&ndash;/g, '–').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&nbsp;/g, ' ').trim();
}

// parse listing cards from fsr HTML
function parseCards(html) {
  const cards = [];
  const parts = String(html).split('data-list_item_product_id="');
  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i];
    const rj = (seg.match(/^([A-Z]{2}\d{6,8})/) || [])[1];
    if (!rj) continue;
    const title = decodeEntities((seg.match(/alt="([^"]+)"/) || [])[1]);
    const thumbM = seg.match(/(\/\/img\.dlsite\.jp\/resize\/[^\s'"]+?\.(?:webp|jpg))/);
    const thumb = thumbM ? 'https:' + thumbM[1] : null;
    const priceM = seg.match(/([\d,]+)\s*円/);
    const price = priceM ? priceM[1] : null;
    const makerM = seg.match(/maker_id\/([A-Z]{2}\d+)/);
    // circle/artist appear as "Circle / Artist" text; also title suffix "[Circle]"
    const titleSuffix = (title.match(/\[([^\]]+)\]\s*$/) || [])[1] || null;
    cards.push({
      id: rj,
      title,
      url: `${SITE}/maniax/work/=/product_id/${rj}.html`,
      thumb,
      price,
      circle_id: makerM ? makerM[1] : null,
      circle: titleSuffix,
    });
  }
  return cards;
}

function parseProductJsonLd(html) {
  const re = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) {
    try {
      const o = JSON.parse(m[1].trim());
      if (/Product/i.test(o['@type'] || '')) return o;
    } catch {}
  }
  return null;
}

function extractPageExtras(html) {
  const text = decodeEntities(String(html).replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
  const pick = (re) => { const m = text.match(re); return m ? m[1].trim() : null; };
  return {
    genres: [...String(html).matchAll(/genre\/[^"]*?\/([^"\/]+)\/?"/g)].map(m => m[1]).filter((v, i, a) => v && a.indexOf(v) === i).slice(0, 12),
    release_date: pick(/(\d{4}[-\/年]\d{1,2}[-\/月]\d{1,2}日?)/),
    file_size: pick(/([\d.]+\s*(?:GB|MB))/i),
    age_rating: pick(/(全年齢|R-15|R-18)/),
    artist: pick(/\/\s*([^\s\/][^\/]{1,20})\s+[\d,]+\s*円/),
  };
}

async function resolveRJ({ url, id } = {}) {
  if (id) return String(id).toUpperCase();
  if (url) { const m = String(url).match(/(RJ\d{6,8})/i); if (m) return m[1].toUpperCase(); }
  return null;
}

// listing helper: /maniax/fsr/=/keyword/<q>/page/N  (or plain for home)
async function listCards(url, page) {
  const paged = url.includes('/page/') ? url : `${url}${url.endsWith('/') ? '' : '/'}page/${page}`;
  const { text } = await fetchHtml(paged);
  return parseCards(text);
}

export default {
  name: 'dlsite',

  // GET /dlsite/home?page=1&type=game|voice|comic   (latest releases)
  async home({ page = 1, type = '', per_page = 30 } = {}) {
    const typeSeg = type ? `works/type/=/work_type_category/${type}/` : '';
    const url = `${SITE}/maniax/fsr/=/per_page/${per_page}/order/release_d/${typeSeg}`;
    const cards = await listCards(url, page);
    return { site: 'dlsite', page: Number(page), type, cards };
  },

  // GET /dlsite/search?q=xxx&page=1&type=
  async search({ q = '', page = 1, type = '', per_page = 30 } = {}) {
    const typeSeg = type ? `works/type/=/work_type_category/${type}/` : '';
    const kw = q ? `keyword/${encodeURIComponent(q)}/` : '';
    const url = `${SITE}/maniax/fsr/=/per_page/${per_page}/${kw}${typeSeg}`;
    const cards = await listCards(url, page);
    return { site: 'dlsite', query: q, page: Number(page), type, cards };
  },

  // GET /dlsite/detail?url=<work url>   or  ?id=RJxxx
  async detail({ url, id } = {}) {
    const rj = await resolveRJ({ url, id });
    if (!rj) return { error: 'butuh ?url= (url produk) atau ?id=RJxxx' };
    const { status, text } = await fetchHtml(`${SITE}/maniax/work/=/product_id/${rj}.html`);
    if (status !== 200) return { error: 'produk tidak ditemukan', status, id: rj };
    const p = parseProductJsonLd(text);
    const extras = extractPageExtras(text);
    const images = (p && Array.isArray(p.image) ? p.image : (p && p.image ? [p.image] : []));
    return {
      site: 'dlsite', id: rj,
      url: `${SITE}/maniax/work/=/product_id/${rj}.html`,
      title: p ? p.name : null,
      circle: p && p.brand ? p.brand.name : null,
      circle_url: p && p.brand ? p.brand.url : null,
      price: p && p.offers ? p.offers.price : null,
      currency: p && p.offers ? p.offers.priceCurrency : 'JPY',
      rating: p && p.aggregateRating ? p.aggregateRating.ratingValue : null,
      rating_count: p && p.aggregateRating ? p.aggregateRating.ratingCount : null,
      description: p ? p.description : null,
      images, // free sample CG (main + smp1..smpN)
      ...extras,
    };
  },

  // GET /dlsite/download?url=<work url>&index=0  -> fetch sample CG image(s) to tmp
  async download({ url, id, index, all = false } = {}) {
    const d = await this.detail({ url, id });
    if (d.error) return d;
    const imgs = d.images || [];
    if (!imgs.length) return { error: 'tidak ada sample image', id: d.id };
    const wanted = all ? imgs.map((_, i) => i) : [Number(index || 0) % imgs.length];
    const outDir = os.tmpdir();
    const files = [];
    for (const i of wanted) {
      const u = imgs[i];
      try {
        const r = await client().fetch(u, { headers: { 'user-agent': UA, referer: d.url } });
        const buf = Buffer.from(await r.arrayBuffer());
        const ext = (u.match(/\.(jpg|jpeg|png|webp)/i) || [])[1] || 'jpg';
        const fp = path.join(outDir, `dlsite-${d.id}-${i}.${ext}`);
        fs.writeFileSync(fp, buf);
        files.push({ index: i, file: fp, bytes: buf.length, url: u });
      } catch (e) {
        files.push({ index: i, error: e.message, url: u });
      }
    }
    return { site: 'dlsite', id: d.id, title: d.title, files };
  },
};
