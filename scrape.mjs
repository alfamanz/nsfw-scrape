import { Impit } from 'impit';
import { load } from 'cheerio';
import fs from 'fs';

const BASE = 'https://www.pornhub.com';
const OUT = 'data';
fs.mkdirSync(OUT, { recursive: true });

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const it = new Impit({ browser: 'chrome' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function get(url) {
  for (let a = 1; a <= 3; a++) {
    try {
      const r = await it.fetch(url, {
        headers: { accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'accept-language': 'en-US,en;q=0.9', 'user-agent': UA },
        redirect: 'follow',
      });
      if (r.status === 200) return await r.text();
      console.log(`  ! status ${r.status} on ${url} (attempt ${a})`);
    } catch (e) { console.log(`  ! ${e.message} (attempt ${a})`); }
    await sleep(2000 * a);
  }
  return null;
}

function parseCards($) {
  const out = [];
  $('li.videoBox, li.pcVideoListItem.videoblock').each((_, el) => {
    const $el = $(el);
    const href = $el.find('a[href*="view_video.php"]').first().attr('href');
    if (!href) return;
    out.push({
      videoId: $el.attr('data-video-id') || href.match(/viewkey=([\w]+)/)?.[1] || null,
      viewkey: href.match(/viewkey=([\w]+)/)?.[1] || null,
      title: $el.find('[class*="title"]').first().text().replace(/\s+/g, ' ').trim(),
      url: BASE + href,
      duration: $el.find('.duration, [class*="duration"]').first().text().trim(),
      thumb: $el.find('img').first().attr('src') || $el.find('img').first().attr('data-thumb_url') || null,
      rating: $el.find('.rating-up, .value, [class*="votes"]').first().text().trim() || null,
      views: $el.find('.views var, [class*="view"]').first().text().trim() || null,
    });
  });
  return out;
}

function parseNext($) {
  return $('a.orangeButton:contains("Next"), a[rel="next"], li.next a, a.nextButton').first().attr('href')
    ? BASE + $('a.orangeButton:contains("Next"), a[rel="next"], li.next a, a.nextButton').first().attr('href')
    : null;
}

function parseDetail(html) {
  const $ = load(html);
  const flashStr = html.match(/flashvars_\d+ = ({[\s\S]*?});/)?.[1] || null;
  let media = [];
  if (flashStr) {
    try {
      const fv = JSON.parse(flashStr.replace(/\\/g, '\\').replace(/"/g, '"'));
      media = (fv.mediaDefinitions || []).map(m => ({ quality: m.quality, format: m.format, url: m.videoUrl }));
    } catch {
      // flashvars contains JS-escaped JSON; retry raw with escaped slashes
      const raw = html.match(/"mediaDefinitions":\[.*?\]/s)?.[0];
      if (raw) { try { media = JSON.parse(raw).map(m => ({ quality: m.quality, format: m.format, url: m.videoUrl })); } catch {} }
    }
  }
  return {
    title: $('h1[itemprop="name"], h1.title').first().text().replace(/\s+/g, ' ').trim() || null,
    description: $('.video-description, [class*="description"]').first().text().replace(/\s+/g, ' ').trim().slice(0, 500) || null,
    duration: $('.duration').first().text().trim() || null,
    views: $('[itemprop="interactionCount"]').first().text().trim() || null,
    likes: $('.votesUp, [class*="voteUp"]').first().text().trim() || null,
    dislikes: $('.votesDown').first().text().trim() || null,
    tags: $('.video-tags a, a.tag').map((_, a) => $(a).text().trim()).get().slice(0, 25),
    related: parseCards($).slice(0, 40),
    media,
  };
}

// ---- list crawler: home + search with pagination ----
const listUrl = process.argv[2] || '/video/search?search=xxx';
const maxPages = parseInt(process.argv[3] || '3', 10);

const pages = [];
let url = listUrl.startsWith('http') ? listUrl : BASE + listUrl;
let page = 0;

// home has no pagination beyond /video
if (url.includes('/video/search') === false && url.endsWith('/')) {
  const h = await get(url);
  if (h) {
    const $ = load(h);
    pages.push({ page: 1, url, cards: parseCards($) });
    console.log(`[home] ${pages[0].cards.length} cards, next=${parseNext($)}`);
    url = parseNext($) || BASE + '/video'; // home "Next" button
  }
}

while (url && page < maxPages) {
  page++;
  console.log(`[${new Date().toISOString()}] GET ${url}`);
  const h = await get(url);
  if (!h) break;
  const $ = load(h);
  const cards = parseCards($);
  const next = parseNext($);
  pages.push({ page, url, cards, next });
  console.log(`  -> ${cards.length} cards, next=${next}`);
  url = next;
  await sleep(1500 + Math.random() * 1500);
}

// ---- detail crawl ----
const allLinks = [...new Map(pages.flatMap(p => p.cards).filter(c => c.viewkey).map(c => [c.viewkey, c])).values()];
console.log(`\nCrawling ${allLinks.length} unique videos...`);
const details = [];
for (const c of allLinks) {
  process.stdout.write(`GET ${c.viewkey} `);
  const h = await get(c.url);
  if (!h) { console.log('FAIL'); continue; }
  const d = parseDetail(h);
  d.viewkey = c.viewkey;
  d.listMeta = { title: c.title, duration: c.duration, thumb: c.thumb };
  details.push(d);
  console.log(`ok: "${d.title?.slice(0, 50)}" media=${d.media.length} tags=${d.tags.length}`);
  await sleep(1200 + Math.random() * 1200);
}

const slug = listUrl.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'home';
fs.writeFileSync(`${OUT}/list_${slug}.json`, JSON.stringify(pages, null, 2));
fs.writeFileSync(`${OUT}/detail_${slug}.json`, JSON.stringify(details, null, 2));
console.log(`\nSaved: ${OUT}/list_${slug}.json (${pages.length} pages), ${OUT}/detail_${slug}.json (${details.length} videos)`);
console.log('DONE');
