import { Impit } from 'impit';
import { chromium } from 'playwright';

// 1) real (stime, ssignature) pair
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ userAgent: UA });
const pg = await ctx.newPage();
await pg.goto('https://hanime.tv/videos/hentai/spiral-over', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
await pg.waitForTimeout(4000);
const real = await pg.evaluate(() => ({ sig: window.ssignature, t: window.stime }));
await b.close();
console.log('REAL stime=', real.t, 'sig=', real.sig);

// 2) WASM
const it = new Impit({ browser: 'chrome' });
const r = await it.fetch('https://hanime-cdn.com/js/vendor.6cb274d12de4872d245a5bc7781bdc5e.min.js', { headers: { 'user-agent': UA } });
const js = await r.text();
const wasmBuf = Buffer.from(js.match(/base64Decode\("([A-Za-z0-9+/=]+)"\)/)[1], 'base64');
const mod = new WebAssembly.Module(wasmBuf);
const imps = WebAssembly.Module.imports(mod);
const importObj = {};
for (const i of imps) { (importObj[i.module] ||= {})[i.name] = () => 0; }
const inst = new WebAssembly.Instance(mod, importObj);
const ex = inst.exports;
const mem = ex.z;

function readHex(ptr, len) {
  const u8 = new Uint8Array(mem.buffer, ptr, len);
  return Buffer.from(u8).toString('hex');
}
function readStr(ptr, max = 80) {
  const u8 = new Uint8Array(mem.buffer, ptr, max);
  let s = ''; for (let k = 0; k < max && u8[k]; k++) s += String.fromCharCode(u8[k]);
  return s;
}

const stime = real.t;
console.log('=== trying exports, comparing to real sig ===');
for (const [k, v] of Object.entries(ex)) {
  if (typeof v !== 'function') continue;
  for (const args of [[stime], [stime, 32], [32, stime], [stime, 0], []]) {
    try {
      const ret = v(...args);
      // try reading ret as ptr -> 32-byte hex, and as ptr -> string
      if (typeof ret === 'number' && ret > 0) {
        const hex = readHex(ret, 32);
        const str = readStr(ret);
        const match = hex === real.sig ? ' <== HEX MATCH' : (str === real.sig ? ' <== STR MATCH' : '');
        if (match || /^[0-9a-f]{16,}$/.test(str) || /^[0-9a-f]{64}$/.test(hex)) {
          console.log('  ' + k + '(' + args.join(',') + ') ret=' + ret + ' hex=' + hex.slice(0, 64) + ' str=' + JSON.stringify(str.slice(0, 40)) + match);
        }
      }
    } catch {}
  }
}
console.log('done');
