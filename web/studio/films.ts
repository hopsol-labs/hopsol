import type { Lens, V3 } from "./stage";
import type { Score } from "./score";
/** Every film as data. Times are in beats of 0.6 seconds. */
export type Title = { a: number; b: number; html: string; css: string; plain?: boolean };
export type Shot = { at: number; seat?: number; hops?: [number, number][]; lens: (k: number) => Lens; shade?: string; labels?: boolean };
export type Film = { W: number; H: number; beats: number; shots: Shot[]; titles: Title[]; score: Omit<Score, "beats">; live?: "race" | "app" | "days" };
const mix = (a: V3, b: V3, k: number): V3 => [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * k) as V3, ease = (k: number) => k * k * (3 - 2 * k), lerp = (a: number, b: number, k: number) => a + (b - a) * k;
type Mv = { p?: number; to?: number; eye: V3; eye2?: V3; aim?: V3; aim2?: V3; fov?: number; ox?: number; oy?: number };
const move = (m: Mv) => (k: number): Lens => ({ p: lerp(m.p ?? 0, m.to ?? m.p ?? 0, k), eye: mix(m.eye, m.eye2 ?? m.eye, k), aim: mix(m.aim ?? [0, 0, 0], m.aim2 ?? m.aim ?? [0, 0, 0], k), fov: m.fov ?? 34, ox: m.ox, oy: m.oy });
export const low = "linear-gradient(transparent 45%, #050203e6 88%)", side = "linear-gradient(90deg, #050203e0, #05020300 62%)", dark = "linear-gradient(#050203d9, #050203d9)";
export const SHOTS = {
  eye: move({ eye: [1.85, 1.15, 2.7], eye2: [1.35, 0.95, 1.85], aim: [0.05, 0.62, 0.05] }),
  wings: move({ eye: [-4.9, 1.7, 4.6], eye2: [-3.2, 0.3, 5.9], aim: [-0.35, 0.05, 0] }),
  hero: move({ eye: [3.4, -1.7, 10.4], eye2: [2, -1.2, 9], aim: [0.05, -0.1, 0] }),
  low: move({ eye: [2.6, -3.3, 4.8], eye2: [0.6, -3.5, 5.4], aim: [0, 0.1, 0], fov: 42 }),
  coins: move({ p: 1, eye: [2.6, -1.6, 13.5], eye2: [1.6, -0.6, 11.5], aim: [1.9, 0.7, 0], fov: 40 }),
  air: move({ p: 1.97, to: 2.05, eye: [-5.6, 0.2, 9.6], eye2: [-3.9, 0.8, 9.2], aim: [0.1, -0.3, 0] }),
  chase: (k: number): Lens => ({ p: 2.08 + 0.88 * ease(k) }),
  sun: move({ p: 3, eye: [2.6, -0.5, 9.8], eye2: [1.9, -0.9, 8.4], aim: [0.1, 0, 0] }),
  drop: move({ p: 4, to: 4.55, eye: [-2.8, -0.6, 8.8], eye2: [-1.4, 0.6, 9.8], aim: [0.4, -0.1, 0], aim2: [0.5, -1, 0] }),
  planet: move({ p: 5, eye: [2.6, 1, 13.5], eye2: [1.8, 0.8, 11.5], aim: [0.2, -0.8, 0] }),
};
const T = (a: number, b: number, text: string, css: string): Title => ({ a, b, html: text, css }), P = (a: number, b: number, html: string, css: string): Title => ({ a, b, html, css, plain: true });
const logo = (a: number, b: number, css: string, s: number) => P(a, b, `<span class="name" style="--s:${s}">hopSOL</span>`, css);

