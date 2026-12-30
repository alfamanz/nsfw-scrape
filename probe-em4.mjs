import { Impit } from 'impit';
import vm from 'node:vm';
import crypto from 'node:crypto';

process.on('unhandledRejection', () => {});
process.on('uncaughtException', () => {});

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const it = new Impit({ browser: 'chrome' });
const r = await it.fetch('https://hanime-cdn.com/js/vendor.6cb274d12de4872d245a5bc7781bdc5e.min.js', { headers: { 'user-agent': UA } });
const vendorJs = await r.text();

const captured = [];
const sb = {};
sb.window = sb; sb.self = sb; sb.globalThis = sb;
const loc = { href: 'https://hanime.tv/', origin: 'https://hanime.tv', protocol: 'https:', host: 'hanime.tv', hostname: 'hanime.tv', pathname: '/', search: '', hash: '' };
sb.location = loc;
sb.navigator = { userAgent: UA, language: 'en-US', vendor: 'Google Inc.', platform: 'Win32' };
sb.document = {
  currentScript: null, location: loc, getElementsByTagName: () => [], querySelector: () => null, querySelectorAll: () => [],
  createElement: () => ({ setAttribute() {}, style: {}, appendChild() {} }),
  addEventListener() {}, removeEventListener() {}, head: { appendChild() {} }, body: {}, scripts: [],
};
sb.performance = { now: () => Date.now() };
sb.setTimeout = setTimeout; sb.clearTimeout = clearTimeout; sb.setInterval = setInterval; sb.clearInterval = clearInterval;
sb.atob = (s) => Buffer.from(s, 'base64').toString('binary');
sb.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
sb.TextEncoder = TextEncoder; sb.TextDecoder = TextDecoder;
sb.crypto = crypto; sb.console = console; sb.WebAssembly = WebAssembly;
sb.Event = class { constructor(t) { this.type = t; } };
sb.CustomEvent = class extends sb.Event { constructor(t, d) { super(t); this.detail = d && d.detail; } };
sb.addEventListener = () => {}; sb.removeEventListener = () => {};
Object.defineProperty(sb, 'ssignature', {
  configurable: true,
  get() { return this._sig; },
  set(v) { this._sig = v; captured.push(v); },
});

const ctx = vm.createContext(sb);
try { vm.runInContext(vendorJs, ctx, { timeout: 20000 }); } catch {}

// wait for wasm ready
for (let i = 0; i < 20 && !sb.wasmExports; i++) await new Promise(res => setTimeout(res, 250));
console.log('wasmExports ready=', !!sb.wasmExports, '| exports=', sb.wasmExports ? Object.keys(sb.wasmExports) : 'none');

// try to trigger signature via each export (skip z=memory, A=init)
const wx = sb.wasmExports || {};
const stime = Math.floor(Date.now() / 1000);
for (const k of Object.keys(wx)) {
  if (k === 'z' || k === 'A') continue;
  if (typeof wx[k] !== 'function') continue;
  for (const args of [[], [stime], [32], [stime, 32], [32, stime]]) {
    const before = captured.length;
    try { wx[k](...args); } catch {}
    await new Promise(res => setTimeout(res, 20));
    if (captured.length > before) {
      console.log('*** TRIGGERED by export', k, 'args=', JSON.stringify(args), '-> ssignature=', captured[captured.length - 1]);
    }
  }
}
// also try emscripten asm_const dispatcher if exposed
console.log('=== final ===');
console.log('ssignature=', sb.ssignature);
console.log('stime=', sb.stime);
console.log('captured=', captured);
