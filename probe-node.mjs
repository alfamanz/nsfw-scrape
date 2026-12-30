import crypto from 'node:crypto';
import { Impit } from 'impit';
import { makeSignature } from './hanime-sig.mjs';

const PASSPHRASE = 'htv-insecure-handshake-v1', AAD = 'htv-insecure-v1';
const deriveKey = () => crypto.createHash('sha256').update(PASSPHRASE, 'utf8').digest();
const b64url = (b) => Buffer.from(b).toString('base64url');
const b64urlD = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
function encryptMessage(obj) {
  const pt = Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8');
  const iv = crypto.randomBytes(12), key = deriveKey();
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(AAD, 'utf8'));
  const enc = Buffer.concat([c.update(pt), c.final()]), tag = c.getAuthTag();
  return b64url(Buffer.from(JSON.stringify({ v: 1, alg: 'AES-256-GCM', iv: b64url(iv), tag: b64url(tag), data: b64url(enc) }), 'utf8'));
}
function decryptMessage(t) {
  const o = JSON.parse(b64urlD(t).toString('utf8')), key = deriveKey();
  const d = crypto.createDecipheriv('aes-256-gcm', key, b64urlD(o.iv));
  d.setAAD(Buffer.from(AAD, 'utf8')); d.setAuthTag(b64urlD(o.tag));
  return Buffer.concat([d.update(b64urlD(o.data)), d.final()]).toString('utf8');
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const it = new Impit({ browser: 'chrome', cookieJar: true });

// 1. CSRF
const cr = await it.fetch('https://ct.hanime.tv/csrf-token', { headers: { 'user-agent': UA, accept: 'application/json', origin: 'https://hanime.tv', referer: 'https://hanime.tv/' } });
const cj = await cr.json().catch(() => ({}));
console.log('[csrf]', cr.status, JSON.stringify(cj).slice(0, 200));
const csrf = cj.csrf_token || cj.token || (cj.data && cj.data.csrf_token) || '';

// 2. signature
const { ssignature, stime } = await makeSignature();
console.log('[sig]', ssignature.slice(0, 20) + '...', 'stime=', stime);

// 3. handshake get_download_links
const H = {
  'user-agent': UA, accept: 'application/json', 'content-type': 'application/json',
  origin: 'https://hanime.tv', referer: 'https://hanime.tv/',
  'x-signature-version': 'web2', 'x-signature': ssignature, 'x-time': String(stime),
  'x-csrf-token': csrf,
};
const slug = 'spiral-over', video_id = 3633;
const tok = encryptMessage({ timestamp_unix: Math.floor(Date.now() / 1000), directive: 'get_download_links', slug, hentai_video_id: video_id });
const r = await it.fetch('https://auth.hanime.tv/api/v11/handshake', { method: 'POST', headers: H, body: JSON.stringify({ token: tok }) });
const t = await r.text();
console.log('[get_download_links]', r.status, '->', t.slice(0, 300));
try {
  const j = JSON.parse(t); const tk = j.token || (j.data && j.data.token);
  if (tk) { const dec = JSON.parse(decryptMessage(tk)); console.log('DECRYPT=', JSON.stringify(dec, null, 1).slice(0, 800)); }
} catch (e) { console.log('parse err', e.message); }