function trailer(tall: boolean): Film {
  const shift = (f: (k: number) => Lens, ox: number, back = 1) => (k: number): Lens => { const l = f(k); return tall ? { ...l, oy: 0.07, eye: l.eye && (l.eye.map((x) => x * 1.12) as V3) } : { ...l, ox, eye: l.eye && (l.eye.map((x) => x * back) as V3) }; };
  const box = tall ? "left:8%;right:8%;bottom:17%;text-align:center;--s:10.5" : "left:6.5%;width:46%;top:50%;translate:0 -50%;--s:10", sh = tall ? low : side;
  return { W: tall ? 1080 : 1920, H: tall ? 1920 : 1080, beats: 46, score: { cuts: [0, 4, 10, 14, 18, 23, 27, 31, 36], drive: [10, 36], bells: [[5.5, 659], [7, 784], [8.5, 880], [37, 440]], end: 43 },
    shots: [{ at: 0, seat: 0, lens: shift(SHOTS.eye, -0.16), shade: sh }, { at: 4, seat: 2, hops: [[5, 5], [6.5, 9], [8, 13]], lens: (k) => ({ ...SHOTS.coins(k), ...(tall ? { eye: mix([1.8, -1.6, 17], [0.8, -0.8, 15], k), aim: [0.6, 0.4, 0] as V3, oy: -0.03 } : { ox: -0.1 }) }), shade: tall ? "linear-gradient(#050203d0, transparent 38%)" : sh, labels: true },
      { at: 10, seat: 0, lens: shift(SHOTS.wings, -0.18, 1.25), shade: sh }, { at: 14, lens: shift(SHOTS.low, -0.2, 1.25), shade: sh }, { at: 18, seat: 12, lens: shift(SHOTS.air, -0.18), shade: sh }, { at: 23, lens: SHOTS.chase }, { at: 27, lens: shift(SHOTS.sun, -0.19), shade: sh }, { at: 31, lens: shift(SHOTS.drop, -0.18), shade: sh }, { at: 36, lens: (k) => ({ ...SHOTS.planet(k), oy: -0.06 }), shade: "radial-gradient(#050203b8, #05020300 70%)" }],
    titles: [T(0.4, 3.8, "Solana has 1,864 staking pools.", box), T(4.4, 9.8, "They don't all pay the same.", tall ? "left:8%;right:8%;top:13%;text-align:center;--s:10.5" : box), P(4.6, 9.8, "Average yearly yield over 30 days. DefiLlama, 22 December 2026.", tall ? "left:12%;right:12%;bottom:11.5%;text-align:center;--s:2.8" : "left:6.5%;bottom:7%;--s:2.4"), T(10.4, 13.8, "Meet hopSOL.", box), T(14.4, 17.8, "It rests your SOL in a strong pool.", box), T(18.4, 22.8, "It leaps only when the landing pays.", box), T(27.4, 30.8, "Most days, it stays put.", box), T(31.4, 35.8, "Leave whenever you like.", box),
      logo(36.6, 47, "left:0;right:0;top:38%;text-align:center", tall ? 19 : 20)] };
}
const mid = "left:8%;right:8%;top:9%;text-align:center;--s:9.4";
export const FILMS: Record<string, Film> = {
  "trailer-wide": trailer(false), "trailer-tall": trailer(true),
  leap: { W: 1080, H: 1350, beats: 16, score: { cuts: [0, 11], bells: [[1.7, 440], [3.7, 523.25], [5.7, 659.25], [7.7, 784], [9.7, 880]], drive: [0, 11], end: 14 },
    shots: [{ at: 0, seat: 0, hops: [[1, 3], [3, 6], [5, 9], [7, 12], [9, 14]], lens: (k) => ({ p: 1, eye: [2.4, -0.8, 13], aim: [1, 0.2, 0], fov: 36, oy: 0.02 }), labels: true, shade: "linear-gradient(#050203cc, transparent 32%)" }, { at: 11, lens: (k) => ({ ...SHOTS.eye(k * 0.6), oy: 0.15 }), shade: low }],
    titles: [T(0.2, 10.8, "Every pool pays differently.", mid), P(0.6, 10.8, "Average yearly yield over 30 days. DefiLlama, 22 December 2026.", "left:8%;right:8%;bottom:5%;text-align:center;--s:2.6"), T(11.3, 17, "hopSOL leaps only when it pays.", "left:8%;right:8%;bottom:14%;text-align:center;--s:10")] },
  "one-hop": { W: 1080, H: 1350, beats: 22, live: "days", score: { cuts: [0, 12, 17], drive: [1, 12], bells: [[12, 659.25], [12.5, 880]], end: 19 },
    shots: [{ at: 0, lens: (k) => ({ ...SHOTS.sun(k * 0.6), oy: -0.1 }), shade: "linear-gradient(#050203d0, transparent 45%, transparent 60%, #050203d0)" }, { at: 12, seat: 12, lens: (k) => ({ ...SHOTS.air(k), oy: 0.02 }), shade: low }, { at: 17, lens: SHOTS.hero, shade: low }],
    titles: [T(0.3, 11.8, "We replayed nine months of real yields.", mid), T(12.3, 16.8, "It hopped once.", "left:8%;right:8%;bottom:14%;text-align:center;--s:13"), T(17.3, 23, "Patience is the strategy.", "left:8%;right:8%;bottom:15%;text-align:center;--s:10"), P(18, 23, "Simulation, 21 March to 22 December 2026, on pools we picked knowing how they did. Not a promise.", "left:10%;right:10%;bottom:6%;text-align:center;--s:2.6")] },
  "rootbit-race": { W: 1080, H: 1350, beats: 38, live: "race", score: { cuts: [0, 5, 14, 19, 25, 31], drive: [5, 14], bells: [[7.1, 880], [12.6, 440]], end: 35 },
    shots: [{ at: 0, lens: (k) => ({ ...SHOTS.eye(k * 0.6), oy: 0.15 }), shade: low }, { at: 5, lens: (k) => ({ ...SHOTS.hero(k), oy: 0 }), shade: dark }, { at: 14, lens: SHOTS.low, shade: low }, { at: 19, seat: 12, lens: SHOTS.air, shade: low }, { at: 25, lens: SHOTS.sun, shade: dark }, { at: 31, lens: SHOTS.hero, shade: low }],
    titles: [T(0.4, 4.8, "We wrote hopSOL's deposit maths in Rootbit.", "left:8%;right:8%;bottom:9%;text-align:center;--s:9"), T(5.3, 13.8, "Same maths, same answers. Less is better.", mid), T(14.4, 18.8, "Rootbit did it with 4x less work.", "left:8%;right:8%;bottom:10%;text-align:center;--s:10"), T(19.4, 24.8, "But after every swap, hopSOL checks what arrived.", "left:8%;right:8%;bottom:9%;text-align:center;--s:9"),
      T(25.4, 30.8, "Rootbit 3.5 won't compile that yet.", mid), P(25.9, 30.8, "<pre>invoke(jupiter, [...], [...])\n<i>let got = target.lamports - before</i>\n<i>require got * 1000 >= amount * 997</i>\n\n<u>error: line 12: invoke must be the\nfinal operation on a path</u></pre>", "left:9%;right:6%;top:41%"), T(31.4, 39, "That check guards your SOL. So we stay on Pinocchio.", "left:8%;right:8%;bottom:14%;text-align:center;--s:9"), P(32.6, 39, "Tested on 5,003 inputs. One small piece of maths, no token transfers.", "left:8%;right:8%;bottom:8%;text-align:center;--s:2.7")] },
  app: { W: 1080, H: 1920, beats: 30, live: "app", score: { cuts: [0, 25], drive: [3, 25], bells: [[21, 659.25], [21.5, 880]], end: 27 },
    shots: [{ at: 0, lens: (k) => ({ ...SHOTS.hero(k), oy: 0 }), shade: dark }, { at: 25, lens: (k) => ({ ...SHOTS.planet(k), oy: -0.06 }), shade: "radial-gradient(#050203b8, #05020300 70%)" }],
    titles: [T(0.3, 5.8, "Connect a wallet.", "left:6%;right:6%;top:8%;text-align:center;--s:9.5"), T(6.2, 12.8, "Type how much SOL.", "left:6%;right:6%;top:8%;text-align:center;--s:9.5"), T(13.2, 20.6, "Tap Deposit.", "left:6%;right:6%;top:8%;text-align:center;--s:9.5"), T(21, 24.8, "That's it.", "left:6%;right:6%;top:8%;text-align:center;--s:9.5"), logo(25.6, 31, "left:0;right:0;top:38%;text-align:center", 19)] },
  sting: { W: 1080, H: 1080, beats: 9, score: { cuts: [0, 3], bells: [[3, 440], [3.5, 659.25], [4, 880]], end: 6 },
    shots: [{ at: 0, lens: SHOTS.chase }, { at: 3, lens: (k) => ({ ...SHOTS.sun(k), oy: 0.02 }), shade: low }],
    titles: [logo(3.5, 10, "left:0;right:0;bottom:9%;text-align:center", 16)] },
};
