import { Impit } from 'impit';
import { load } from 'cheerio';

const urls = {
  home: 'https://www.pornhub.com/',
  search: 'https://www.pornhub.com/video/search?search=xxx&page=2',
  detail: 'https://www.pornhub.com/view_video.php?viewkey=6b1d34e373746',
};

const it = new Impit({
  browser: 'chrome',
  ignoreTlsErrors: false,
  proxyUrl: process.env.PROXY_URL || undefined,
});

for (const [name, url] of Object.entries(urls)) {
  try {
    const r = await it.fetch(url, {
      headers: {
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.9',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      redirect: 'follow',
    });
    const html = await r.text();
    const $ = load(html);
    const cards = $('li.videoBox, li.pcVideoListItem.videoblock').length;
    const next = $('a[href*="page="]:contains("Next"), .orangeButton:contains("Next")').attr('href') || null;
    const flash = html.match(/flashvars_\d+ = ({[\s\S]{0,80})/)?.[1] || null;
    const mediaDefs = html.includes('mediaDefinitions');
    const title = $('title').text();
    console.log(`[${name}] status=${r.status} title="${title}" cards=${cards} next=${next} flashvars=${!!flash} mediaDefs=${mediaDefs} len=${html.length}`);
    if (name === 'detail') {
      const md = html.match(/"mediaDefinitions":\[.*?\]/s)?.[0]?.slice(0, 400);
      console.log(`[detail] mediaDefs sample: ${md}`);
    }
  } catch (e) { console.error(`[${name}] ERROR: ${e.message}`); }
}
await it.close();
console.log('DONE');
