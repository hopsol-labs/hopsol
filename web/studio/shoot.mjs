// Makes the posts. Needs the dev server on :5199.  node studio/shoot.mjs <out folder> cards|<film>... [--peek]
import { spawn, execFileSync } from "node:child_process"; import { mkdirSync, writeFileSync, rmSync, statfsSync } from "node:fs"; import { createRequire } from "node:module";
const p = createRequire(process.env.PUPPETEER_FROM ?? import.meta.url)("puppeteer-core"), [out, ...want] = process.argv.slice(2).filter((x) => x !== "--peek"), peek = process.argv.includes("--peek"), U = "http://localhost:5199/studio/index.html"; mkdirSync(out, { recursive: true });
const b = await (p.default ?? p).launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--use-angle=metal", "--hide-scrollbars"] }), g = await b.newPage(); g.on("pageerror", (e) => console.log("PAGE ERROR", e.message));
const free = () => { const f = statfsSync(out); return (f.bavail * f.bsize) / 1e6; };
const open = async (q, [w, h]) => { await g.setViewport({ width: w, height: h }); await g.goto(`${U}?${q}`, { waitUntil: "load" }); await g.waitForFunction(() => window.ready, { timeout: 45000 }); };
await open("", [400, 500]); const list = await g.evaluate(() => window.list), t0 = Date.now();
for (const x of want.flatMap((x) => (x === "cards" ? Object.keys(list.cards) : [x]))) {
  if (list.cards[x]) { await open(`card=${x}`, list.cards[x]); await g.evaluate(() => window.shoot()); await g.screenshot({ path: `${out}/${x}.png` }); continue; }
  await open(`film=${x}`, list.films[x]); const n = await g.evaluate(() => window.frames);
  if (peek) { for (let i = 0, k = 0; i < n; i++) { await g.evaluate((i) => window.frame(i), i); if (i % Math.ceil(n / 16) === Math.ceil(n / 32)) await g.screenshot({ path: `${out}/${x}-${String(k++).padStart(2, "0")}.jpg`, type: "jpeg", quality: 80 }); } continue; }
  const wav = `${out}/${x}.wav`, mp4 = `${out}/${x}.mp4`; writeFileSync(wav, Buffer.from(await g.evaluate(() => window.score()), "base64"));
  const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", "30", "-c:v", "mjpeg", "-i", "-", "-i", wav, "-c:v", "libx264", "-preset", "medium", "-threads", "4", "-rc-lookahead", "20", "-crf", "19", "-maxrate", "9M", "-bufsize", "18M", "-pix_fmt", "yuv420p", "-af", "loudnorm=I=-15:TP=-1.5", "-ar", "44100", "-c:a", "aac", "-b:a", "192k", "-shortest", "-map_metadata", "-1", "-movflags", "+faststart", mp4], { stdio: ["pipe", "inherit", "inherit"] });
  for (let i = 0; i < n; i++) { if (i % 60 === 0 && free() < 350) { ff.kill(); b.process()?.kill(); console.log("STOPPED", x, "disk is nearly full"); process.exit(1); } await g.evaluate((i) => window.frame(i), i); if (!ff.stdin.write(await g.screenshot({ type: "jpeg", quality: 93 }))) await new Promise((r) => ff.stdin.once("drain", r)); }
  ff.stdin.end(); await new Promise((r) => ff.on("close", r)); rmSync(wav); console.log(x, n, "frames,", Math.round((Date.now() - t0) / 1000), "s so far");
}
await Promise.race([b.close(), new Promise((r) => setTimeout(r, 1500))]); b.process()?.kill(); process.exit(0);
