import { chromium } from 'playwright';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ userAgent: UA });
const pg = await ctx.newPage();
const assigns = [];
await pg.addInitScript(() => {
  window.__assigns = [];
  let _v;
  Object.defineProperty(window, 'ssignature', {
    configurable: true,
    get() { return _v; },
    set(val) { _v = val; try { window.__assigns.push({ val, stack: new Error().stack }); } catch (e) {} },
  });
  let _t;
  Object.defineProperty(window, 'stime', {
    configurable: true,
    get() { return _t; },
    set(val) { _t = val; try { window.__assigns.push({ stime: val, stack: new Error().stack }); } catch (e) {} },
  });
});
await pg.goto('https://hanime.tv/videos/hentai/spiral-over', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
await pg.waitForTimeout(5000);
const v = await pg.evaluate(() => ({ sig: window.ssignature, t: window.stime, assigns: window.__assigns }));
console.log('ssignature=', v.sig, '| stime=', v.t);
console.log('=== assignments (' + (v.assigns?.length || 0) + ') ===');
(v.assigns || []).forEach((a, i) => {
  console.log('---', i, 'val=', JSON.stringify(a.val ?? a.stime).slice(0, 80));
  console.log((a.stack || '').split('\n').slice(0, 6).join('\n'));
});
await b.close();
