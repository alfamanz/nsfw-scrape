import { chromium } from 'playwright';

const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' });
const pg = await ctx.newPage();

const reqs = [];
pg.on('request', (r) => {
  const u = r.url();
  if (/\.(m3u8|mp4|ts)(\?|$)/i.test(u) || /manifest|m3u8|vdownload|stream|download/i.test(u)) {
    reqs.push({ url: u, method: r.method(), headers: r.headers() });
  }
});
pg.on('response', async (r) => {
  const u = r.url();
  if (/m3u8|manifest|vdownload/i.test(u)) {
    try { const t = await r.text(); console.log('RESP', r.status(), u.slice(0, 120), '=>', t.slice(0, 200).replace(/\n/g, ' | ')); } catch {}
  }
});

await pg.goto('https://hanime.tv/videos/hentai/spiral-over', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
// try to start playback
await pg.waitForTimeout( 3000);
await pg.click('video, .vjs-big-play-button, [class*=play]').catch(() => {});
await pg.waitForTimeout( 5000);

console.log('\n=== stream-related requests ===');
for (const r of reqs) {
  console.log(r.method, r.url.slice(0, 150));
  const h = r.headers;
  for (const k of ['x-signature', 'x-time', 'x-csrf-token', 'x-signature-version', 'referer', 'cookie']) {
    if (h[k]) console.log('   ', k, '=', String(h[k]).slice(0, 50));
  }
}
await b.close();
