import { chromium } from 'playwright';

const b = await chromium.launch({ headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', viewport: { width: 1280, height: 800 } });
const pg = await ctx.newPage();

const reqs = [];
pg.on('request', (r) => {
  const u = r.url();
  if (/hanime|freeanime|pixel|\.m3u8|\.mp4|\.ts|cdn|api/i.test(u) && !/\.(png|jpg|jpeg|gif|svg|woff|css)(\?|$)/i.test(u)) {
    reqs.push({ url: u, method: r.method(), h: r.headers() });
  }
});

await pg.goto('https://hanime.tv/videos/hentai/spiral-over', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
await pg.waitForTimeout(4000);
// force play
await pg.evaluate(() => { const v = document.querySelector('video'); if (v) { v.muted = true; v.play().catch(() => {}); } }).catch(() => {});
await pg.waitForTimeout(4000);
const vids = await pg.evaluate(() => [...document.querySelectorAll('video')].map(v => ({ src: v.src, currentSrc: v.currentSrc, rs: v.readyState })));
console.log('videos=', JSON.stringify(vids));

console.log('\n=== network (filtered) ===');
for (const r of reqs) {
  const sig = r.h['x-signature'];
  console.log(r.method, r.url.slice(0, 130), sig ? '[SIGNED]' : '');
}
await b.close();
