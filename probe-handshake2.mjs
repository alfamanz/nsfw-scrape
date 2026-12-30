import crypto from 'node:crypto';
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

const it = new Impit({ browser: 'chrome' });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// 1) CSRF
const rc = await it.fetch('https://ct.hanime.tv/csrf-token', { headers: { 'user-agent': UA, accept: 'application/json', referer: 'https://hanime.tv/', origin: 'https://hanime.tv' } });
const setc = rc.headers.get('set-cookie') || '';
const proof = (setc.match(/htv_csrf_proof=([^;]+)/) || [])[1];
const { csrf_token } = await rc.json();
console.log('proof=', (proof || '').slice(0, 20), '| csrf_token=', (csrf_token || '').slice(0, 25));

// 2) handshake with CSRF variations
const token = encryptMessage({ timestamp_unix: Math.floor(Date.now() / 1000), directive: 'htv_player_handshake', slug: 'spiral-over' });
const variants = [
  { name: 'X-CSRF-Token + proof cookie', headers: { 'x-csrf-token': csrf_token, cookie: 'htv_csrf_proof=' + proof } },
  { name: 'X-CSRF-Token only', headers: { 'x-csrf-token': csrf_token } },
  { name: 'csrf-proof header', headers: { 'x-csrf-token': csrf_token, 'x-csrf-proof': proof, cookie: 'htv_csrf_proof=' + proof } },
  { name: 'authorization bearer', headers: { authorization: 'Bearer ' + csrf_token, cookie: 'htv_csrf_proof=' + proof } },
];
for (const v of variants) {
  try {
    const r = await it.fetch('https://auth.hanime.tv/api/v11/handshake', {
      method: 'POST',
      headers: { 'user-agent': UA, accept: 'application/json', 'content-type': 'application/json', origin: 'https://hanime.tv', referer: 'https://hanime.tv/', ...v.headers },
      body: JSON.stringify({ token }),
    });
    const t = await r.text();
    console.log('[' + v.name + ']', r.status, '->', t.slice(0, 180));
    try { const j = JSON.parse(t); const tk = j.token || (j.data && j.data.token); if (tk) console.log('   decrypt=', decryptMessage(tk).slice(0, 200)); } catch {}
  } catch (e) { console.log('[' + v.name + '] ERR', e.message.slice(0, 40)); }
}
