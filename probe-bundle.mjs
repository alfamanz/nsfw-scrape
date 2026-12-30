import { Impit } from 'impit';
const it = new Impit({ browser: 'chrome' });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
for (const bundle of ['B44ElUPO.js', 'B8RVNPyy.js', 'C_6f_MY_.js', 'DwyRR1tE.js', 'BX3YAhnS.js']) {
  try {
    const r = await it.fetch('https://hanime.tv/_astro/' + bundle, { headers: { 'user-agent': UA } });
    const js = await r.text();
    const flags = {
      len: js.length,
      handshake: /handshake/i.test(js),
      aesgcm: /aes-?256-?gcm|AES-GCM|aesGcm|GCM/i.test(js),
      encrypt: /encrypt/i.test(js),
      freeanime: /freeanimehentai/i.test(js),
      video: /api\/v11\/(video|download|streams?)/i.test(js),
      subtle: /crypto\.subtle|importKey|AES-GCM/i.test(js),
    };
    console.log(bundle, JSON.stringify(flags));
    if (flags.handshake || flags.aesgcm || flags.video || flags.subtle) {
      for (const kw of ['handshake', 'download', 'AES-GCM', 'aes-256', 'importKey', 'crypto.subtle', 'csrf', 'turnstile', 'search_hvs', '/video', 'manifest']) {
        let idx = js.indexOf(kw);
        if (idx >= 0) console.log('   [' + kw + '] ...' + js.slice(Math.max(0, idx - 50), idx + 120).replace(/\n/g, ' ') + '...');
      }
    }
  } catch (e) { console.log(bundle, 'ERR', e.message.slice(0, 40)); }
}
