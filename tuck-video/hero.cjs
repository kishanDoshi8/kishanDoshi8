// Saves hero.html as out/tuck-hero.png (1920×1080), the Store's super hero art.
//
//   node hero.cjs <path to the tuck repository>
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require(path.join(path.resolve(process.argv[2]), "app/node_modules/playwright"));

(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(pathToFileURL(path.join(__dirname, "hero.html")).href);
  await page.screenshot({ path: path.join(__dirname, "out/tuck-hero.png") });
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });
