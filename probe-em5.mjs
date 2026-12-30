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
for (let i = 0; i < 20 && !sb.wasmExports; i++) await new Promise(res => setTimeout(res, 250));
const wx = sb.wasmExports || {};
console.log('ready=', !!sb.wasmExports, '| A..I=', ['A','B','C','D','E','F','G','H','I'].map(k=>k+':'+typeof wx[k]).join(' '));

const tryCall = (label, fn) => {
  const before = captured.length;
  try { fn(); } catch (e) {}
  const got = captured.slice(before);
  console.log(label, got.length ? '=> SIG=' + got[got.length-1] : '=> (no sig)');
};

// _on_window_event (B), _main (C). A already ran at init.
for (const args of [[], [0], [0,0], [1,0], [32,0]]) {
  tryCall('B _on_window_event('+JSON.stringify(args)+')', () => wx.B && wx.B(...args));
  await new Promise(res => setTimeout(res, 30));
}
for (const args of [[], [0,0], [1,0], [0], [1,32]]) {
  tryCall('C _main('+JSON.stringify(args)+')', () => wx.C && wx.C(...args));
  await new Promise(res => setTimeout(res, 30));
}
console.log('=== final ===');
console.log('ssignature=', sb.ssignature, '| stime=', sb.stime, '| captured=', captured);
