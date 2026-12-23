/**
 * All sound is made here, live, with no audio files: a deep drone, a slow chord per chapter, wind that follows your speed,
 * a spark under the pointer, a bell for every coin. Off until someone asks for it, then remembered.
 */
const CHORDS = [[110, 164.81, 220, 261.63], [87.31, 174.61, 220, 329.63], [130.81, 196, 293.66, 329.63], [73.42, 146.83, 220, 349.23], [82.41, 164.81, 246.94, 293.66], [110, 164.81, 246.94, 329.63]];
const BELLS = [440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66], KEY = "hopsol-sound";
type Rig = { ctx: AudioContext; out: GainNode; hall: GainNode; pad: OscillatorNode[][]; tone: BiquadFilterNode; wind: GainNode; windTone: BiquadFilterNode; spark: GainNode; sparkTone: BiquadFilterNode; noise: AudioBuffer };
let rig: Rig | null = null, on = false, chord = -1, stir = 0, px = 0, py = 0;

function noiseBuffer(ctx: AudioContext, seconds: number, shape: (t: number) => number) {
  const b = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * shape(i / d.length); }
  return b;
}
function build(): Rig {
  const ctx = new AudioContext(), gain = (v: number, to: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
  const filter = (type: BiquadFilterType, f: number, q: number, to: AudioNode) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(to); return n; };
  const osc = (type: OscillatorType, f: number, detune: number, to: AudioNode) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune; o.connect(to); o.start(); return o; };
  const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -14; limit.ratio.value = 8; limit.connect(ctx.destination);
  const out = gain(0, limit), echo = ctx.createConvolver(); echo.buffer = noiseBuffer(ctx, 3.6, (t) => (1 - t) ** 3.2); echo.connect(gain(0.5, out)); const hall = gain(1, echo);
  const noise = noiseBuffer(ctx, 3, () => 1), hiss = (to: AudioNode) => { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; s.connect(to); s.start(); };
  // drone, breathing slowly
  const low = filter("lowpass", 170, 1.2, gain(0.42, out)); osc("sawtooth", 55, -5, low); osc("sawtooth", 55, 6, low); osc("sine", 27.5, 0, low); osc("sine", 0.06, 0, gain(70, low.frequency as unknown as AudioNode));
  // chord
  const padOut = gain(0.11, out); padOut.connect(hall); const tone = filter("lowpass", 700, 0.6, padOut); osc("sine", 0.045, 0, gain(240, tone.frequency as unknown as AudioNode));
  const pad = CHORDS[0]!.map((f) => [osc("sawtooth", f, -7, tone), osc("triangle", f, 7, tone)]);
  // wind and spark: silent until something moves
  const wind = gain(0, out); wind.connect(hall); const windTone = filter("bandpass", 300, 0.9, wind); hiss(windTone);
  const spark = gain(0, out); spark.connect(hall); const sparkTone = filter("bandpass", 2600, 7, spark); hiss(sparkTone);
  return { ctx, out, hall, pad, tone, wind, windTone, spark, sparkTone, noise };
}
function note(f: number, type: OscillatorType, peak: number, length: number, to = f) {
  if (!rig || !on) return; const { ctx, out, hall } = rig, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(to, t + length * 0.6); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  o.connect(g); g.connect(out); g.connect(hall); o.start(t); o.stop(t + length + 0.05);
}
const show = () => document.querySelectorAll("#sound").forEach((b) => b.setAttribute("aria-pressed", String(on)));
async function set(want: boolean) {
  on = want; try { localStorage.setItem(KEY, want ? "on" : "off"); } catch { /* private mode */ }
  show(); if (want && !rig) { rig = build(); chord = -1; } if (!rig) return;
  const { ctx, out } = rig; if (want) await ctx.resume(); out.gain.cancelScheduledValues(ctx.currentTime); out.gain.setTargetAtTime(want ? 0.52 : 0, ctx.currentTime, want ? 0.6 : 0.12);
  if (!want) setTimeout(() => { if (!on) ctx.suspend(); }, 900);
}
export const sound = {
  /** Listens for the Sound button. Browsers only allow sound after a click or key, so a remembered "on" waits for one. */
  ready() {
    let wants = false; try { wants = localStorage.getItem(KEY) === "on"; } catch { /* private mode */ }
    document.addEventListener("click", (e) => { if ((e.target as Element).closest?.("#sound")) { wants = false; void set(!on); } });
    const wake = (e: Event) => { if (wants && !(e.target as Element | null)?.closest?.("#sound")) { wants = false; void set(true); } }; addEventListener("pointerdown", wake); addEventListener("keydown", wake);
    addEventListener("pointermove", (e) => { stir = Math.min(1, stir + Math.hypot(e.clientX - px, e.clientY - py) / 900); px = e.clientX; py = e.clientY; }, { passive: true });
    document.addEventListener("visibilitychange", () => { if (rig && on) void (document.hidden ? rig.ctx.suspend() : rig.ctx.resume()); });
  },
  /** warp is travel speed from 0 to 1, chapter picks the chord. */
  frame(dt: number, warp: number, chapter: number) {
    stir *= Math.exp(-dt * 5); if (!rig || !on) return; const t = rig.ctx.currentTime;
    rig.wind.gain.setTargetAtTime(0.34 * warp ** 1.3, t, 0.08); rig.windTone.frequency.setTargetAtTime(220 + 1500 * warp, t, 0.12); rig.tone.Q.setTargetAtTime(0.6 + 3 * warp, t, 0.2);
    rig.spark.gain.setTargetAtTime(0.11 * stir * stir, t, 0.04); rig.sparkTone.frequency.setTargetAtTime(1500 + 2600 * stir, t, 0.06);
    if (chapter !== chord) { chord = chapter; rig.pad.forEach((pair, i) => pair.forEach((o) => o.frequency.setTargetAtTime(CHORDS[chapter]![i]!, t, 0.7))); }
  },
  bell(i: number) { note(BELLS[i % 8]!, "sine", 0.09, 1.5); note(BELLS[i % 8]! * 2.76, "sine", 0.018, 0.7); },
  leap(i: number) { note(140, "triangle", 0.16, 0.7, 420); note(BELLS[i % 8]!, "sine", 0.12, 2.2); },
  land() { note(120, "sine", 0.6, 2.6, 31); note(440, "sine", 0.05, 3, 435); },
};
