import { Impit } from 'impit';
import { chromium } from 'playwright';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// introspect runtime values
const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ userAgent: UA });
const pg = await ctx.newPage();
await pg.goto('https://hanime.tv/videos/hentai/spiral-over', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
await pg.waitForTimeout(5000);
const vals = await pg.evaluate(() => ({
  ssignature: window.ssignature, stime: window.stime,
  S: window.S ? Object.keys(window.S) : null,
  csrf: window.S?.csrf_token,
}));
console.log('=== runtime window values ===');
console.log(JSON.stringify(vals, null, 1).slice(0, 500));
await b.close();

// grep all chunks for ssignature assignment
const it = new Impit({ browser: 'chrome' });
const r = await it.fetch('https://hanime.tv/videos/hentai/spiral-over', { headers: { 'user-agent': UA } });
const h = await r.text();
const urls = new Set();
for (const m of h.matchAll(/\/_astro\/[A-Za-z0-9_\-]+\.js/g)) urls.add('https://hanime.tv' + m[0]);
for (const m of h.matchAll(/<link[^>]+href="([^"]+\.js)"/g)) urls.add(new URL(m[1], 'https://hanime.tv').href);
console.log('=== scanning', urls.size, 'js for ssignature/stime assignment ===');
for (const u of urls) {
  try {
    const rr = await it.fetch(u, { headers: { 'user-agent': UA } });
    const js = await rr.text();
    for (const kw of ['ssignature', 'stime', 'signature_version', 'createHmac', 'x-signature']) {
      const idx = js.indexOf(kw);
      if (idx >= 0 && (kw === 'ssignature' || kw === 'stime' ? /ssignature\s*=|stime\s*=|ssignature:|stime:/.test(js) : true)) {
        console.log('[' + u.split('/').pop() + '][' + kw + '] ...' + js.slice(Math.max(0, idx - 60), idx + 160).replace(/\n/g, ' ') + '...');
      }
    }
  } catch (e) {}
}
