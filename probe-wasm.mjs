import { Impit } from 'impit';
const it = new Impit({ browser: 'chrome' });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const r = await it.fetch('https://hanime-cdn.com/js/vendor.6cb274d12de4872d245a5bc7781bdc5e.min.js', { headers: { 'user-agent': UA } });
const js = await r.text();

// extract base64 wasm
const m = js.match(/base64Decode\("([A-Za-z0-9+/=]+)"\)/);
if (!m) { console.log('no wasm b64 found'); process.exit(1); }
const wasmBuf = Buffer.from(m[1], 'base64');
console.log('wasm bytes=', wasmBuf.length);

const mod = new WebAssembly.Module(wasmBuf);
console.log('=== exports ===');
console.log(WebAssembly.Module.exports(mod).map(e => e.kind + ':' + e.name).join(', '));
console.log('=== imports ===');
const imps = WebAssembly.Module.imports(mod);
console.log(imps.map(i => i.module + '.' + i.name + ':' + i.kind).join(', '));
