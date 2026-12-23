import { THREAD, savedYields } from "../src/yields";
import { CARDS } from "./cards";
import { FILMS, type Title } from "./films";
import { render } from "./score";
import { Stage } from "./stage";
const $ = (s: string) => document.querySelector<HTMLElement>(s)!, ui = $("#ui"), q = new URLSearchParams(location.search), film = FILMS[q.get("film") ?? ""], card = CARDS[q.get("card") ?? ""];
const W = innerWidth, H = innerHeight, BEAT = 0.6, FPS = 30, clamp = (x: number) => Math.min(1, Math.max(0, x)), out = (x: number) => 1 - (1 - clamp(x)) ** 3, w = window as any;
document.documentElement.style.setProperty("--short", String(Math.min(W, H))); const stage = new Stage(document.querySelector("#scene")!, W, H);
const add = (cls: string, css: string, html: string) => { const d = document.createElement("div"); d.className = cls; d.style.cssText = css; d.innerHTML = html; ui.append(d); return d; };

const tags = THREAD.map((x) => { const d = add("coin", "left:0;top:0;opacity:0", `<b>${(savedYields().apy[x.symbol] ?? 0).toFixed(2)}%</b>${x.symbol}`); return d; });
function labels(on: number, near: boolean) { stage.spots().forEach((s, i) => { const d = tags[i]!, show = on && s.x > W * 0.05 && s.x < W * 0.95 && s.y > 0 && s.y + s.drop < H * 0.84; d.style.opacity = show ? String(on) : "0"; d.style.transform = `translate(${s.x}px, ${s.y + (near && i % 2 && i !== stage.w.seat ? -H * 0.012 : s.drop + H * 0.012)}px) translateY(${near && i % 2 && i !== stage.w.seat ? "-100%" : "0"})`; }); }

