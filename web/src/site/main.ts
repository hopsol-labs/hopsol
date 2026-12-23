import { FOUND, POOLS } from "../../../sdk/pools";
import { decide } from "../../../keeper/strategy";
import { THREAD, freshYields, savedYields, type Yields } from "../yields";
import { cursor, stir } from "./cursor";
import { sound } from "./sound";
import { LITE, firstPicture } from "./lite";
import type { World } from "./world";

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const COST = 11; // what one hop costs in the backtest, in hundredths of a percent
const sections = [...document.querySelectorAll<HTMLElement>("main > section")];
const copies = sections.map((s) => s.querySelector<HTMLElement>(".copy")!);
const links = [...document.querySelectorAll<HTMLAnchorElement>("nav a")];
let yields: Yields = savedYields(), at = "", world: World | null = null;
const pct = (s: string) => { const v = yields.apy[s]; return v == null ? "No data" : `${v.toFixed(2)}%`; };
const nameOf = (s: string) => THREAD.find((p) => p.symbol === s)!.name;
const top = () => THREAD.map((p) => p.symbol).sort((a, b) => (yields.apy[b] ?? 0) - (yields.apy[a] ?? 0))[0]!;

const buttons = (LITE ? [] : THREAD).map((p, i) => {
  const b = document.createElement("button");
  b.type = "button"; b.onclick = () => { sound.leap(i); choose(p.symbol, true); }; b.onpointerenter = () => { world?.hover(i); sound.bell(i); }; b.onpointerleave = () => world?.hover(-1); $("#drops").append(b);
  return b;
});
function choose(symbol: string, byHand = false) {
  if (LITE) return world?.sit(THREAD.findIndex((p) => p.symbol === symbol), false); // phones show no list of pools
  at = symbol;
  const apys = Object.fromEntries(THREAD.map((p) => [p.symbol, yields.apy[p.symbol] ?? null]));
  const d = decide(symbol, apys, COST), best = top();
  $("#verdict").textContent = d.to === symbol && symbol === best
    ? `${nameOf(symbol)} pays the most right now, so the bot would stay.`
    : d.to === symbol ? `There is not enough data on ${nameOf(symbol)} to decide.`
    : `From ${nameOf(symbol)}, moving to ${nameOf(d.to)} would earn ${(d.gainBps / 100).toFixed(2)}% extra in 90 days and cost about ${(COST / 100).toFixed(2)}%. The bot would ${d.hop ? "hop" : "stay"}.`;
  buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(THREAD[i]!.symbol === symbol)));
  const row = $("#drops"), b = buttons[THREAD.findIndex((p) => p.symbol === symbol)]!; if (innerWidth <= 800) row.scrollTo({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: byHand ? "smooth" : "instant" });
  world?.sit(THREAD.findIndex((p) => p.symbol === symbol), byHand);
}
function show() {
  buttons.forEach((b, i) => { const s = THREAD[i]!.symbol; b.innerHTML = `<span><b>${pct(s)}</b>${s}</span>`; b.setAttribute("aria-label", `${s}, ${pct(s)}`); });
  $("#asof").textContent = new Date(yields.asOf).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  world?.sizes(THREAD.map((p) => yields.apy[p.symbol] ?? 0));
  choose(at || top());
}
$("#count").innerHTML = `<span class="wide">Solana has ${FOUND.total.toLocaleString("en-US")} staking pools. ${POOLS.length} pass our checks, and these ${THREAD.length} have enough history to judge.</span><span class="slim">${POOLS.length} of ${FOUND.total.toLocaleString("en-US")} Solana pools pass our checks.</span>`;
/** What an amount would have earned in the replay: keeper/backtest.ts, 21 March to 22 December 2026. */
const DAYS = 277, put = $<HTMLInputElement>("#put");
const earn = () => {
  put.value = put.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1"); put.style.width = `${Math.max(3, put.value.length) + 1.6}ch`;
  const sum = Number(put.value) || 0, n = sum >= 10000 ? 0 : sum >= 10 || !sum ? 2 : 4; // the same decimals on every row
  document.querySelectorAll<HTMLElement>("dd[data-apy]").forEach((d) => { const v = sum * ((1 + Number(d.dataset.apy) / 100) ** (DAYS / 365) - 1); d.textContent = `+${v.toLocaleString("en-US", { minimumFractionDigits: n, maximumFractionDigits: n })} SOL`; });
};
put.oninput = earn; put.onfocus = () => put.select(); earn();
show();
if (!LITE) freshYields(yields).then((n) => { if (n) { yields = n; show(); } });

/** Where the reader is: whole numbers are chapters at rest, fractions are the journey between them. */
const HOLD = 0.32;
let marks: { top: number; h: number }[] = [];
const measure = () => { marks = sections.map((s) => ({ top: s.offsetTop, h: s.offsetHeight })); };
function place(y: number) {
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i]!;
    if (y >= m.top || i === 0) return i === marks.length - 1 ? i : i + Math.min(1, Math.max(0, (y - m.top) / m.h - HOLD) / (1 - HOLD));
  }
  return 0;
}
const clamp = (x: number) => Math.min(1, Math.max(0, x));
function paint(p: number) {
  copies.forEach((c, i) => { // words arrive and leave as a wave of blur, see .copy in the styles
    const d = Math.abs(p - i), on = d < 0.17;
    c.classList.toggle("in", on); c.classList.toggle("past", p > i);
    sections[i]!.style.setProperty("--shade", String(1 - clamp((d - 0.1) / 0.2)));
  });
  const near = Math.round(p);
  links.forEach((l) => (l.hash === `#${sections[near]!.id}` ? l.setAttribute("aria-current", "true") : l.removeAttribute("aria-current")));
  const o = 1 - clamp((Math.abs(p - 1) - 0.1) / 0.15);
  $("#drops").style.opacity = String(o); $("#drops").style.visibility = o < 0.01 ? "hidden" : "visible";
}

