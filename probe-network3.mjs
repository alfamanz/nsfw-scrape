import { chromium } from 'playwright';

const b = await chromium.launch({ headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', viewport: { width: 1280, height: 800 } });
const pg = await ctx.newPage();

const all = [];
pg.on('request', (r) => all.push({ dir: 'REQ', method: r.method(), url: r.url(), post: r.postData(), h: r.headers() }));
pg.on('response', async (r) => {
  const u = r.url();
  if (/handshake|m3u8|manifest|vdownload|\.ts(\?|$)|download/i.test(u)) {
    let body = ''; try { body = (await r.text()).slice(0, 500); } catch {}
    console.log('RESP', r.status(), u.slice(0, 90), '=>', body.replace(/\n/g, ' '));
  }
});

await pg.goto('https://hanime.tv/videos/hentai/spiral-over', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
await pg.waitForTimeout(4000);
await pg.evaluate(() => { const v = document.querySelector('video'); if (v) { v.muted = true; v.play().catch(() => {}); } }).catch(() => {});
await pg.waitForTimeout(5000);

console.log('\n=== handshake POSTs (directive) ===');
for (const r of all) {
  if (/handshake/i.test(r.url) && r.method === 'POST') {
    console.log('POST', r.url.slice(0, 70), '| body:', (r.post || '').slice(0, 120), '| x-sig:', (r.h['x-signature'] || '').slice(0, 16));
  }
}
console.log('\n=== any m3u8/.ts requests ===');
for (const r of all) { if (/m3u8|\.ts(\?|$)|vdownload/i.test(r.url)) console.log(r.method, r.url.slice(0, 130)); }
await b.close();
