import { Impit } from 'impit';
const it = new Impit({ browser: 'chrome' });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const H = { 'user-agent': UA };

for (const f of ['BLboX1K_.js', 'Cm_UMToU.js']) {
  const r = await it.fetch('https://hanime.tv/_astro/' + f, { headers: H });
  const js = await r.text();
  console.log('\n########## ' + f + ' (len ' + js.length + ') ##########');
  for (const kw of ['htv_player_handshake', 'importKey', 'crypto.subtle', 'AES-GCM', 'aes-256', 'getRandomValues', 'encrypt', 'decrypt', 'directive', '/api/v11/download', 'download', 'manifest', '.mp4', 'token', 'base64', 'fromCharCode', 'secret']) {
    let i = 0, cnt = 0;
    while ((i = js.indexOf(kw, i)) >= 0 && cnt < 2) {
      console.log('  [' + kw + '#' + cnt + '] ...' + js.slice(Math.max(0, i - 70), i + 160).replace(/\n/g, ' ') + '...');
      i += kw.length; cnt++;
    }
  }
}
