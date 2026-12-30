import { chromium } from 'playwright';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ userAgent: UA });
const pg = await ctx.newPage();
const hashed = [];
// wrap crypto.subtle.digest to capture inputs
await pg.addInitScript(() => {
  window.__hashlog = [];
  if (window.crypto?.subtle) {
    const orig = window.crypto.subtle.digest.bind(window.crypto.subtle);
    window.crypto.subtle.digest = async function (algo, data) {
      try {
        let s = '';
        if (data instanceof ArrayBuffer) s = new TextDecoder().decode(data);
        else if (ArrayBuffer.isView(data)) s = new TextDecoder().decode(data);
        else s = String(data);
        window.__hashlog.push({ algo, input: s });
      } catch (e) {}
      return orig(algo, data);
    };
  }
});
await pg.goto('https://hanime.tv/videos/hentai/spiral-over', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
await pg.waitForTimeout(5000);
const v = await pg.evaluate(() => ({ s: window.ssignature, t: window.stime, log: window.__hashlog }));
console.log('ssignature=', v.s);
console.log('stime=', v.t);
console.log('=== crypto.subtle.digest inputs (' + (v.log?.length || 0) + ') ===');
(v.log || []).slice(0, 30).forEach((x, i) => console.log(i, x.algo, '|', JSON.stringify(x.input).slice(0, 120)));
await b.close();
