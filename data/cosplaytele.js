import { Impit } from 'impit';
import CryptoJS from 'crypto-js';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ===== cosplaytele.com — WordPress + cossora.stream embed (pure Node) =====
// home/search : WP REST  /wp-json/wp/v2/posts
// detail      : post content -> <iframe src="https://cossora.stream/embed/<uuid>">
//               fetch embed -> videoURL (AES-256-CBC, key=UTF8(<32 hex from page>), IV = 16-byte prepended)
//               NB: the key rotates per embed page (decryptLink(videoURL, '<key>')), so parse it, don't hardcode
//               -> decrypt -> https://cossora.stream/api-embed/<uuid>/index.m3u8?token=<JWT>
// download    : ffmpeg (HLS) -> MP4
// photos      : gofile.io / sorafolder.com links (gallery archive)

const SITE = 'https://cosplaytele.com';
const EMBED_HOST = 'https://cossora.stream';
const AES_KEY_FALLBACK = '19af9e34f300387f2d1e699cb6eeb6bd';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let _it = null;
const client = () => (_it ||= new Impit({ browser: 'chrome', cookieJar: true }));

async function fetchText(url, opts = {}) {
  const r = await client().fetch(url, {
    headers: { 'user-agent': UA, accept: opts.accept || 'text/html', referer: opts.referer || SITE + '/' },
    redirect: 'follow',
  });
  return { status: r.status, text: await r.text(), headers: r.headers };
}

// cossora embed rate-limits rapid calls ("Unknown Error xD"); retry w/ backoff until full page.
async function fetchEmbed(uuid) {
  let eh = '';
  for (let t = 0; t < 8; t++) {
    const { text } = await fetchText(`${EMBED_HOST}/embed/${uuid}`, { referer: SITE + '/' });
    if (text && text.length > 5000 && text.includes('videoURL')) return text;
    eh = text;
    await new Promise(r => setTimeout(r, 700 + t * 700));
  }
  throw new Error('embed rate-limited/empty: ' + String(eh).slice(0, 80));
}

