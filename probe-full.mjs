import crypto from 'node:crypto';
import { chromium } from 'playwright';
import { Impit } from 'impit';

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

// get real signature + csrf from browser
const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' });
const pg = await ctx.newPage();
await pg.goto('https://hanime.tv/videos/hentai/spiral-over', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
await pg.waitForTimeout(4000);
const bv = await pg.evaluate(() => ({ sig: window.ssignature, t: window.stime, csrf: window.S?.csrf_token }));
const cookies = await ctx.cookies();
const cookieStr = cookies.map(c => c.name + '=' + c.value).join('; ');
await b.close();
console.log('sig=', bv.sig, '| stime=', bv.t, '| csrf=', bv.csrf, '| cookies=', cookieStr.slice(0, 60));

const it = new Impit({ browser: 'chrome' });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const H = {
  'user-agent': UA, accept: 'application/json', 'content-type': 'application/json',
  origin: 'https://hanime.tv', referer: 'https://hanime.tv/',
  'x-signature-version': 'web2', 'x-signature': bv.sig, 'x-time': String(bv.t),
  'x-csrf-token': bv.csrf || '', cookie: cookieStr,
};

// try get_download_links handshake
const slug = 'spiral-over', video_id = 3633; // may need real id
const tok = encryptMessage({ timestamp_unix: Math.floor(Date.now() / 1000), directive: 'get_download_links', slug, hentai_video_id: video_id });
const r = await it.fetch('https://auth.hanime.tv/api/v11/handshake', { method: 'POST', headers: H, body: JSON.stringify({ token: tok }) });
const t = await r.text();
console.log('[get_download_links]', r.status, '->', t.slice(0, 300));
try { const j = JSON.parse(t); const tk = j.token || (j.data && j.data.token); if (tk) console.log('decrypt=', decryptMessage(tk).slice(0, 600)); } catch {}

// player handshake too
const tok2 = encryptMessage({ timestamp_unix: Math.floor(Date.now() / 1000), directive: 'htv_player_handshake', slug });
const r2 = await it.fetch('https://auth.hanime.tv/api/v11/handshake', { method: 'POST', headers: H, body: JSON.stringify({ token: tok2 }) });
const t2 = await r2.text();
console.log('[htv_player_handshake]', r2.status, '->', t2.slice(0, 300));
try { const j = JSON.parse(t2); const tk = j.token || (j.data && j.data.token); if (tk) console.log('decrypt=', decryptMessage(tk).slice(0, 600)); } catch {}
