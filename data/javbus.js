import { Impit } from 'impit';
import * as cheerio from 'cheerio';

// ===== javbus.com — JAV database (有碼 / 無碼) =====
// home/search/category : HTML list pages (.movie-box)
// detail               : <id> page -> metadata + sample imgs + gid/uc
// magnet               : POST-less AJAX /ajax/uncledatoolsbyajax.php?gid&img&uc&lang
// download             : no direct stream; returns magnet links (btih) + cover

const SITE = 'https://www.javbus.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const H = {
  'user-agent': UA,
  accept: 'text/html,application/xhtml+xml',
  'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
};

let _it = null;
const client = () => (_it ||= new Impit({ browser: 'chrome', cookieJar: true }));

const abs = (u) => (u ? new URL(u, SITE).href : null);

async function get(url, extra = {}) {
  const r = await client().fetch(url, {
    headers: { ...H, referer: SITE + '/', ...extra },
    redirect: 'follow',
  });
  return { status: r.status, url: r.url, text: await r.text() };
}

// 403/age-gate page ("doc/driver-verify") instead of content
const isGate = (t) => /ageVerify|driver-verify|你是否已經成年/.test(t) && !/movie-box/.test(t);

async function getPage(url, extra = {}) {
  let r = await get(url, extra);
  // transient age gate: retry a couple times (impit normalizes TLS/JS cookies on retry)
  for (let i = 0; i < 3 && (isGate(r.text) || r.status === 403); i++) {
    await new Promise((s) => setTimeout(s, 600 + i * 800));
    r = await get(url, extra);
  }
  return r;
}

