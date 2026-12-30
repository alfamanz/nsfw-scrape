import crypto from 'node:crypto';
import { chromium } from 'playwright';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ userAgent: UA });
const pg = await ctx.newPage();
await pg.goto('https://hanime.tv/videos/hentai/spiral-over', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
await pg.waitForTimeout(5000);
const v = await pg.evaluate(() => ({ s: window.ssignature, t: window.stime, sess: window.S?.session, csrf: window.S?.csrf_token }));
await b.close();
console.log('ssignature=', v.s);
console.log('stime=', v.t);
console.log('session=', JSON.stringify(v.sess));
console.log('csrf=', JSON.stringify(v.csrf));

const sha = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
const t = String(v.t);
const cands = {
  'sha256(stime)': sha(t),
  'sha256(stime+secret?)': null,
  'sha256(web2+stime)': sha('web2' + t),
  'sha256(stime+web2)': sha(t + 'web2'),
  'sha256(stime+session)': v.sess ? sha(t + v.sess) : null,
  'sha256(session+stime)': v.sess ? sha(v.sess + t) : null,
  'sha256(stime+csrf)': v.csrf ? sha(t + v.csrf) : null,
};
console.log('=== formula tests ===');
for (const [k, val] of Object.entries(cands)) {
  if (val) console.log((val === v.s ? 'MATCH  ' : 'no     ') + k + ' = ' + val.slice(0, 32));
}
