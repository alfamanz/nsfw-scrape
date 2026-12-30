# nsfw-scrape

Express API server yang auto-load semua scraper di `data/*.js`. Tiap file = satu situs, tiap method = satu endpoint.

## Jalankan

```bash
npm install
node server.mjs          # http://localhost:3000
```

Endpoints: `GET /:scraper/:method?params` — lihat daftar lengkap di `GET /`.

```bash
curl 'http://localhost:3000/ehentai/home?page=1'
curl 'http://localhost:3000/ehentai/search?q=cosplay&page=2'
curl 'http://localhost:3000/ehentai/detail?url=https://e-hentai.org/g/4442226/09ec774d3e/'
curl 'http://localhost:3000/ehentai/download?url=...&all=1&max=20'
```

## Scrapers

| site | methods | catatan |
|------|---------|---------|
| `hanime` | home, search, detail, download | WASM signature (`hanime-sig.mjs`), AES-256-GCM handshake, HLS AES-128 → ffmpeg MP4 |
| `cosplaytele` | home, search, category, detail, download | WordPress REST + `cossora.stream` embed, AES-256-CBC decrypt → HLS → ffmpeg |
| `dlsite` | home, search, detail, download | 同人ゲーム/ボイス/ASMR (L2D・eroge・ASMR). JSON-LD Product + sample CG gratis |
| `ehentai` | home, search, tag, detail, download | Gallery doujinshi/manga. Pagination = cursor `?next=<gid>` (bukan `?page=N`) |
| `zonearchive` | home, search, detail, download | ZONE Flash-era archive. Hanya halaman TOUR publik; thumbnail = aset publik, full-size members-only |
| `nekopoi` | home, search, category, detail, resolve, download | + solver ouo.io 3 langkah (impit + cheerio) |
| `pornhub` | home, search, detail | stream HLS |
| `xnxx` | home, search, detail | |
| `javbus` | home, search, genre, actresses, actress, detail, magnets, download | JAV 有碼/無碼. Magnet via AJAX `uncledatoolsbyajax.php` (gid/uc dari halaman detail). Age-gate sesekali (`/doc/driver-verify`) di-retry otomatis |

Detail selalu `?url=<url kartu>` (kecuali `hanime` juga terima `?slug=`, `dlsite` juga `?id=RJxxx`).

## Verifikasi repo

```bash
npm run verify     # cek ci: import lintas-repo, file hilang, scraper gagal load
```

Pre-commit hook di `.githooks/` menjalankan cek yang sama dan menolak commit bila repo
tidak self-contained (import keluar repo, target import hilang, modul gagal import).

## Struktur

```
server.mjs            Express, auto-load data/*.js → /:scraper/:method
data/<site>.js        profile scraper: { name, home, search, detail, download, ... }
data/_nekopoi.core.js  modul inti nekopoi (home/search/category/detail/ouo resolver/pixeldrain)
downloads/            output download pixeldrain (gitignored)
hanime-sig.mjs        signature WASM hanime.tv (dijalankan di Node vm)
vendor.hanime.js      bundle WASM hanime (cache, 200KB)
```

## Catatan teknis

- Semua fetch pakai `impit` (`browser: 'chrome'`) — spoof TLS/JA3, tanpa Chromium/browser.
- `this` tidak di-bind oleh server → tiap modul memanggil method lewat objek `api` eksplisit.
- Download video: HLS → `ffmpeg -c copy` → MP4 (butuh `ffmpeg` di PATH).
- `impit` `cookieJar: true` per client; beberapa situs (cosplaytele embed) punya rate-limit agresif.
- `ehentai`: `?page=N` menelusuri rantai cursor `?next=`, hasil di-cache per `base|page`.
- `zonearchive`: tidak ada situs pencarian; `search` mem-filter indeks tour yang di-scrape.
