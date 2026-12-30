import { Impit } from 'impit';
import vm from 'node:vm';
import crypto from 'node:crypto';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const it = new Impit({ browser: 'chrome' });
const r = await it.fetch('https://hanime-cdn.com/js/vendor.6cb274d12de4872d245a5bc7781bdc5e.min.js', { headers: { 'user-agent': UA } });
const vendorJs = await r.text();

const sandbox = {};
sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
sandbox.navigator = { userAgent: UA, language: 'en-US', vendor: 'Google Inc.' };
sandbox.location = { href: 'https://hanime.tv/', origin: 'https://hanime.tv', protocol: 'https:' };
sandbox.document = {
  currentScript: null, getElementsByTagName: () => [], querySelector: () => null, querySelectorAll: () => [],
  createElement: () => ({ setAttribute() {}, style: {}, appendChild() {} }),
  addEventListener() {}, head: { appendChild() {} }, body: {}, scripts: [],
};
sandbox.performance = { now: () => Date.now() };
sandbox.setTimeout = setTimeout; sandbox.clearTimeout = clearTimeout; sandbox.setInterval = setInterval; sandbox.clearInterval = clearInterval;
sandbox.atob = (s) => Buffer.from(s, 'base64').toString('binary');
sandbox.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
sandbox.TextEncoder = TextEncoder; sandbox.TextDecoder = TextDecoder;
sandbox.crypto = crypto; sandbox.console = console; sandbox.WebAssembly = WebAssembly;
sandbox.Event = class { constructor(t) { this.type = t; } };
sandbox.CustomEvent = class extends sandbox.Event { constructor(t, d) { super(t); this.detail = d?.detail; } };
// hook ssignature setter
let captured = [];
Object.defineProperty(sandbox, 'ssignature', {
  configurable: true,
  get() { return this._sig; },
  set(v) { this._sig = v; captured.push(v); },
});

const ctx = vm.createContext(sandbox);
vm.runInContext(vendorJs, ctx, { timeout: 15000 });

// wait for wasm-ready / runtime
await new Promise(res => setTimeout(res, 2500));

const wx = sandbox.wasmExports || sandbox.Module?.wasmExports;
console.log('wasmExports type=', typeof wx, wx ? Object.keys(wx) : 'none');
console.log('Module keys=', sandbox.Module ? Object.keys(sandbox.Module).slice(0, 20) : 'no Module');

// try calling each wasm export to trigger signature
const stime = Math.floor(Date.now() / 1000);
if (wx) {
  for (const k of Object.keys(wx)) {
    if (typeof wx[k] !== 'function') continue;
    for (const args of [[], [stime], [stime, 0], [0, stime], [32]]) {
      try { wx[k](...args); } catch {}
    }
  }
}
// also try _emscripten_asm_const_int if present
for (const fnName of ['_emscripten_asm_const_int', 'runEmAsmFunction']) {
  const f = sandbox[fnName] || sandbox.Module?.[fnName];
  if (typeof f === 'function') {
    for (let idx = 0; idx < 20; idx++) {
      try { f(idx, 0, 0); } catch {}
    }
  }
}
console.log('captured ssignature=', captured);
console.log('window.ssignature=', sandbox.ssignature, '| window.stime=', sandbox.stime);
