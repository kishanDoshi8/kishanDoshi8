// Captures tuck's real UI, with its Tauri bridge stubbed and fake data only:
// the page's screenshots (../tuck/img/*.webp) and the popup states the video
// is built from (states/*.png).
//
//   node capture.cjs <path to the tuck repository>
//
// data.json holds tuck-core's own answers for everything typed here. Uses the
// Playwright and Vite of the tuck repository, and the installed Edge.
const fs = require("node:fs");
const path = require("node:path");

const app = path.join(path.resolve(process.argv[2]), "app");
const { chromium } = require(path.join(app, "node_modules/playwright"));
const img = path.join(__dirname, "../tuck/img");
const states = path.join(__dirname, "states");
fs.mkdirSync(states, { recursive: true });
const data = JSON.parse(fs.readFileSync(path.join(__dirname, "data.json"), "utf8"));

const NOTE = `# Deploy staging
Ship **v2.4** to staging before the demo.

- [x] ssh deploy@203.0.113.7
- [x] \`git pull && ./deploy.sh staging\`
- [ ] check https://staging.example.com/health
- [ ] new token [[acme.staging.access_token]]

`;

const stub = ({ data, label, mode, value, note }) => {
  let id = 0;
  const day = 86_400_000;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label }, currentWebview: { windowLabel: label, label } },
    transformCallback: () => { id += 1; return id; },
    unregisterCallback: () => {},
    invoke: async (cmd, args) => {
      switch (cmd) {
        case "status":
          return { state: "unlocked", vaultPath: "C:\\fake\\vault-file", hotkey: "Ctrl+Alt+K", saveHotkey: "Ctrl+Alt+J",
            notesHotkey: "Ctrl+Alt+N", hotkeyError: null, warnings: [], mode, showKeyTips: false,
            notesFormatting: true, enterPastes: false, quickUnlock: false };
        case "plugin:event|listen": return args.handler;
        case "start_value": return value;
        case "check_save": {
          const found = data.save[args.input];
          if (!found) throw new Error(`No data for "${args.input}"`);
          // The empty box is the same for every key, but not for every value.
          return args.input ? found : { ...found, kind: args.value.startsWith("kubectl") ? "cmd" : "text" };
        }
        case "search": {
          const found = data.search[args.query];
          if (!found) throw new Error(`No data for "${args.query}"`);
          return found;
        }
        case "open_notes":
          return { folder: "C:\\fake\\notes", synced: false, note: { name: "n.md", text: note,
            format: { crlf: false, bom: false }, stamp: { modifiedUs: (Date.now() - 300_000) * 1000, len: 1 }, readOnly: false, problem: null } };
        case "write_note": return { name: "n.md", stamp: { modifiedUs: Date.now() * 1000, len: 1 }, keptOther: null };
        case "check_paste": return args.text.includes("PASSWORD=") ? { value: args.text.trim(), kind: "dotenv" } : null;
        case "list_items": {
          const items = data.search[""].items.filter((item) => item.key !== "acme.staging.db_password");
          return { filters: [], items };
        }
        case "get_item":
          return { key: "acme.staging.client_id", kind: "uuid", secret: false, expiresAt: null, expired: false, deletesAt: null,
            aliases: ["sso"], comment: "OAuth client for the staging portal.", createdAt: Date.now() - 49 * day,
            updatedAt: Date.now() - 18 * day, lastUsedAt: Date.now() - day / 12, preview: "00000000-0000-4000-8000-000000000042" };
        default: return null;
      }
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
};

(async () => {
  const { createServer } = await import(`file:///${app.replaceAll("\\", "/")}/node_modules/vite/dist/node/index.js`);
  const server = await createServer({ root: app, logLevel: "error", server: { port: 0, strictPort: false, host: "127.0.0.1" } });
  await server.listen();
  const url = server.resolvedUrls.local[0];
  const browser = await chromium.launch({ channel: "msedge", args: ["--disable-lcd-text"] });

  const open = async (options, size = { width: 640, height: 440 }, query = "", scale = 2) => {
    const page = await browser.newPage({ viewport: size, deviceScaleFactor: scale, colorScheme: "dark" });
    page.on("pageerror", (e) => { if (!e.message.includes("unregisterListener")) throw e; });
    await page.addInitScript(stub, { data, label: "popup", mode: "find", value: null, note: "", ...options });
    await page.goto(url + query);
    return page;
  };
  const shoot = async (page) => {
    await page.waitForTimeout(120); // the stubbed call and one render
    return page.screenshot({ animations: "disabled" });
  };
  const webp = async (page, name) => {
    const png = (await shoot(page)).toString("base64");
    const blank = await browser.newPage();
    const encoded = await blank.evaluate(async (source) => {
      const image = new Image();
      image.src = `data:image/png;base64,${source}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext("2d").drawImage(image, 0, 0);
      return canvas.toDataURL("image/webp", 0.9).split(",")[1];
    }, png);
    fs.writeFileSync(path.join(img, `${name}.webp`), Buffer.from(encoded, "base64"));
    await blank.close();
    await page.close();
  };
  const typing = async (page, box, text, name) => {
    await box.waitFor();
    for (let n = 0; n <= text.length; n += 1) {
      if (n > 0) await box.pressSequentially(text[n - 1]);
      fs.writeFileSync(path.join(states, `${name}-${String(n).padStart(2, "0")}.png`), await shoot(page));
    }
    await page.close();
  };

  const jobs = [
    async () => {
      const page = await open({ mode: "save", value: { text: "kubectl rollout restart deployment/api -n prod", source: "clipboard" } });
      await page.locator(".palette input").first().fill("k8s.prod.restart_api @30d");
      await webp(page, "save");
    },
    async () => {
      const page = await open({});
      await page.getByLabel("Search", { exact: true }).fill("ip:");
      await webp(page, "filter");
    },
    async () => {
      const page = await open({ mode: "notes", note: NOTE });
      await page.locator(".cm-content").click();
      await page.keyboard.press("Control+End");
      // A paste event of its own, so the real clipboard is left alone.
      await page.evaluate(() => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", "DB_PASSWORD=fake-password-789");
        document.querySelector(".cm-content").dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
      });
      await page.waitForTimeout(300);
      await webp(page, "nudge");
    },
    async () => {
      const page = await open({ label: "manage" }, { width: 1000, height: 660 }, "?select=acme.staging.client_id");
      await page.getByText("Last used").waitFor();
      await webp(page, "manage");
    },
    async () => {
      const page = await open({ mode: "save", value: { text: "fake-password-789", source: "selection" } }, undefined, "", 3);
      await typing(page, page.locator(".palette input").first(), "acme.staging.db_password", "save");
    },
    async () => {
      const page = await open({}, undefined, "", 3);
      await typing(page, page.getByLabel("Search", { exact: true }), "stag db", "find");
    },
  ];
  try {
    await Promise.all(jobs.map((job) => job()));
  } finally {
    await browser.close();
    await server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
