import { chromium } from 'playwright';
import fs from 'fs';

const OUT = 'analysis';
fs.mkdirSync(OUT, { recursive: true });

const urls = {
  home: 'https://www.pornhub.com/',
  search: 'https://www.pornhub.com/video/search?search=xxx',
};

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  viewport: { width: 1366, height: 900 },
  locale: 'en-US',
});

function classify(u) {
  try {
    const url = new URL(u);
    if (url.pathname.startsWith('/view_video.php')) return 'video-page';
    if (url.pathname.includes('/video/')) return 'thumb-video';
    if (/\.(jpg|jpeg|png|webp|gif)/.test(url.pathname)) return 'image';
    if (/\.(mp4|m3u8|ts)/.test(url.pathname)) return 'media';
    if (url.hostname.includes('pornhub')) return 'ph-other';
    return 'third-party';
  } catch { return 'unknown'; }
}

for (const [name, url] of Object.entries(urls)) {
  const page = await ctx.newPage();
  const net = [];
  page.on('response', (r) => {
    const t = classify(r.url());
    if (['video-page', 'ph-other', 'media'].includes(t) && !/\.(jpg|png|webp)/.test(r.url()))
      net.push({ type: t, status: r.status(), url: r.url().slice(0, 250) });
  });
  try {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    console.log(`[${name}] status=${resp?.status()} final=${page.url()}`);
    await page.waitForTimeout(5000);

    // Pagination analysis
    const pag = await page.evaluate(() => {
      const res = {};
      const np = document.querySelector('.paginationLarge, ul.pagination, nav.pagination, .pagination');
      if (np) {
        res.paginationHTML = np.outerHTML.slice(0, 3000);
        res.nextHref = np.querySelector('a[aria-label="Next"], a.nextButton, li.next a, a[rel="next"]')?.getAttribute('href') || null;
        res.pageLinks = [...np.querySelectorAll('a')].map(a => ({ href: a.getAttribute('href'), text: a.textContent.trim() }));
      } else res.paginationHTML = null;
      // any element mentioning "Next"
      res.nextCandidates = [...document.querySelectorAll('a')]
        .filter(a => /next|selanjutnya/i.test(a.textContent) || a.className.toLowerCase().includes('next'))
        .slice(0, 10).map(a => ({ cls: a.className, href: a.getAttribute('href'), text: a.textContent.trim().slice(0, 40) }));
      // last page number in URL patterns
      res.bodyHasNextWord = document.body.innerText.includes('Next');
      return res;
    });

    // Video card structure (list items)
    const cards = await page.evaluate(() => {
      const sel = ['li.videoBox', 'li.videoblock', 'div.videoblock', 'ul.videos div.phimage', 'li.pcVideoListItem'];
      for (const s of sel) {
        const els = document.querySelectorAll(s);
        if (els.length) {
          const el = els[0];
          const a = el.querySelector('a[href*="view_video.php"], a');
          return {
            selector: s, count: els.length,
            sampleHTML: el.outerHTML.slice(0, 4000),
            href: a?.getAttribute('href'),
            title: el.querySelector('.title, [class*="title"]')?.textContent.trim().slice(0, 100),
            img: el.querySelector('img')?.getAttribute('src') || el.querySelector('img')?.getAttribute('data-thumb_url'),
            duration: el.querySelector('.duration, [class*="duration"]')?.textContent.trim(),
          };
        }
      }
      return null;
    });

    // age-gate / captcha detection
    const gate = await page.evaluate(() => ({
      ageGate: !!document.querySelector('#ageGate, .ageGate, [id*="age-verification"]'),
      captcha: !!document.querySelector('iframe[src*="captcha"], .g-recaptcha, [id*="captcha"]'),
      title: document.title,
      bodyLen: document.body?.innerText.length || 0,
    }));

    fs.writeFileSync(`${OUT}/${name}.html`, await page.content());
    fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ url: page.url(), gate, pag, cards, net: net.slice(0, 100) }, null, 2));
    console.log(`[${name}] gate=${JSON.stringify(gate)}`);
    console.log(`[${name}] cards=${JSON.stringify(cards?.selector)} count=${cards?.count}`);
    console.log(`[${name}] nextCandidates=${JSON.stringify(pag.nextCandidates).slice(0, 500)}`);
    console.log(`[${name}] pagination next=${pag?.nextHref} | pageLinks=${JSON.stringify(pag?.pageLinks || []).slice(0, 400)}`);
    console.log(`[${name}] net sample=${JSON.stringify(net.slice(0, 15), null, 1).slice(0, 1500)}`);
  } catch (e) {
    console.error(`[${name}] ERROR: ${e.message}`);
    fs.writeFileSync(`${OUT}/${name}.error.txt`, String(e));
  }
  await page.close();
}

// detail page: take first video link from home
const homeHtml = fs.readFileSync(`${OUT}/home.json`, 'utf8');
let detailUrl = null;
try {
  const j = JSON.parse(homeHtml);
  detailUrl = j.cards?.href;
} catch {}
if (detailUrl) {
  const full = new URL(detailUrl, 'https://www.pornhub.com/').href;
  const page = await ctx.newPage();
  const net = [];
  page.on('response', (r) => { if (/\.(mp4|m3u8)|media|flashservices|api/.test(r.url())) net.push({ status: r.status(), url: r.url().slice(0, 300) }); });
  try {
    const resp = await page.goto(full, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(6000);
    const info = await page.evaluate(() => ({
      title: document.querySelector('h1.title, h1[itemprop="name"], .video-title')?.textContent.trim(),
      desc: document.querySelector('.video-description, [class*="description"]')?.textContent.trim().slice(0, 200),
      duration: document.querySelector('.duration')?.textContent.trim(),
      views: document.querySelector('[itemprop="interactionCount"], .viewCount, .views')?.textContent.trim(),
      likes: document.querySelector('.votesUp, [class*="voteUp"]')?.textContent.trim(),
      tags: [...document.querySelectorAll('a[href*="/video?"] , .video-tags a, a.tag')].slice(0, 20).map(a => a.textContent.trim()),
      relatedCards: document.querySelectorAll('li.videoBox, li.videoblock, .relatedVideos li, #relatedVideos li').length,
      relatedSel: [...document.querySelectorAll('#relatedVideos li, .relatedVideos li')].slice(0, 2).map(e => e.outerHTML.slice(0, 1500)),
      playerJson: window.flashvars ? Object.keys(window.flashvars).slice(0, 60) : null,
      videoUrlFromFlashvars: window.flashvars?.mediaDefinitions ? JSON.stringify(window.flashvars.mediaDefinitions).slice(0, 1500) : null,
    }));
    fs.writeFileSync(`${OUT}/detail.html`, await page.content());
    fs.writeFileSync(`${OUT}/detail.json`, JSON.stringify({ url: page.url(), info, net: net.slice(0, 60) }, null, 2));
    console.log(`[detail] status=${resp?.status()} ${JSON.stringify(info).slice(0, 2000)}`);
  } catch (e) { console.error(`[detail] ERROR: ${e.message}`); }
  await page.close();
} else {
  console.log('[detail] no video href found on home');
}

await browser.close();
console.log('DONE');
