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
  currentScript: null,
  getElementsByTagName: () => [], querySelector: () => null, querySelectorAll: () => [],
  createElement: () => ({ setAttribute() {}, style: {}, appendChild() {} }),
  addEventListener() {}, head: { appendChild() {} }, body: {}, scripts: [],
};
sandbox.performance = { now: () => Date.now() };
sandbox.setTimeout = setTimeout; sandbox.clearTimeout = clearTimeout;
sandbox.atob = (s) => Buffer.from(s, 'base64').toString('binary');
sandbox.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
sandbox.TextEncoder = TextEncoder; sandbox.TextDecoder = TextDecoder;
sandbox.crypto = crypto; sandbox.console = console;
sandbox.WebAssembly = WebAssembly;
sandbox.ssignature = undefined; sandbox.stime = undefined;

const ctx = vm.createContext(sandbox);
try { vm.runInContext(vendorJs, ctx, { timeout: 15000 }); console.log('vendor.js ran OK.'); }
catch (e) { console.log('vendor.js threw:', e.message.slice(0, 100)); }
console.log('ssignature=', sandbox.ssignature);
console.log('stime=', sandbox.stime);
console.log('emscripten-ish keys=', Object.keys(sandbox).filter(k => /Module|wasm|emscripten|asm|HEAP|___|sig|htv/i.test(k)).slice(0, 25));
