import { Impit } from 'impit';
const it = new Impit({ browser: 'chrome' });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const r = await it.fetch('https://hanime-cdn.com/js/vendor.6cb274d12de4872d245a5bc7781bdc5e.min.js', { headers: { 'user-agent': UA } });
const js = await r.text();
const wasmBuf = Buffer.from(js.match(/base64Decode\("([A-Za-z0-9+/=]+)"\)/)[1], 'base64');

// Build stub import object matching module imports (a.a .. a.y)
const mod = new WebAssembly.Module(wasmBuf);
const imps = WebAssembly.Module.imports(mod);
const importObj = {};
for (const i of imps) {
  if (!importObj[i.module]) importObj[i.module] = {};
  importObj[i.module][i.name] = (...args) => {
    // log calls to understand semantics
    if (i.name.charCodeAt(0) >= 97) {} // keep quiet
    return 0;
  };
}
// memory import? check
const memImp = imps.find(i => i.kind === 'memory');
const inst = new WebAssembly.Instance(mod, importObj);
const ex = inst.exports;
console.log('export keys=', Object.keys(ex));
console.log('memory size=', ex.z && ex.z.buffer ? ex.z.buffer.byteLength : 'no mem');

// Try calling each function export with stime-ish args, see which returns a 64-hex or string
const stime = Math.floor(Date.now() / 1000);
function tryCall(name, fn) {
  for (const args of [[stime], [stime, 0], [], [0], [stime, stime], [32, stime]]) {
    try {
      const ret = fn(...args);
      if (ret !== 0 && ret !== undefined) {
        // read as string from memory if pointer
        if (ex.z && typeof ret === 'number' && ret > 0) {
          try {
            const u8 = new Uint8Array(ex.z.buffer, ret, 128);
            let s = ''; for (let k = 0; k < 128 && u8[k]; k++) s += String.fromCharCode(u8[k]);
            if (s) { console.log('  ' + name + '(' + args + ') -> ptr string:', JSON.stringify(s.slice(0, 80))); }
          } catch {}
        }
      }
    } catch (e) { /* likely crashed on bad args */ }
  }
}
for (const [k, v] of Object.entries(ex)) {
  if (typeof v === 'function') tryCall(k, v);
}
