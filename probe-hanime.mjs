import { chromium } from 'playwright';
import { Impit } from 'impit';

const b = await chromium.launch({ headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' });
const pg = await ctx.newPage();
const net = [];
pg.on('request', req => { const u = req.url(); if (/api\/v11|handshake|csrf|m3u8|\.mp4|manifest|download/i.test(u)) net.push({ m: req.method(), u, body: req.postData() }); });
pg.on('response', async res => { const u = res.url(); if (/api\/v11|csrf/i.test(u)) { try { const t = await res.text(); net.push({ m: 'RES', u, status: res.status(), body: t.slice(0, 240) }); } catch (e) {} } });

await pg.goto('https://hanime.tv/videos/hentai/spiral-over', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
await pg.waitForTimeout(6000);
// capture cookies
const cookies = await ctx.cookies();
const cookieStr = cookies.map(c => c.name + '=' + c.value).join('; ');
console.log('=== COOKIES ===');
console.log(cookieStr.slice(0, 400));
console.log('=== NETWORK ===');
net.forEach(n => console.log(n.m, (n.status || ''), n.u.slice(0, 110), n.body ? '| body=' + String(n.body).slice(0, 90) : ''));
await b.close();

// Now try video endpoints via impit using the captured cookie
console.log('=== IMPIT with captured cookie ===');
const it = new Impit({ browser: 'chrome' });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const H = { 'user-agent': UA, accept: 'application/json', origin: 'https://hanime.tv', referer: 'https://hanime.tv/', cookie: cookieStr };
for (const u of [
  'https://guest.freeanimehentai.net/api/v11/video?slug=spiral-over',
  'https://guest.freeanimehentai.net/api/v11/videos/spiral-over',
  'https://auth.hanime.tv/api/v11/video?slug=spiral-over',
]) {
  try { const r = await it.fetch(u, { headers: H }); const t = await r.text(); console.log(r.status, u.split('/api/v11/')[1], '->', t.slice(0, 120)); }
  catch (e) { console.log('ERR', e.message.slice(0, 40)); }
}
