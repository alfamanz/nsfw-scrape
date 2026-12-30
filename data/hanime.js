import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Impit } from 'impit';
import { makeSignature } from '../hanime-sig.mjs';

// ===== hanime.tv — 100% pure Node (impit + cheerio-free) + WASM signature =====
// home/search : public API `search_hvs`
// stream      : AES-256-GCM handshake `htv_player_handshake` -> response HEADER `x-token`
//               -> decrypt -> { sources: [{ label, height, src (/hls/<id>/<token>) }] }
//               -> HLS AES-128 (key https://ct.htv-services.com/sign.bin) -> ffmpeg -> MP4

const GUEST = 'https://guest.freeanimehentai.net';
const AUTH = 'https://auth.hanime.tv';
const ORIGIN = 'https://hanime.tv';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PASSPHRASE = 'htv-insecure-handshake-v1', AAD = 'htv-insecure-v1';

const deriveKey = () => crypto.createHash('sha256').update(PASSPHRASE, 'utf8').digest();
const b64url = (b) => Buffer.from(b).toString('base64url');
const b64urlD = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

function encryptMessage(obj) {
  const pt = Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', deriveKey(), iv);
  c.setAAD(Buffer.from(AAD, 'utf8'));
  const enc = Buffer.concat([c.update(pt), c.final()]);
  const tag = c.getAuthTag();
  return b64url(Buffer.from(JSON.stringify({ v: 1, alg: 'AES-256-GCM', iv: b64url(iv), tag: b64url(tag), data: b64url(enc) }), 'utf8'));
}
function decryptMessage(t) {
  const o = JSON.parse(b64urlD(t).toString('utf8'));
  const d = crypto.createDecipheriv('aes-256-gcm', deriveKey(), b64urlD(o.iv));
  d.setAAD(Buffer.from(AAD, 'utf8'));
  d.setAuthTag(b64urlD(o.tag));
  return Buffer.concat([d.update(b64urlD(o.data)), d.final()]).toString('utf8');
}

let _it = null;
const client = () => (_it ||= new Impit({ browser: 'chrome', cookieJar: true }));

async function getCsrf() {
  const r = await client().fetch('https://ct.hanime.tv/csrf-token', { headers: { 'user-agent': UA, accept: 'application/json', origin: ORIGIN, referer: ORIGIN + '/' } });
  const j = await r.json().catch(() => ({}));
  return j.csrf_token || '';
}

// POST handshake; payload data comes back in the `x-token` response header (AES-encrypted).
async function handshake(directive, payload) {
  const csrf = await getCsrf();
  const { ssignature, stime } = await makeSignature();
  const headers = {
    'user-agent': UA, accept: 'application/json', 'content-type': 'application/json',
    origin: ORIGIN, referer: ORIGIN + '/',
    'x-signature-version': 'web2', 'x-signature': ssignature, 'x-time': String(stime), 'x-csrf-token': csrf,
  };
  const token = encryptMessage({ timestamp_unix: Math.floor(Date.now() / 1000), directive, ...payload });
  const r = await client().fetch(`${AUTH}/api/v11/handshake`, { method: 'POST', headers, body: JSON.stringify({ token }) });
  const xt = r.headers.get('x-token');
  if (!xt) return { status: r.status, body: await r.text().catch(() => '') };
  try { return JSON.parse(decryptMessage(xt)); } catch (e) { return { error: 'decrypt: ' + e.message }; }
}

function toCard(v) {
  return {
    id: v.id, title: v.name, slug: v.slug,
    url: `${ORIGIN}/videos/hentai/${v.slug}`,
    cover: v.cover_url, poster: v.poster_url,
    views: v.views, likes: v.likes, downloads: v.downloads, brand: v.brand,
    tags: Array.isArray(v.tags) ? v.tags.map(t => (typeof t === 'string' ? t : t.text || t.name)).filter(Boolean) : [],
  };
}

async function searchApi(query, page = 1) {
  const qs = query ? `?query=${encodeURIComponent(query)}&page=${page}` : `?order=created_at_desc&page=${page}`;
  const r = await client().fetch(`${GUEST}/api/v11/search_hvs${qs}`, { headers: { 'user-agent': UA, accept: 'application/json' } });
  const j = await r.json().catch(() => ({}));
  return Array.isArray(j.data) ? j.data : [];
}

export default {
  name: 'hanime',

  // GET /hanime/home?page=1
  async home({ page = 1 } = {}) {
    const items = await searchApi('', page);
    return { site: 'hanime', page: Number(page), cards: items.map(toCard) };
  },

  // GET /hanime/search?q=xxx&page=1
  async search({ q = '', page = 1 } = {}) {
    const items = await searchApi(q, page);
    return { site: 'hanime', query: q, page: Number(page), cards: items.map(toCard) };
  },

  // GET /hanime/detail?url=https://hanime.tv/videos/hentai/<slug>   (or ?slug=)
  async detail({ url, slug } = {}) {
    let s = slug;
    if (!s && url) { const m = String(url).match(/videos\/hentai\/([^/?#]+)/); s = m && m[1]; }
    if (!s) return { error: 'butuh ?url= (url kartu) atau ?slug=' };

    const items = await searchApi(s, 1);
    const item = items.find(v => v.slug === s) || items[0];

    // streams via player handshake (x-token header)
    const hs = await handshake('htv_player_handshake', { slug: s });
    const sources = Array.isArray(hs.sources) ? hs.sources : [];
    const streams = sources
      .filter(x => x.src && x.kind !== 'promotion')
      .map(x => ({ label: x.label, height: x.height, width: x.width, kind: x.kind, manifest: ORIGIN + x.src }));

    return {
      site: 'hanime', slug: s, url: `${ORIGIN}/videos/hentai/${s}`,
      title: item ? item.name : null,
      description: item ? item.description : null,
      cover: item ? item.cover_url : null,
      poster: item ? item.poster_url : null,
      views: item ? item.views : null, likes: item ? item.likes : null, downloads: item ? item.downloads : null,
      brand: item ? item.brand : null, is_premium: !!hs.is_premium_user,
      tags: item ? toCard(item).tags : [],
      video_id: item ? item.id : null,
      streams,
    };
  },

  // GET /hanime/download?url=<card url>&quality=720   -> ffmpeg -> MP4 file
  async download({ url, slug, quality = 720, t } = {}) {
    let s = slug;
    if (!s && url) { const m = String(url).match(/videos\/hentai\/([^/?#]+)/); s = m && m[1]; }
    if (!s) return { error: 'butuh ?url= atau ?slug=' };

    const hs = await handshake('htv_player_handshake', { slug: s });
    const sources = Array.isArray(hs.sources) ? hs.sources : [];
    const pick = sources.find(x => x.src && x.height === Number(quality)) || sources.find(x => x.src && x.kind !== 'promotion');
    if (!pick) return { error: 'stream tidak ditemukan', sources: sources.map(x => x.label) };

    const manifest = ORIGIN + pick.src;
    const out = path.join(os.tmpdir(), `hanime-${s}-${pick.height || quality}.mp4`);
    const args = ['-y', '-user_agent', UA, '-referer', ORIGIN + '/', '-i', manifest, '-c', 'copy', '-bsf:a', 'aac_adtstoasc'];
    if (t) args.push('-t', String(t));
    args.push(out);

    await new Promise((resolve, reject) => {
      execFile('ffmpeg', args, { maxBuffer: 1 << 26 }, (err) => err ? reject(new Error('ffmpeg: ' + err.message)) : resolve());
    });
    const stat = fs.statSync(out);
    return { file: out, bytes: stat.size, quality: pick.height || quality, manifest };
  },
};
