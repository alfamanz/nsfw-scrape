import crypto from 'node:crypto';
import { Impit } from 'impit';
import { makeSignature } from './hanime-sig.mjs';

const P = 'htv-insecure-handshake-v1', A = 'htv-insecure-v1';
const dk = () => crypto.createHash('sha256').update(P, 'utf8').digest();
const bu = (b) => Buffer.from(b).toString('base64url');
const bd = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
function enc(o) {
  const pt = Buffer.from(typeof o === 'string' ? o : JSON.stringify(o), 'utf8'), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', dk(), iv); c.setAAD(Buffer.from(A, 'utf8'));
  const e = Buffer.concat([c.update(pt), c.final()]), t = c.getAuthTag();
  return bu(Buffer.from(JSON.stringify({ v: 1, alg: 'AES-256-GCM', iv: bu(iv), tag: bu(t), data: bu(e) }), 'utf8'));
}
function dec(t) {
  const o = JSON.parse(bd(t).toString('utf8'));
  const d = crypto.createDecipheriv('aes-256-gcm', dk(), bd(o.iv)); d.setAAD(Buffer.from(A, 'utf8')); d.setAuthTag(bd(o.tag));
  return Buffer.concat([d.update(bd(o.data)), d.final()]).toString('utf8');
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const it = new Impit({ browser: 'chrome', cookieJar: true });
const cr = await it.fetch('https://ct.hanime.tv/csrf-token', { headers: { 'user-agent': UA, accept: 'application/json', origin: 'https://hanime.tv', referer: 'https://hanime.tv/' } });
const csrf = (await cr.json()).csrf_token;
const { ssignature, stime } = await makeSignature();
const H = {
  'user-agent': UA, accept: 'application/json', 'content-type': 'application/json',
  origin: 'https://hanime.tv', referer: 'https://hanime.tv/',
  'x-signature-version': 'web2', 'x-signature': ssignature, 'x-time': String(stime), 'x-csrf-token': csrf,
};

const payload = { timestamp_unix: Math.floor(Date.now() / 1000), directive: 'htv_player_handshake', slug: 'spiral-over' };
const tok = enc(payload);
const r = await it.fetch('https://auth.hanime.tv/api/v11/handshake', { method: 'POST', headers: H, body: JSON.stringify({ token: tok }) });
console.log('status=', r.status, '| body=', (await r.text()).slice(0, 100));
console.log('--- response headers ---');
const xt = r.headers.get('x-token');
console.log('x-token present=', !!xt, xt ? xt.slice(0, 60) : '');
if (xt) {
  try { const dd = JSON.parse(dec(xt)); console.log('DECRYPT keys=', Object.keys(dd)); console.log(JSON.stringify(dd, null, 1).slice(0, 1200)); }
  catch (e) { console.log('dec err', e.message, '| raw x-token first bytes:', xt.slice(0, 40)); }
}
// dump all headers for inspection
for (const [k, v] of r.headers.entries()) if (!['set-cookie', 'date', 'server', 'content-type', 'content-length', 'connection', 'vary', 'access-control-allow-origin', 'access-control-allow-credentials', 'access-control-expose-headers', 'cache-control', 'x-frame-options', 'strict-transport-security', 'x-content-type-options'].includes(k.toLowerCase())) console.log('  H:', k, '=', String(v).slice(0, 50));
