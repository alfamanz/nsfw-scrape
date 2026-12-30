import { Impit } from 'impit';
import vm from 'node:vm';
import crypto from 'node:crypto';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const it = new Impit({ browser: 'chrome' });
const r = await it.fetch('https://hanime-cdn.com/js/vendor.6cb274d12de4872d245a5bc7781bdc5e.min.js', { headers: { 'user-agent': UA } });
const vendorJs = await r.text();

const captured = [];
function makeSandbox() {
  const sb = {};
  sb.window = sb; sb.self = sb; sb.globalThis = sb;
  sb.navigator = { userAgent: UA, language: 'en-US', vendor: 'Google Inc.' };
  sb.location = { href: 'https://hanime.tv/', origin: 'https://hanime.tv', protocol: 'https:' };
  sb.document = {
    currentScript: null, getElementsByTagName: () => [], querySelector: () => null, querySelectorAll: () => [],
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
  return sb;
}

const sandbox = makeSandbox();
const ctx = vm.createContext(sandbox);
try { vm.runInContext(vendorJs, ctx, { timeout: 20000 }); } catch (e) { console.log('run err (ok if wasm async):', e.message.slice(0, 80)); }

// let the async WASM instantiation + init complete
for (let i = 0; i < 10; i++) {
  await new Promise(res => setTimeout(res, 500));
  if (sandbox.ssignature) break;
}
console.log('=== after init ===');
console.log('ssignature=', sandbox.ssignature);
console.log('stime=', sandbox.stime);
console.log('captured=', captured);
console.log('wasmExports ready=', !!sandbox.wasmExports, '| Module.exportsA=', !!(sandbox.wasmExports && sandbox.wasmExports.A));
