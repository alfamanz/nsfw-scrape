import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const PORT = process.env.PORT || 3000;

const app = express();
app.use(express.json());

// auto-load every scraper module in data/
const scrapers = {};
const files = fs.readdirSync(DATA_DIR).filter(f => f.endsWith('.js') && !f.startsWith('_')); // _*.js = shared core modules, not scrapers
for (const f of files) {
  try {
    const mod = await import(pathToFileURL(path.join(DATA_DIR, f)).href);
    const api = mod.default || mod;
    const name = api.name || f.replace('.js', '');
    scrapers[name] = api;
    console.log(`[load] scraper "${name}" from ${f}`);
  } catch (e) {
    console.error(`[load] FAILED ${f}: ${e.message}`);
  }
}

// root: list scrapers & their endpoints
app.get('/', (req, res) => {
  res.json({
    scrapers: Object.fromEntries(Object.entries(scrapers).map(([name, api]) =>
      [name, Object.keys(api).filter(k => typeof api[k] === 'function')]
    )),
    usage: {
      list: 'GET /:scraper/:method',
      examples: [
        '/pornhub/home?page=1',
        '/pornhub/search?q=xxx&page=1&maxPages=2',
        '/pornhub/detail?viewkey=ph6b1d34e373746',
      ],
    },
  });
});

// generic endpoint: /:scraper/:method?params
app.get('/:scraper/:method', async (req, res) => {
  const api = scrapers[req.params.scraper];
  if (!api) return res.status(404).json({ error: `scraper "${req.params.scraper}" not found`, available: Object.keys(scrapers) });
  const fn = api[req.params.method];
  if (typeof fn !== 'function') return res.status(404).json({ error: `method "${req.params.method}" not found`, available: Object.keys(api).filter(k => typeof api[k] === 'function') });
  try {
    const result = await fn(req.query);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.listen(PORT, () => {
  console.log(`\nScraper API listening on http://localhost:${PORT}`);
  console.log(`Loaded scrapers: ${Object.keys(scrapers).join(', ')}`);
});