// AES-256-CBC: key = UTF8(32B), IV = first 16B of ciphertext (prepended), Pkcs7.
function decryptLink(enc, key = AES_KEY_FALLBACK) {
  try {
    const wa = CryptoJS.enc.Base64.parse(enc);
    const iv = CryptoJS.lib.WordArray.create(wa.words.slice(0, 4), 16);
    const ct = CryptoJS.lib.WordArray.create(wa.words.slice(4), wa.sigBytes - 16);
    const dec = CryptoJS.AES.decrypt({ ciphertext: ct }, CryptoJS.enc.Utf8.parse(key), {
      iv, mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7,
    });
    let utf = '';
    try { utf = dec.toString(CryptoJS.enc.Utf8); } catch {}
    if (/^https?:/.test(utf)) return utf;
    // fallback: pull URL from latin1 (handles a garbled first block / non-utf8 plaintext)
    const latin = dec.toString(CryptoJS.enc.Latin1);
    const m = (utf || latin).match(/https?:\/\/[^\x00-\x1f\s"']+/);
    return m ? m[0] : (utf || latin);
  } catch (e) {
    return '';
  }
}

function stripTags(html) {
  return String(html || '').replace(/<[^>]*>/g, ' ').replace(/&#8211;|&ndash;/g, '–')
    .replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

// pull structured meta from excerpt (Cosplayer / Character / Appear In / Photos)
function parseMeta(excerptHtml, titleHtml) {
  const text = stripTags(excerptHtml || '') + ' ' + stripTags(titleHtml || '');
  const pick = (re) => { const m = text.match(re); return m ? m[1].trim() : null; };
  return {
    cosplayer: pick(/Cosplayer:\s*([^:]+?)(?=\s+Character:|$)/i) || pick(/^(.+?)\s+cosplay/i),
    character: pick(/Character:\s*([^:]+?)(?=\s+Appear In:|$)/i),
    appear_in: pick(/Appear In:\s*([^:]+?)(?=\s+Photos:|$)/i),
    counts: pick(/Photos:\s*([^F]+?)(?=\s+File Size:|$)/i),
    file_size: pick(/File Size:\s*([^U]+?)(?=\s+Unzip|$)/i),
  };
}

function toCard(p) {
  return {
    id: p.id, slug: p.slug, url: p.link || `${SITE}/${p.slug}/`,
    title: stripTags(p.title && p.title.rendered),
    ...parseMeta(p.excerpt && p.excerpt.rendered, p.title && p.title.rendered),
  };
}

async function restPosts(params = {}) {
  const q = new URLSearchParams({ per_page: String(params.per_page || 20), page: String(params.page || 1), _fields: 'id,slug,link,title,excerpt,categories,tags' });
  if (params.search) q.set('search', params.search);
  if (params.categories) q.set('categories', params.categories);
  const { text } = await fetchText(`${SITE}/wp-json/wp/v2/posts?${q}`, { accept: 'application/json' });
  try { return JSON.parse(text); } catch { return []; }
}

async function resolveSlug({ url, slug } = {}) {
  if (slug) return slug;
  if (url) {
    const m = String(url).match(/cosplaytele\.com\/([^/?#]+)\/?/);
    if (m) return m[1];
    return String(url).replace(/\/+$/, '').split('/').pop();
  }
  return null;
}

const api = {
  name: 'cosplaytele',

  // GET /cosplaytele/home?page=1
  async home({ page = 1, per_page = 20 } = {}) {
    const posts = await restPosts({ page, per_page });
    return { site: 'cosplaytele', page: Number(page), cards: Array.isArray(posts) ? posts.map(toCard) : [] };
  },

  // GET /cosplaytele/search?q=xxx&page=1
  async search({ q = '', page = 1, per_page = 20 } = {}) {
    const posts = await restPosts({ search: q, page, per_page });
    return { site: 'cosplaytele', query: q, page: Number(page), cards: Array.isArray(posts) ? posts.map(toCard) : [] };
  },

  // GET /cosplaytele/category?slug=<cosplayer>&page=1   (browse by cosplayer category)
  async category({ slug, page = 1, per_page = 20 } = {}) {
    // resolve category id by slug
    const { text } = await fetchText(`${SITE}/wp-json/wp/v2/categories?slug=${encodeURIComponent(slug)}`, { accept: 'application/json' });
    let cats = []; try { cats = JSON.parse(text); } catch {}
    const cat = Array.isArray(cats) ? cats[0] : null;
    if (!cat) return { error: 'kategori tidak ditemukan', slug };
    const posts = await restPosts({ categories: cat.id, page, per_page });
    return { site: 'cosplaytele', category: { id: cat.id, slug: cat.slug, name: cat.name }, page: Number(page), cards: Array.isArray(posts) ? posts.map(toCard) : [] };
  },

  // GET /cosplaytele/detail?url=https://cosplaytele.com/<slug>/
  async detail({ url, slug } = {}) {
    const s = await resolveSlug({ url, slug });
    if (!s) return { error: 'butuh ?url= (url kartu) atau ?slug=' };
    const posts = await restPosts({ per_page: 1, page: 1 }); // fallback
    // fetch exact post by slug with full content
    const { text } = await fetchText(`${SITE}/wp-json/wp/v2/posts?slug=${encodeURIComponent(s)}&_fields=id,slug,link,title,excerpt,content,categories,tags`, { accept: 'application/json' });
    let arr = []; try { arr = JSON.parse(text); } catch {}
    const p = Array.isArray(arr) && arr[0];
    if (!p) return { error: 'post tidak ditemukan', slug: s };

    const html = (p.content && p.content.rendered) || '';
    // all cossora embeds
    const embedIds = [...html.matchAll(/cossora\.stream\/embed\/([0-9a-f-]{36})/g)].map(m => m[1]);
    const uniqEmbeds = [...new Set(embedIds)];

    // gallery download links (photos / full archive)
    const dlLinks = [...html.matchAll(/href="(https?:\/\/(?:gofile\.io|sorafolder\.com)\/[^"]+)"/g)].map(m => m[1]);

    // resolve each embed -> decrypted HLS
    const videos = [];
    for (const id of uniqEmbeds) {
      try {
        const eh = await fetchEmbed(id);
        const m = eh.match(/videoURL\s*=\s*['"]([^'"]+)['"]/);
        const poster = eh.match(/portadaURL\s*=\s*['"]([^'"]+)['"]/);
        const keyMatch = eh.match(/decryptLink\(\s*videoURL\s*,\s*['"]([0-9a-fA-F]{32})['"]\s*\)/);
        const key = keyMatch ? keyMatch[1] : AES_KEY_FALLBACK;
        const hls = m ? decryptLink(m[1], key) : null;
        videos.push({
          embed_id: id,
          embed_url: `${EMBED_HOST}/embed/${id}`,
          hls: hls && /^https?:/.test(hls) ? hls : null,
          poster: poster ? ((decryptLink(poster[1], key).match(/https?:\/\/[^\s"']+/) || [null])[0]) : null,
        });
      } catch (e) {
        videos.push({ embed_id: id, embed_url: `${EMBED_HOST}/embed/${id}`, error: e.message });
      }
    }

    return {
      site: 'cosplaytele', slug: s, url: p.link || `${SITE}/${s}/`,
      title: stripTags(p.title && p.title.rendered),
      ...parseMeta(p.excerpt && p.excerpt.rendered, p.title && p.title.rendered),
      downloads: dlLinks,
      videos,
    };
  },

  // GET /cosplaytele/download?url=<post url>&quality=1080  -> ffmpeg -> MP4
  async download({ url, slug, quality = 1920, t } = {}) {
    const d = await api.detail({ url, slug });
    if (d.error) return d;
    const v = (d.videos || []).find(x => x.hls);
    if (!v) return { error: 'video stream tidak ditemukan', detail: d.title };
    const out = path.join(os.tmpdir(), `cosplaytele-${d.slug}-${quality}.mp4`);
    const args = ['-y', '-user_agent', UA, '-referer', EMBED_HOST + '/', '-i', v.hls, '-c', 'copy', '-bsf:a', 'aac_adtstoasc'];
    if (t) args.push('-t', String(t));
    args.push(out);
    await new Promise((resolve, reject) => {
      execFile('ffmpeg', args, { maxBuffer: 1 << 26 }, (err) => err ? reject(new Error('ffmpeg: ' + err.message)) : resolve());
    });
    const stat = fs.statSync(out);
    return { file: out, bytes: stat.size, quality, hls: v.hls, title: d.title };
  },
};

export default api;
