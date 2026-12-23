// bunx vite --port 5179, then: node studio/frames.mjs   Writes public/f/00.webp ... Needs Chrome, and PUPPETEER_FROM like shoot.mjs.
import { mkdirSync, readdirSync, writeFileSync } from "node:fs"; import { createRequire } from "node:module";
const puppeteer = createRequire(process.env.PUPPETEER_FROM ?? import.meta.url)("puppeteer-core");
const PER = 16, LAST = 5 * PER, out = "public/f", b = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--use-angle=metal"] });
const g = await b.newPage(); g.on("pageerror", (e) => console.log("ERR", e.message)); await g.setViewport({ width: 480, height: 960, deviceScaleFactor: 1.5 }); await g.goto("http://localhost:5179/studio/frames.html", { waitUntil: "load" }); await g.evaluate(() => window.ready);
await g.evaluate(() => window.shot(0, 90, 1).length); mkdirSync(out, { recursive: true }); let sum = 0;
for (let i = 0; i <= LAST; i++) {
  const url = await g.evaluate((p, n, q, w) => window.shot(p, n, q, w), i / PER, i % PER ? 11 : 30, i % PER ? 0.32 : 0.62, i % PER ? 540 : 720), data = Buffer.from(url.split(",")[1], "base64");
  writeFileSync(`${out}/${String(i).padStart(2, "0")}.webp`, data); sum += data.length;
}
// the app's list shows the logos at 40 points
for (const f of readdirSync("public/pools").filter((f) => f.endsWith(".png"))) {
  const url = await g.evaluate(async (src) => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement("canvas"); c.width = c.height = 120; const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(i, 0, 0, 120, 120); return c.toDataURL("image/webp", 0.8); }, `/pools/${f}`);
  writeFileSync(`public/pools/${f.replace(".png", ".webp")}`, Buffer.from(url.split(",")[1], "base64"));
}
console.log(`${LAST + 1} frames, ${Math.round(sum / 1024)} KB`); await Promise.race([b.close(), new Promise((r) => setTimeout(r, 1500))]); b.process()?.kill(); process.exit(0);
