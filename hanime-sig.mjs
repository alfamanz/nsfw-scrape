import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VENDOR_PATH = path.join(__dirname, 'vendor.hanime.js');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let _ctx = null; // reuse vm context across calls

function buildContext(vendorJs) {
  const captured = [];
  const listeners = new Map();
  const sb = {};
  sb.window = sb; sb.self = sb; sb.globalThis = sb;
  sb.top = sb; sb.parent = sb; sb.frameElement = null;
  const loc = {
    href: 'https://hanime.tv/', origin: 'https://hanime.tv', protocol: 'https:',
    host: 'hanime.tv', hostname: 'hanime.tv', pathname: '/', search: '', hash: '', port: '',
    toString() { return this.href; },
  };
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
  return { sb, captured, ctx };
}

async function ensureCtx() {
  if (_ctx && _ctx.sb.wasmExports) return _ctx;
  const vendorJs = fs.readFileSync(VENDOR_PATH, 'utf8');
  _ctx = buildContext(vendorJs);
  // wait for wasm instantiation
  for (let i = 0; i < 40 && !_ctx.sb.wasmExports; i++) await new Promise((r) => setTimeout(r, 100));
  if (!_ctx.sb.wasmExports) throw new Error('WASM failed to instantiate');
  return _ctx;
}

// Returns { ssignature, stime } — fresh per call (dispatches event 'e').
export async function makeSignature() {
  const { sb, captured } = await ensureCtx();
  captured.length = 0;
  sb.dispatchEvent(new sb.CustomEvent('e', { detail: {} }));
  await new Promise((r) => setTimeout(r, 30));
  if (!sb.ssignature) throw new Error('signature not computed');
  return { ssignature: sb.ssignature, stime: sb.stime, version: 'web2' };
}

export default { makeSignature };
