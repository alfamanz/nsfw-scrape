import crypto from 'node:crypto';
import { Impit } from 'impit';

// ---- Replicate hanime.tv encryptInsecureMessage / decryptInsecureMessage (node:crypto, no browser) ----
const PASSPHRASE = 'htv-insecure-handshake-v1'; // s
const AAD = 'htv-insecure-v1'; // c
function deriveKey() { return crypto.createHash('sha256').update(PASSPHRASE, 'utf8').digest(); } // SHA-256 raw
function b64url(buf) { return Buffer.from(buf).toString('base64url'); }
function b64urlDecode(s) { return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64'); }

function encryptMessage(obj) {
  const plaintext = Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8');
  const iv = crypto.randomBytes(12);
  const key = deriveKey();
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(AAD, 'utf8'));
  const enc = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag(); // 16 bytes
  const tokenObj = { v: 1, alg: 'AES-256-GCM', iv: b64url(iv), tag: b64url(tag), data: b64url(enc) };
  return b64url(Buffer.from(JSON.stringify(tokenObj), 'utf8'));
}
function decryptMessage(tokenB64) {
  const obj = JSON.parse(b64urlDecode(tokenB64).toString('utf8'));
  const key = deriveKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, b64urlDecode(obj.iv));
  decipher.setAAD(Buffer.from(AAD, 'utf8'));
  decipher.setAuthTag(b64urlDecode(obj.tag));
  const dec = Buffer.concat([decipher.update(b64urlDecode(obj.data)), decipher.final()]);
  return dec.toString('utf8');
}

// ---- test: does our crypto round-trip match? ----
const sample = { timestamp_unix: Math.floor(Date.now() / 1000), directive: 'htv_player_handshake', slug: 'spiral-over' };
const tok = encryptMessage(sample);
console.log('token len=', tok.length);
console.log('token head=', tok.slice(0, 60));
console.log('round-trip decrypt=', decryptMessage(tok));

// ---- real handshake ----
const it = new Impit({ browser: 'chrome' });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const baseH = { 'user-agent': UA, accept: 'application/json', 'content-type': 'application/json', origin: 'https://hanime.tv', referer: 'https://hanime.tv/' };

// try player handshake
const playerTok = encryptMessage({ timestamp_unix: Math.floor(Date.now() / 1000), directive: 'htv_player_handshake', slug: 'spiral-over', playlist_slug: undefined });
for (const host of ['https://auth.hanime.tv', 'https://guest.freeanimehentai.net']) {
  try {
    const r = await it.fetch(host + '/api/v11/handshake', { method: 'POST', headers: baseH, body: JSON.stringify({ token: playerTok }) });
    const t = await r.text();
    console.log('\n[handshake]', host.split('//')[1], r.status, '->', t.slice(0, 300));
    try {
      const j = JSON.parse(t);
      if (j && j.token) { console.log('  decrypted response=', decryptMessage(j.token)); }
      else if (j && j.data && j.data.token) { console.log('  decrypted data.token=', decryptMessage(j.data.token)); }
    } catch (e) { console.log('  (no json token)', e.message); }
  } catch (e) { console.log('ERR', host, e.message.slice(0, 60)); }
}
