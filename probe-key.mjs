import { Impit } from 'impit';
const it = new Impit({ browser: 'chrome' });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const H = { 'user-agent': UA };

// gather all js URLs from the page + known bundles
const seeds = ['https://hanime.tv/videos/hentai/spiral-over'];
const jsUrls = new Set();
for (const s of seeds) {
  const r = await it.fetch(s, { headers: H });
  const h = await r.text();
  for (const m of h.matchAll(/\/_astro\/[A-Za-z0-9_\-]+\.js/g)) jsUrls.add('https://hanime.tv' + m[0]);
}
console.log('seed js:', [...jsUrls]);

// fetch each, find more chunk refs + grep crypto
const seen = new Set();
const queue = [...jsUrls];
const cryptoHits = [];
while (queue.length && seen.size < 40) {
  const u = queue.shift();
  if (seen.has(u)) continue;
  seen.add(u);
  try {
    const r = await it.fetch(u, { headers: H });
    const js = await r.text();
    // find nested chunk imports
    for (const m of js.matchAll(/\/_astro\/[A-Za-z0-9_\-]+\.js/g)) { const nu = 'https://hanime.tv' + m[0]; if (!seen.has(nu)) queue.push(nu); }
    for (const m of js.matchAll(/import\(\"\.?\/?([A-Za-z0-9_\-]+\.js)\"\)/g)) { const nu = 'https://hanime.tv/_astro/' + m[1]; if (!seen.has(nu)) queue.push(nu); }
    const hit = /AES-GCM|aes-?256|importKey|crypto\.subtle|handshake|encrypt\(|GCM/i.test(js);
    if (hit) {
      cryptoHits.push(u.split('/').pop() + ' len=' + js.length);
      for (const kw of ['AES-GCM', 'aes-256', 'importKey', 'crypto.subtle', 'handshake', 'getRandomValues', 'new Uint8Array', 'enc.encode', 'secretKey']) {
        let i = js.indexOf(kw);
        if (i >= 0) console.log('[' + u.split('/').pop() + '][' + kw + '] ...' + js.slice(Math.max(0, i - 60), i + 140).replace(/\n/g, ' ') + '...');
      }
    }
  } catch (e) {}
}
console.log('=== scanned', seen.size, 'js files; crypto hits:', cryptoHits);
