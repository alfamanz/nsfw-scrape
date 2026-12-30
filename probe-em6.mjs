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
const listeners = new Map(); // type -> [fn]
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
// real event system
sb.addEventListener = (type, fn) => { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); };
sb.removeEventListener = (type, fn) => { const a = listeners.get(type) || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); };
sb.dispatchEvent = (evt) => { const a = listeners.get(evt && evt.type) || []; for (const fn of [...a]) { try { fn(evt); } catch {} } return true; };
Object.defineProperty(sb, 'ssignature', {
  configurable: true,
  get() { return this._sig; },
  set(v) { this._sig = v; captured.push(v); },
});

const ctx = vm.createContext(sb);
try { vm.runInContext(vendorJs, ctx, { timeout: 20000 }); } catch {}
for (let i = 0; i < 20 && !sb.wasmExports; i++) await new Promise(res => setTimeout(res, 250));
console.log('ready=', !!sb.wasmExports, '| registered listeners=', [...listeners.keys()]);
console.log('Module.ccall=', typeof (sb.Module && sb.Module.ccall));

// trigger signature by dispatching the event the glue registered (likely 'e')
for (const evName of ['e', 'sign', 'signature', 'ready']) {
  const before = captured.length;
  try { sb.dispatchEvent(new sb.CustomEvent(evName, { detail: {} })); } catch {}
  await new Promise(res => setTimeout(res, 50));
  if (captured.length > before) console.log('*** SIG via event', evName, '->', captured[captured.length-1]);
}
console.log('=== final ===');
console.log('ssignature=', sb.ssignature, '| stime=', sb.stime, '| captured=', captured);