/** Phones: the words of a chapter fade in place, and the scene dims a little underneath them. Styles change only when the chapter does. */
let near = -2;
function chapter(p: number, w: World) {
  const i = Math.round(p), d = Math.abs(p - i), n = d < 0.2 ? i : -1; w.shade = 1 - clamp((d - 0.1) / 0.22);
  if (n !== near) { near = n; sections.forEach((s, k) => s.classList.toggle("on", k === n)); }
}
/** Headings come in letter by letter. Screen readers still get the whole line. */
function letters() {
  copies.forEach((c) => {
    const h = c.querySelector<HTMLElement>("h1, h2")!, text = h.textContent!; let n = 0;
    h.setAttribute("aria-label", text);
    h.replaceChildren(...text.split(" ").flatMap((word, i) => { const w = document.createElement("span"); w.className = "w"; w.ariaHidden = "true"; for (const ch of word) { const l = document.createElement("span"); l.className = "l"; l.style.setProperty("--n", String(n++)); l.textContent = ch; w.append(l); } return i ? [" ", w] : [w]; }));
    [...c.children].slice(1).forEach((el, i) => (el as HTMLElement).style.setProperty("--n", String(10 + i * 7)));
  });
}
const still = () => { document.documentElement.classList.add("still"); window.hopReady(); };
/** Scrolling on past the last words opens the app. It has to be a scroll made now: coming back here never sends you off again. */
let armed = false, leaving = false;
function onward(goal: number) {
  if (goal < 0.5) armed = true;
  if (goal < 0.985 || !armed || leaving) return false;
  leaving = true; return true;
}
addEventListener("pageshow", (e) => { if (e.persisted) { leaving = armed = false; scrollTo(0, sections.at(-1)!.offsetTop); } });
async function start() {
  document.documentElement.classList.toggle("lite", LITE); sound.ready();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return still();
  const canvas = $<HTMLCanvasElement>("#scene"), root = document.documentElement;
  // Phones open on a picture of the first scene, so the words are there at once and the real scene fades in over it.
  if (LITE) { root.classList.add("live"); measure(); const at = Math.round(place(scrollY)); sections[at]!.classList.add("on"); if (firstPicture()) void firstPicture()!.then(() => window.hopReady()); }
  let w: World;
  try {
    const { World } = await import("./world");
    w = await World.open(canvas, canvas.clientWidth, canvas.clientHeight, (x) => { world = x; show(); });
  } catch (e) { console.warn("3D is not available, showing the still page.", e); world = null; root.classList.remove("live"); return still(); }
  if (!LITE) { root.classList.add("live"); letters(); } const follow = cursor(); measure(); show();
  let width = innerWidth; // the address bar of a phone changes the height all the time; only a new width counts there
  addEventListener("resize", () => { if (LITE && innerWidth === width) return; width = innerWidth; measure(); if (innerWidth <= 800) buttons.forEach((b) => (b.style.paddingTop = b.style.paddingBottom = "")); w.resize(canvas.clientWidth, canvas.clientHeight); });
  stir(w, (y) => y / innerHeight);
  let p = place(scrollY), last = performance.now(), dive = 0; const dark = $("#dark"), track = $(".track i");
  let before = p, drawn = 0; const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const goal = place(scrollY);
    p += (goal - p) * (1 - Math.exp(-dt * (LITE ? 8 : 4.2)));
    if (Math.abs(goal - p) < 0.0004) p = goal;
    const end = marks.at(-1)!, far = clamp((scrollY - end.top - 20) / (end.h - innerHeight - 24)), was = w.dive;
    dive += ((leaving ? 1 : far) - dive) * (1 - Math.exp(-dt * 6)); w.dive = p > 4.9 && !LITE ? dive : 0; if (was !== w.dive) { dark.style.opacity = String(clamp((w.dive - 0.62) / 0.33)); track.style.scale = `${clamp(w.dive)} 1`; }
    if (!LITE && onward(far)) setTimeout(() => { scrollTo(0, end.top); location.href = "/app/"; }, 520);
    if (before < 4.7 && p >= 4.7) sound.land(); before = p; sound.frame(dt, w.warp, Math.min(5, Math.round(p)));
    if (LITE) chapter(p, w); else paint(p); follow(dt); w.render(p, dt); if (++drawn === 2) { canvas.classList.add("on"); window.hopReady(); }
    if (!LITE && innerWidth > 800 && Math.abs(p - 1) < 0.2) w.spots().forEach((s, i) => { // each button covers its coin; the label hangs below
      const b = buttons[i]!.style; b.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, 0)`; b.setProperty("--coin", `${s.drop.toFixed(1)}px`); b.setProperty("--aside", `${Math.min(s.drop * 0.8 + 6, innerWidth - s.x - 54).toFixed(1)}px`);
    });
    requestAnimationFrame(frame); // browsers pause this by themselves in hidden tabs
  };
  requestAnimationFrame(frame);
}
start();
