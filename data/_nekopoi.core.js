#!/usr/bin/env node
/**
 * nekopoi.js — standalone scraper (+ downloader) for nekopoi.care
 * Folder tujuan simpan video: ./dataset_video/adult/ (folder yang sama dengan file ini)
 *
 * Modul:
 *   import { home, search, detail, resolveOuo, downloadPixeldrain } from './nekopoi.js';
 *
 * CLI:
 *   node nekopoi.js home [--page N] [--json]
 *   node nekopoi.js search <q> [--pages N] [--json]
 *   node nekopoi.js detail <url|slug> [--json]
 *   node nekopoi.js resolve <ouo-url>            # coba bypass ouo.io -> url asli
 *   node nekopoi.js dl <pixeldrain-url> [--out x.mp4]   # download direct (tanpa captcha)
 *
 * CATATAN JUJUR:
 *  - Link download di nekopoi dibungkus shortener ouo.io yang pakai Turnstile captcha.
 *    resolveOuo() mencoba POST form "I'm a human"; jika captcha aktif, ia mengembalikan
 *    link ouo apa adanya (butuh solve manual / solver service).
 *  - Pixeldrain bisa di-download langsung via https://pixeldrain.com/api/file/<id> (tanpa captcha).
 *  - Streaming embed (playmogo) juga di-wall Turnstile, jadi tidak dipakai untuk download.
 */

import { Impit } from 'impit';
import { load } from 'cheerio';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, '..', 'downloads');
fs.mkdirSync(OUT_DIR, { recursive: true });

const BASE = 'https://nekopoi.care';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let _it = null;
function client() {
  if (!_it) _it = new Impit({ browser: 'chrome' });
  return _it;
}

export async function get(url, opts = {}) {
  for (let a = 1; a <= 3; a++) {
    try {
      const r = await client().fetch(url, {
        headers: {
          accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
          'accept-language': 'en-US,en;q=0.9',
          'user-agent': UA,
          referer: opts.referer || BASE + '/',
          ...opts.headers,
        },
        redirect: opts.redirect || 'follow',
      });
      if (r.status === 200) return opts.raw ? r : await r.text();
    } catch (e) { /* retry */ }
    await sleep(1500 * a);
  }
  return null;
}

const abs = (h) => (!h ? null : h.startsWith('http') ? h : BASE + h);
const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

// thumbnail on cards lives in a background-image style
function bgThumb($el) {
  const style = $el.attr('style') || '';
  const m = style.match(/background-image:\s*url\(['"]?([^'")]+)['"]?\)/i);
  return m ? m[1] : null;
}

// ---------- parsing ----------

function parseCards($) {
  const out = [];
  const seen = new Set();

  // home / category: div.nk-post-card
  $('div.nk-post-card').each((_, el) => {
    const $el = $(el);
    const $a = $el.find('.nk-post-meta h2 a').first();
    const href = $a.attr('href');
    if (!href || seen.has(href)) return;
    seen.add(href);
    const date = $el.find('.nk-post-meta span').first().text();
    out.push({
      title: clean($a.text()) || null,
      url: abs(href),
      slug: href.replace(/\/+$/, '').split('/').pop(),
      thumb: bgThumb($el.find('.nk-thumb-crop').first()) || bgThumb($el.find('[style*="background-image"]').first()),
      date: clean(date) || null,
    });
  });

  // search results: a.nk-search-item
  $('a.nk-search-item').each((_, el) => {
    const $el = $(el);
    const href = $el.attr('href');
    if (!href || seen.has(href)) return;
    seen.add(href);
    out.push({
      title: clean($el.find('.nk-search-info h2').first().text()) || null,
      url: abs(href),
      slug: href.replace(/\/+$/, '').split('/').pop(),
      thumb: bgThumb($el.find('.nk-search-thumb').first()) || bgThumb($el.find('[style*="background-image"]').first()),
      genres: clean($el.find('.nk-search-genres').first().text()) || null,
      description: clean($el.find('.nk-search-desc').first().text()) || null,
    });
  });

  return out;
}

function parseNext($) {
  const href = $('a.next.page-numbers, a.page-numbers.next, .nav-links a.next').first().attr('href');
  return href ? abs(href) : null;
}

// download rows: quality + per-host links (ouo-wrapped)
function parseDownloadRows($) {
  const rows = [];
  $('div.nk-download-row').each((_, row) => {
    const $row = $(row);
    const name = clean($row.find('div.nk-download-name').first().text());
    const quality = name.match(/\[(\d{3,4}p)\]/i)?.[1] || null;
    const links = [];
    $row.find('div.nk-download-links a').each((_, a) => {
      const $a = $(a);
      links.push({ host: clean($a.text()), url: $a.attr('href') || null });
    });
    rows.push({ name, quality, links });
  });
  return rows;
}

