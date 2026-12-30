import { chromium } from 'playwright';
import crypto from 'node:crypto';

const P = 'htv-insecure-handshake-v1', A = 'htv-insecure-v1';
const dk = () => crypto.createHash('sha256').update(P, 'utf8').digest();
const bd = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
function dec(t) { const o = JSON.parse(bd(t).toString('utf8')); const d = crypto.createDecipheriv('aes-256-gcm', dk(), bd(o.iv)); d.setAAD(Buffer.from(A, 'utf8')); d.setAuthTag(bd(o.tag)); return Buffer.concat([d.update(bd(o.data)), d.final()]).toString('utf8'); }

const b = await chromium.launch({ headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' });
const pg = await ctx.newPage();

pg.on('response', async (r) => {
  if (/\/handshake/i.test(r.url())) {
    let body = ''; try { body = await r.text(); } catch { return; }
    console.log('\n== HANDSHAKE RESP', r.status(), '==');
    console.log('raw:', body.slice(0, 140));
    try {
      const j = JSON.parse(body);
      const tk = j.token || (j.data && j.data.token);
      if (tk) { const dd = JSON.parse(dec(tk)); console.log('DECRYPT:', JSON.stringify(dd).slice(0, 600)); }
    } catch (e) { console.log('parse:', e.message); }
  }
});

await pg.goto('https://hanime.tv/videos/hentai/spiral-over', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
await pg.waitForTimeout(4000);
await pg.evaluate(() => { const v = document.querySelector('video'); if (v) { v.muted = true; v.play().catch(() => {}); } }).catch(() => {});
await pg.waitForTimeout(6000);
await b.close();
