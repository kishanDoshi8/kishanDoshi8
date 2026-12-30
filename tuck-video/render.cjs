// Renders the video from scene.html and audio.js.
//
//   node render.cjs <path to the tuck repository>            out/tuck.mp4 and out/tuck-poster.jpg
//   node render.cjs <path to the tuck repository> 1.5 8 ...  only stills at these seconds, in out/
//   node render.cjs <path to the tuck repository> --store    out/tuck-store.mp4 and its thumbnail, for the Store listing
//
// Run capture.cjs first. Needs no ffmpeg: Edge encodes H.264 and AAC, and
// mux.js writes the MP4 file.
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const { chromium } = require(path.join(path.resolve(process.argv[2]), "app/node_modules/playwright"));
const store = process.argv.includes("--store");
const stills = process.argv.slice(3).filter((arg) => arg !== "--store").map(Number);
const name = store ? "tuck-store" : "tuck";
// The Store encodes trailers again, so that one is close to its source: half a
// second between key frames, as Microsoft asks, and the most Edge's AAC allows.
const quality = store ? { videoRate: 50_000_000, audioRate: 192_000, gop: 15 } : { videoRate: 2_500_000, audioRate: 160_000, gop: 120 };
const FPS = 30, POSTER = 2.5, WORKERS = 5;
const root = path.join(__dirname, "..");
const frames = path.join(__dirname, "frames"), out = path.join(__dirname, "out");
const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".mp4": "video/mp4" };

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split("?")[0]));
    if (!file.startsWith(root) || !fs.existsSync(file)) { response.writeHead(404).end(); return; }
    response.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" }).end(fs.readFileSync(file));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://localhost:${server.address().port}/tuck-video/`;
  const browsers = [];
  const launch = async () => {
    const browser = await chromium.launch({ channel: "msedge", args: ["--disable-lcd-text"] });
    browsers.push(browser);
    return browser;
  };
  const scene = async (browser) => {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    page.on("pageerror", (e) => { console.error(e); process.exitCode = 1; });
    await page.goto(`${url}scene.html${store ? "?store" : ""}`);
    await page.evaluate(() => window.ready);
    return page;
  };
  const shoot = async (page, t, options) => {
    await page.evaluate((time) => { window.setTime(time); return new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }); }, t);
    return page.screenshot(options);
  };
  try {
    const first = await scene(await launch());
    if (stills.length) {
      for (const t of stills) await shoot(first, t, { path: path.join(out, `still-${t.toFixed(2)}.png`) });
      return;
    }
    const T = await first.evaluate(() => window.T);
    const count = Math.round(T.len * FPS);
    await shoot(first, POSTER, store ? { path: path.join(out, "tuck-store-thumbnail.png") }
      : { path: path.join(out, "tuck-poster.jpg"), type: "jpeg", quality: 88 });
    fs.rmSync(frames, { recursive: true, force: true });
    fs.mkdirSync(frames);
    // Many frames are holds: take one screenshot per distinct picture.
    const same = await first.evaluate(({ count, fps }) => {
      const seen = new Map();
      return Array.from({ length: count }, (_, f) => {
        window.setTime(f / fps);
        const picture = document.body.innerHTML;
        if (!seen.has(picture)) seen.set(picture, f);
        return seen.get(picture);
      });
    }, { count, fps: FPS });
    const distinct = [...new Set(same)];
    let next = 0;
    await Promise.all(Array.from({ length: WORKERS }, async () => {
      const page = await scene(await launch());
      while (next < distinct.length) { const f = distinct[next]; next += 1; await shoot(page, f / FPS, { path: path.join(frames, `${f}.png`) }); }
    }));
    same.forEach((f, i) => { if (f !== i) fs.copyFileSync(path.join(frames, `${f}.png`), path.join(frames, `${i}.png`)); });
    console.log(`${distinct.length} distinct frames`);
    await first.addScriptTag({ url: "audio.js" });
    await first.addScriptTag({ url: "mux.js" });
    const mp4 = await first.evaluate(({ T, count, fps, quality }) => window.encode(T, count, fps, quality), { T, count, fps: FPS, quality });
    fs.writeFileSync(path.join(out, `${name}.mp4`), Buffer.from(mp4, "base64"));
    console.log(`${count} frames, ${T.len} s, ${(fs.statSync(path.join(out, `${name}.mp4`)).size / 1e6).toFixed(2)} MB`);
  } finally {
    await Promise.all(browsers.map((browser) => browser.close()));
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