// nekopoi info lines use the pattern: <b>Label :</b> value  (inside a <p class="separator"> etc)
function parseLabeled($, label) {
  const b = $('b').filter((_, el) => new RegExp('^\\s*' + label + '\\s*:?\\s*$', 'i').test($(el).text())).first();
  if (!b.length) return null;
  const raw = b.parent().text().replace(/\s+/g, ' ').trim();
  return raw.replace(new RegExp('^' + label + '\\s*:\\s*', 'i'), '').trim() || null;
}

function parseDetail(html) {
  const $ = load(html);
  const txt = (sel) => clean($(sel).first().text()) || null;

  const title = txt('h1') || txt('title')?.replace(/\s*\|\s*NekoPoi.*$/i, '');
  const url = $('meta[property="og:url"]').attr('content') || $('link[rel=canonical]').attr('content') || null;

  // date lives in the span that carries the calendar icon
  const date = clean($('span.dashicons-calendar-alt').first().parent().text()) || txt('time') || null;

  // genres: <b>Genre :</b> comma-separated text
  const genreRaw = parseLabeled($, 'Genre');
  const genres = genreRaw ? genreRaw.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 30) : [];

  const synopsis = clean($('meta[property="og:description"]').attr('content') || parseLabeled($, 'Sinopsis')) || null;
  const duration = parseLabeled($, 'Durasi');
  const studio = parseLabeled($, 'Produser') || parseLabeled($, 'Studio') || parseLabeled($, 'Pembuat');
  const score = parseLabeled($, 'Skor') || parseLabeled($, 'Rating');

  // streaming embeds (playmogo etc) — kept for reference, walled by Turnstile
  const embeds = [];
  $('iframe').each((_, f) => {
    const src = $(f).attr('src');
    if (src && !/discord\.com/i.test(src)) embeds.push(src);
  });

  // related / recommended videos
  const related = [];
  const seen = new Set();
  $('.nk-recommended a, .nk-related-section a').each((_, a) => {
    const href = $(a).attr('href');
    const t = clean($(a).clone().children().remove().end().text()) || clean($(a).attr('original-title')?.replace(/<[^>]+>/g, ' '));
    if (!href || !t || seen.has(href) || /genre-list|category|jadwal/i.test(href)) return;
    seen.add(href);
    related.push({ title: t, url: abs(href) });
  });

  return {
    title,
    url,
    date,
    duration,
    studio,
    score,
    genres,
    synopsis,
    embeds,
    downloads: parseDownloadRows($),
    related: related.slice(0, 24),
  };
}

// ---------- API ----------

const num = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; };

export async function home(params = {}) {
  const page = num(params.page, 1);
  const url = page > 1 ? `${BASE}/page/${page}/` : `${BASE}/`;
  const h = await get(url);
  if (!h) return { error: 'fetch failed' };
  const $ = load(h);
  return { page, cards: parseCards($), next: parseNext($) };
}

export async function search(params = {}) {
  const q = params.q || params.query || 'hentai';
  const page = num(params.page, 1);
  const maxPages = num(params.maxPages, 1);
  const pages = [];
  let url = page > 1 ? `${BASE}/search/${encodeURIComponent(q)}/page/${page}/` : `${BASE}/search/${encodeURIComponent(q)}/`;
  for (let p = 0; p < maxPages && url; p++) {
    const h = await get(url);
    if (!h) break;
    const $ = load(h);
    const cards = parseCards($);
    const next = parseNext($);
    pages.push({ page: page + p, url, cards, next });
    url = next;
    if (url) await sleep(1000 + Math.random() * 1000);
  }
  return { query: q, pages };
}

export async function category(params = {}) {
  const slug = params.slug || params.name || 'hentai';
  const page = num(params.page, 1);
  const url = page > 1 ? `${BASE}/category/${slug}/page/${page}/` : `${BASE}/category/${slug}/`;
  const h = await get(url);
  if (!h) return { error: 'fetch failed' };
  const $ = load(h);
  return { category: slug, page, cards: parseCards($), next: parseNext($) };
}

export async function detail(params = {}) {
  const target = params.url || params.slug || params.id || null;
  if (!target) return { error: 'url or slug required' };
  const url = target.startsWith('http') ? target : `${BASE}/${target.replace(/^\/+|\/+$/g, '')}/`;
  const h = await get(url);
  if (!h) return { error: 'fetch failed', url };
  return { ...parseDetail(h) };
}

// ---------- ouo.io resolver (attempt; Turnstile may block) ----------

