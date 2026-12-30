import { Impit } from 'impit';
const it = new Impit({ browser: 'chrome' });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const H = { 'user-agent': UA };

// Download the crypto-defining file(s). Find where encryptInsecureMessage (ne) is DEFINED.
// Search all _astro js for importKey / crypto.subtle / key constants.
const files = ['B44ElUPO.js', 'B8RVNPyy.js', 'C_6f_MY_.js', 'DwyRR1tE.js', 'CtpZb9En.js', 'BN0ffUOe.js', 'BeJyhS0G.js', 'BLboX1K_.js', 'BbzQgF9r.js', 'BmWSSWGE.js', '4EDn_lR_.js', 'Cm_UMToU.js', 'D4UHfvvo.js', 'BSt_Og6d.js', 'J1oPKRAk.js', 'BX3YAhnS.js'];
for (const f of files) {
  let js;
  try { const r = await it.fetch('https://hanime.tv/_astro/' + f, { headers: H }); js = await r.text(); } catch (e) { continue; }
  const hasCrypto = /importKey|crypto\.subtle|AES-GCM|getRandomValues/.test(js);
  if (!hasCrypto) continue;
  console.log('\n##### ' + f + ' (len ' + js.length + ') has crypto #####');
  for (const kw of ['importKey', 'crypto.subtle', 'AES-GCM', 'getRandomValues', 'encryptInsecureMessage', 'decryptInsecureMessage', 'function ne', 'function re', 'async function', 'fromBase64', 'atob', 'TextEncoder']) {
    let i = js.indexOf(kw);
    if (i >= 0) console.log('  [' + kw + '] ...' + js.slice(Math.max(0, i - 40), i + 200).replace(/\n/g, ' ') + '...');
  }
}