if (card) {
  if (card.seat !== undefined) stage.hop(card.seat, false); $("#shade").style.background = card.shade ?? ""; ui.insertAdjacentHTML("beforeend", card.html);
  stage.cut(card.lens); for (let i = 0; i < 30; i++) stage.draw(card.lens, 1 / 30);
  w.shoot = () => stage.draw(card.lens, 1 / 60);
  Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode().catch(() => {}))]).then(() => { w.ready = true; });
}
if (film) {
  const titles = film.titles.map((t) => { // letters arrive one by one; plain blocks fade
    const d = add(t.plain ? (t.html.startsWith("<") ? "" : "p") : "t", t.css, t.plain ? t.html : t.html.split(" ").map((x) => `<span class="w">${[...x].map((c) => `<span class="l">${c}</span>`).join("")}</span>`).join(" ")); return { ...t, d, l: [...d.querySelectorAll<HTMLElement>(".l")] };
  });
  const type = (t: Title & { d: HTMLElement; l: HTMLElement[] }, b: number) => {
    const s = (b - t.a) * BEAT, gone = clamp((b - t.b + 0.45) / 0.45), on = s > 0 && b < t.b; t.d.style.visibility = on ? "visible" : "hidden"; if (!on) return; t.d.style.opacity = String((1 - gone) * (t.plain ? out(s / 0.6) : 1));
    t.l.forEach((l, i) => { const k = out((s - i * 0.016) / 0.55); l.style.opacity = String(k); l.style.transform = `translateY(${(1 - k) * 0.35}em)`; l.style.filter = k < 1 ? `blur(${(1 - k) * 0.16}em)` : ""; });
  };
  let live: (b: number) => void = () => {}, wait: Promise<unknown> = Promise.resolve();
  if (film.live === "race") {
    const rows = [["Rootbit", 380, 40], ["Pinocchio", 1529, 57]].map(([n, v, y]) => ({ v: v as number, a: add("p", `left:8%;top:${y}%;--s:4.8;color:#fbf3f0`, n as string), n: add("big", `right:8%;top:${(y as number) - 1.4}%;--s:10`, ""), w: add("wire", `left:8%;width:84%;top:${(y as number) + 7}%`, "") })), cap = add("p", "left:8%;right:8%;top:78%;text-align:center;--s:3.3", "Compute units per run, on average");
    live = (b) => { const on = b >= 5 && b < 14, u = clamp((b - 5.8) / 6.8) * 1529; for (const r of rows) { const x = Math.min(r.v, u); for (const e of [r.a, r.n, r.w, cap]) e.style.visibility = on ? "visible" : "hidden"; r.n.textContent = Math.round(x).toLocaleString("en"); r.w.style.width = `${84 * x / 1529}%`; } };
  }
  if (film.live === "days") {
    const n = add("big", "left:0;right:0;bottom:12.5%;text-align:center;--s:13", ""), c = add("p", "left:0;right:0;bottom:7.5%;text-align:center;--s:3.6", "days checked, no hop"), from = Date.UTC(2026, 2, 21);
    live = (b) => { const on = b < 12; n.style.visibility = c.style.visibility = on ? "visible" : "hidden"; const d = Math.floor(clamp((b - 1) / 10.4) ** 1.4 * 276); n.textContent = new Date(from + d * 864e5).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }); };
    c.textContent = "2026";
  }
  if (film.live === "app") {
    const box = add("phone", "left:9%;width:82%;top:20%", "<canvas></canvas>"), cv = box.firstChild as HTMLCanvasElement, g = cv.getContext("2d")!; const pics: ImageBitmap[] = []; let rec: any;
    wait = fetch("./.app/times.json").then((r) => r.json()).then(async (r) => { rec = r; for (let i = 0; i < r.times.length; i += 12) pics.push(...await Promise.all(r.times.slice(i, i + 12).map((_: number, k: number) => fetch(`./.app/${String(i + k).padStart(4, "0")}.jpg`).then((x) => x.blob()).then((x) => createImageBitmap(x, { resizeWidth: 780, resizeQuality: "high" }))))); cv.width = pics[0]!.width; cv.height = Math.round(cv.width * 595 / 390); });
    live = (b) => { box.style.visibility = b < 25 ? "visible" : "hidden"; const m = rec.mark, map = [[0, m.connect - 700], [3, m.connect], [4.4, m.pick], [6, m.type - 150], [12.4, m.deposit - 300], [13.6, m.deposit], [20.8, m.done], [25, m.done + 1500]]; let j = 0; while (j < map.length - 2 && b > map[j + 1]![0]!) j++; const [a, x] = map[j]!, [z, y] = map[j + 1]!, ms = x! + (y! - x!) * clamp((b - a!) / (z! - a!)); let i = 0; while (i < rec.times.length - 1 && rec.times[i + 1] <= ms) i++; g.drawImage(pics[i]!, 0, -Math.round(cv.width * 192 / 390)); const r = 1 - out(b / 1.6); box.style.transform = `translateY(${r * 9}%) scale(${1 - 0.06 * r})`; box.style.opacity = String(1 - r); };
  }
  let now = -1;
  w.frames = Math.round(film.beats * BEAT * FPS);
  w.frame = (i: number) => {
    const b = i / FPS / BEAT; let j = 0; while (j < film.shots.length - 1 && b >= film.shots[j + 1]!.at - 1e-6) j++; const s = film.shots[j]!, end = film.shots[j + 1]?.at ?? film.beats, l = s.lens(clamp((b - s.at) / (end - s.at)));
    if (j !== now) { now = j; if (s.seat !== undefined) stage.hop(s.seat, false); $("#shade").style.background = s.shade ?? ""; stage.cut(l); } else stage.draw(l, 1 / FPS);
    s.hops?.forEach(([at, seat]) => { if (b >= at && b - 1 / FPS / BEAT < at) stage.hop(seat); });
    labels(s.labels ? clamp((b - s.at) / 0.8) : 0, true); titles.forEach((t) => type(t, b)); live(b);
    $("#black").style.opacity = String(Math.max(1 - clamp(b / 0.5), film.beats - b < 1.2 ? 1 - clamp((film.beats - b - 0.2) / 1) : 0));
  };
  w.score = () => render({ ...film.score, beats: film.beats }, BEAT);
  Promise.all([document.fonts.load("300 40px 'Figtree Variable'"), document.fonts.load("40px Marcellus"), document.fonts.ready, wait]).then(() => { w.ready = true; });
}
if (!film && !card) w.ready = true, w.stage = stage;
w.list = { films: Object.fromEntries(Object.entries(FILMS).map(([k, f]) => [k, [f.W, f.H]])), cards: Object.fromEntries(Object.entries(CARDS).map(([k, f]) => [k, [f.W, f.H]])) };
