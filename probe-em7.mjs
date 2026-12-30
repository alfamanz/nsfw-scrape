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
const listeners = new Map();
const sb = {};
sb.window = sb; sb.self = sb; sb.globalThis = sb;
sb.top = sb; sb.parent = sb; sb.frameElement = null;
const loc = { href: 'https://hanime.tv/', origin: 'https://hanime.tv', protocol: 'https:', host: 'hanime.tv', hostname: 'hanime.tv', pathname: '/', search: '', hash: '', port: '', toString() { return this.href; } };
sb.location = loc;
sb.navigator = { userAgent: UA, language: 'en-US', vendor: 'Google Inc.', platform: 'Win32' };
sb.document = {
  currentScript: null, location: loc, URL: loc.href, baseURI: loc.href,
  getElementsByTagName: () => [], querySelector: () => null, querySelectorAll: () => [],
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
sb.addEventListener = (t, f) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(f); };
sb.removeEventListener = (t, f) => { const a = listeners.get(t) || []; const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); };
sb.dispatchEvent = (e) => { const a = listeners.get(e && e.type) || []; for (const f of [...a]) { try { f(e); } catch {} } return true; };
Object.defineProperty(sb, 'ssignature', {
  configurable: true,
  get() { return this._sig; },
  set(v) { this._sig = v; captured.push(v); },
});

const ctx = vm.createContext(sb);
try { vm.runInContext(vendorJs, ctx, { timeout: 20000 }); } catch {}
for (let i = 0; i < 20 && !sb.wasmExports; i++) await new Promise(res => setTimeout(res, 250));
console.log('ready=', !!sb.wasmExports);

// trigger signature: dispatch the event the glue registered ('e')
for (const evName of ['e', 'sign', 'ready']) {
  const before = captured.length;
  try { sb.dispatchEvent(new sb.CustomEvent(evName, { detail: {} })); } catch {}
  await new Promise(res => setTimeout(res, 50));
  if (captured.length > before) { console.log('*** SIG via event', evName, '->', captured[captured.length - 1]); break; }
}
console.log('=== result ===');
console.log('ssignature=', sb.ssignature);
console.log('stime=', sb.stime);
console.log('captured=', captured);