function pickId(urlOrId) {
  const s = String(urlOrId || '').trim();
  if (/^[A-Za-z0-9_-]+$/.test(s)) return s.toUpperCase();
  const m = s.match(/javbus\.com\/([^/?#]+)/i);
  return m ? m[1].toUpperCase() : s.replace(/\/+$/, '').split('/').pop().toUpperCase();
}

function toCard($, el) {
  const a = $(el);
  const href = a.attr('href');
  const img = a.find('img');
  const dates = a.find('date').map((i, d) => $(d).text().trim()).get();
  const title = (img.attr('title') || a.find('.photo-info span').text() || '').replace(/\s+/g, ' ').trim();
  return {
    id: dates[0] || pickId(href),
    url: abs(href),
    title,
    thumb: abs(img.attr('src')),
    date: dates[1] || null,
    tags: a.find('.item-tag button').map((i, b) => $(b).text().trim()).get(),
    kind: /\/uncensored\//.test(href || '') ? 'uncensored' : (/javbus\.hair/.test(href || '') ? 'west' : 'censored'),
  };
}

function parseList(html) {
  const $ = cheerio.load(html);
  const cards = $('.movie-box').map((i, el) => toCard($, el)).get();
  const nextHref = $('.pagination li:last a').attr('href') || $('.pagination a').last().attr('href') || null;
  return { cards, nextHref };
}

async function listPage(url, page = 1, extra = {}) {
  const hn = Number(page) > 1 ? (url.includes('?') ? `${url}&p=${page}` : `${url}/page/${page}`) : url;
  const r = await getPage(hn);
  if (r.status !== 200 || isGate(r.text)) return { cards: [], error: r.status === 200 ? 'age-gate/rate-limit' : `HTTP ${r.status}` };
  return { ...parseList(r.text), url: r.url };
}

const api = {
  name: 'javbus',

  // GET /javbus/home?page=1&type=censored|uncensored
  async home({ page = 1, type = 'censored' } = {}) {
    const base = type === 'uncensored' ? `${SITE}/uncensored` : SITE;
    const { cards, error } = await listPage(base, Number(page));
    return { site: 'javbus', page: Number(page), type, ...(error ? { error } : {}), cards };
  },

  // GET /javbus/search?q=SSIS-001&page=1   (kode film / kata kunci / nama)
  async search({ q = '', page = 1 } = {}) {
    if (!q) return { error: 'butuh ?q=', cards: [] };
    const { cards, error } = await listPage(`${SITE}/search/${encodeURIComponent(q)}`, Number(page));
    return { site: 'javbus', query: q, page: Number(page), ...(error ? { error } : {}), cards };
  },

  // GET /javbus/genre?slug=hd&page=1   (hd, sub, ...)
  async genre({ slug = 'hd', page = 1 } = {}) {
    const { cards, error } = await listPage(`${SITE}/genre/${encodeURIComponent(slug)}`, Number(page));
    return { site: 'javbus', genre: slug, page: Number(page), ...(error ? { error } : {}), cards };
  },

  // GET /javbus/actress?slug=okq&page=1  -> daftar film aktris; tanpa slug -> daftar aktris
  async actresses({ page = 1 } = {}) {
    const r = await getPage(`${SITE}/actresses${Number(page) > 1 ? `/${page}` : ''}`);
    if (r.status !== 200 || isGate(r.text)) return { error: 'gagal memuat daftar aktris', cards: [] };
    const $ = cheerio.load(r.text);
    const cards = $('.avatar-box').map((i, el) => {
      const a = $(el);
      return { name: a.find('span').text().trim() || a.find('img').attr('title') || '', url: abs(a.attr('href')), thumb: abs(a.find('img').attr('src')) };
    }).get();
    return { site: 'javbus', page: Number(page), cards };
  },

  // GET /javbus/actress?slug=okq&page=1
  async actress({ slug, page = 1 } = {}) {
    if (!slug) return { error: 'butuh ?slug= (id aktris, mis. okq)' };
    const { cards, error } = await listPage(`${SITE}/star/${encodeURIComponent(slug)}`, Number(page));
    return { site: 'javbus', actress: slug, page: Number(page), ...(error ? { error } : {}), cards };
  },

  // GET /javbus/detail?url=https://www.javbus.com/SDNM-576
  async detail({ url, id } = {}) {
    const code = id ? String(id).toUpperCase() : (url ? pickId(url) : null);
    if (!code) return { error: 'butuh ?url= (url kartu) atau ?id= (kode film)' };
    const r = await getPage(`${SITE}/${encodeURIComponent(code)}`, { referer: SITE + '/' });
    if (r.status !== 200 || isGate(r.text)) return { error: `detail gagal (HTTP ${r.status}${isGate(r.text) ? ', age-gate' : ''})`, id: code };
    const t = r.text;
    const $ = cheerio.load(t);
    const info = {};
    $('.info p').each((i, p) => {
      const txt = $(p).text().replace(/\s+/g, ' ').trim();
      const m = txt.match(/^([^:]+):\s*(.*)$/);
      if (m && m[2]) info[m[1].trim()] = m[2].trim();
      const links = $(p).find('a').map((j, a) => $(a).text().trim()).get().filter(Boolean);
      if (m && !m[2] && links.length) info[m[1].trim()] = links;
    });
    const genres = $('.genre a, a[href*="/genre/"]').map((i, a) => $(a).text().trim()).get().filter(Boolean);
    const cast = $('.star-name a').map((i, a) => $(a).text().trim()).get().filter(Boolean);
    const sample = $('.sample-box').map((i, a) => abs($(a).attr('href'))).get();
    const gid = (t.match(/gid\s*=\s*(\d+)/) || [])[1] || null;
    const uc = (t.match(/uc\s*=\s*(\d+)/) || [])[1] || '0';
    const img = (t.match(/bigImage["']?\s*href=["']([^"']+)/) || [])[1] || $('img[src*="/pics/cover/"]').attr('src');
    return {
      site: 'javbus',
      id: $('h3').text().trim().split(' ')[0] || code,
      title: $('h3').text().replace(/\s+/g, ' ').trim(),
      url: r.url,
      cover: abs(img),
      date: info['發行日期'] || info['发行日期'] || null,
      length: info['長度'] || info['长度'] || null,
      director: info['導演'] || info['导演'] || null,
      maker: info['製作商'] || info['制作商'] || null,
      label: info['發行商'] || info['发行商'] || null,
      genres: [...new Set(genres)],
      actresses: cast.length ? cast : (Array.isArray(info['演員']) ? info['演員'] : (info['演員'] ? [info['演員']] : [])),
      samples: sample,
      gid,
      uc,
      magnets: gid ? await api.magnets({ gid, uc, img: img || '' }) : [],
    };
  },

  // GET /javbus/magnets?gid=...&uc=0&img=/pics/cover/..   (AJAX)
  async magnets({ gid, uc = '0', img = '', lang = 'zh' } = {}) {
    if (!gid) return { error: 'butuh ?gid=' };
    const u = `${SITE}/ajax/uncledatoolsbyajax.php?gid=${encodeURIComponent(gid)}&uc=${encodeURIComponent(uc)}&img=${encodeURIComponent(img)}&lang=${encodeURIComponent(lang)}&floor=${Math.floor(Math.random() * 1000 + 1)}`;
    const r = await getPage(u, { 'x-requested-with': 'XMLHttpRequest', referer: `${SITE}/` });
    if (r.status !== 200 || isGate(r.text)) return [];
    const $ = cheerio.load('<table><tbody>' + r.text + '</tbody></table>');
    const out = [];
    $('tr').each((i, tr) => {
      const tds = $(tr).find('td');
      if (tds.length < 3) return;
      const a = tds.eq(0).find('a');
      const magnet = a.attr('href') || '';
      if (!magnet.startsWith('magnet:')) return;
      const size = tds.eq(1).text().replace(/\s+/g, ' ').trim();
      const date = tds.eq(2).text().replace(/\s+/g, ' ').trim();
      const name = (magnet.match(/[?&]dn=([^&]+)/) || [])[1] || '';
      out.push({ name: decodeURIComponent(name), size, date, magnet });
    });
    return out;
  },

  // GET /javbus/download?url=.../SDNM-576  -> kumpulan magnet (no video stream, ambil via magnet client)
  async download({ url, id } = {}) {
    const d = await api.detail({ url, id });
    if (d.error) return d;
    if (!d.magnets || !d.magnets.length) return { error: 'tidak ada magnet', id: d.id };
    return {
      site: 'javbus', id: d.id, title: d.title,
      magnets: d.magnets,
      note: 'javbus tidak menyediakan stream langsung; unduh pakai magnet (btih).',
    };
  },
};

export default api;