export async function resolveOuo(ouoUrl) {
  if (!ouoUrl) return { error: 'ouo url required' };
  try {
    // STEP 1: GET ouo page -> captcha-form token
    const r1 = await get(ouoUrl, { raw: true });
    if (!r1) return { error: 'fetch failed', url: ouoUrl };
    const h1 = await r1.text();
    let $ = load(h1);
    const t1 = $('form#form-captcha input[name=_token]').attr('value');
    const goAction = $('form#form-captcha').attr('action');
    if (!t1 || !goAction) {
      return { resolved: r1.url !== ouoUrl ? r1.url : null, url: ouoUrl, note: 'no captcha form (already resolved?)' };
    }

    // STEP 2: POST /go/<id> -> "Get Link" form (form-go) with a fresh token
    const r2 = await client().fetch(goAction, {
      method: 'POST',
      headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded', referer: r1.url, origin: 'https://ouo.io' },
      body: new URLSearchParams({ _token: t1, 'x-token': '', 'v-token': 'vm' }).toString(),
      redirect: 'manual',
    });
    if (r2.headers.get('location')) return { resolved: r2.headers.get('location'), url: ouoUrl, steps: 2 };
    const h2 = await r2.text();
    $ = load(h2);
    const formGo = $('form#form-go');
    const finalAction = formGo.attr('action');
    const t2 = formGo.find('input[name=_token]').attr('value');

    // some variants put the destination directly in the step-2 body
    const direct = (h2.match(/https?:\/\/[^"'<>\s]+/g) || []).find((u) => /pixeldrain|mp4upload|gofile|desustorage|archive|drive\.google|buzzhe|sendit|mediafire/i.test(u));
    if (!finalAction && direct) return { resolved: direct, url: ouoUrl, steps: 2 };

    // STEP 3: POST to the "Get Link" action -> 302 to destination
    if (finalAction && t2) {
      const r3 = await client().fetch(finalAction, {
        method: 'POST',
        headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded', referer: r2.url || 'https://ouo.io/', origin: 'https://ouo.io' },
        body: new URLSearchParams({ _token: t2, 'x-token': '' }).toString(),
        redirect: 'manual',
      });
      const loc = r3.headers.get('location');
      if (loc) return { resolved: loc, url: ouoUrl, steps: 3 };
      const h3 = await r3.text();
      const dest = (h3.match(/https?:\/\/[^"'<>\s]+/g) || []).find((u) => /pixeldrain|mp4upload|gofile|desustorage|archive|drive\.google|buzzhe|sendit|mediafire/i.test(u));
      return { resolved: dest || null, url: ouoUrl, steps: 3, captchaRequired: !dest };
    }

    return { resolved: null, url: ouoUrl, captchaRequired: true, note: 'unexpected layout' };
  } catch (e) {
    return { error: e.message, url: ouoUrl };
  }
}

// ---------- Pixeldrain direct download (no captcha) ----------

function pixeldrainFileId(u) {
  return u.match(/pixeldrain\.com\/(?:api\/file\/|file\/)?([\w-]+)/i)?.[1] || null;
}

function httpToFile(url, outFile, headers = {}) {
  return new Promise((resolve, reject) => {
    const args = ['-y', '-user_agent', UA];
    for (const [k, v] of Object.entries(headers)) args.push('-headers', `${k}: ${v}\r\n`);
    args.push('-i', url, '-c', 'copy', outFile);
    const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    ff.stderr.on('data', (d) => { err = (err + d.toString()).slice(-3000); });
    ff.on('error', reject);
    ff.on('close', (code) => (code === 0 ? resolve(outFile) : reject(new Error('ffmpeg exit ' + code + '\n' + err))));
  });
}

export async function downloadPixeldrain(params = {}) {
  const src = params.url || params.id || null;
  if (!src) return { error: 'pixeldrain url/id required' };
  const id = pixeldrainFileId(src);
  if (!id) return { error: 'not a pixeldrain url', url: src };
  const fileUrl = `https://pixeldrain.com/api/file/${id}`;
  const safe = (params.out || `nekopoi_${id}`).replace(/\.mp4$/, '') + '.mp4';
  const outFile = path.isAbsolute(safe) ? safe : path.join(OUT_DIR, safe);
  try {
    await httpToFile(fileUrl, outFile);
  } catch (e) {
    return { error: 'download failed: ' + e.message, url: fileUrl };
  }
  const stat = fs.statSync(outFile);
  return { ok: true, file: outFile, bytes: stat.size, id, source: fileUrl };
}

export default { name: 'nekopoi', home, search, category, detail, resolveOuo, downloadPixeldrain };

// ---------- CLI ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  const flag = (n) => { const i = rest.indexOf('--' + n); return i >= 0 ? (rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[i + 1] : true) : undefined; };
  const positional = rest.filter((a, i) => !a.startsWith('--') && !rest[i - 1]?.startsWith('--'));
  const show = (o) => console.log(JSON.stringify(o, null, 2));
  (async () => {
    try {
      if (cmd === 'home') show(await home({ page: flag('page') || 1 }));
      else if (cmd === 'search') show(await search({ q: positional[0] || 'hentai', page: flag('page') || 1, maxPages: flag('pages') || 1 }));
      else if (cmd === 'category') show(await category({ slug: positional[0] || 'hentai', page: flag('page') || 1 }));
      else if (cmd === 'detail') show(await detail({ url: positional[0] }));
      else if (cmd === 'resolve') show(await resolveOuo(positional[0]));
      else if (cmd === 'dl') show(await downloadPixeldrain({ url: positional[0], out: flag('out') }));
      else console.log('Usage:\n  node nekopoi.js home|search|category|detail|resolve|dl ...');
    } catch (e) { console.error('ERROR:', e.message); process.exit(1); }
  })();
}
