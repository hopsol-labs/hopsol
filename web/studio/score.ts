/** The score, made here from oscillators and noise, one per film, with a hit on every cut. */
const ROOTS = [[55, 110, 164.81, 220, 261.63], [43.65, 87.31, 174.61, 220, 329.63], [65.41, 130.81, 196, 261.63, 329.63], [49, 98, 196, 246.94, 293.66]];
export type Score = { beats: number; cuts: number[]; drive?: [number, number]; bells?: [number, number][]; end?: number };
export async function render(s: Score, beat: number) {
  const len = s.beats * beat, c = new OfflineAudioContext(2, Math.ceil(len * 44100), 44100);
  let r = 7; const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647;
  const noise = (sec: number, f: (t: number) => number) => { const b = c.createBuffer(2, sec * 44100, 44100); for (let k = 0; k < 2; k++) { const d = b.getChannelData(k); for (let i = 0; i < d.length; i++) d[i] = (rnd() * 2 - 1) * f(i / d.length); } return b; };
  const gain = (v: number, to: AudioNode) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; }, filt = (type: BiquadFilterType, f: number, q: number, to: AudioNode) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(to); return n; };
  const limit = c.createDynamicsCompressor(); limit.threshold.value = -12; limit.ratio.value = 6; limit.connect(c.destination);
  const out = gain(0.8, limit), conv = c.createConvolver(); conv.buffer = noise(3.2, (t) => (1 - t) ** 3); conv.connect(gain(0.42, out)); const hall = gain(1, conv);
  const hiss = noise(2, () => 1), osc = (type: OscillatorType, f: number, a: number, b: number, to: AudioNode, det = 0) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; o.connect(to); o.start(Math.max(0, a)); o.stop(b); return o; };
  const at = (b: number) => b * beat, env = (g: AudioParam, a: number, peak: number, up: number, down: number) => { g.setValueAtTime(0.0001, Math.max(0, a)); g.exponentialRampToValueAtTime(peak, a + up); g.exponentialRampToValueAtTime(0.0001, a + up + down); };
  // chords change every eight beats
  for (let b = 0, k = 0; b < s.beats; b += 8, k++) { const ch = ROOTS[k % 4]!, a = at(b), z = Math.min(len, at(b + 8) + 0.9), g = gain(0, out); g.connect(hall); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(0.075, a + 0.9); g.gain.setValueAtTime(0.075, Math.max(a + 0.9, z - 0.9)); g.gain.linearRampToValueAtTime(0, z);
    const f = filt("lowpass", 520, 0.8, g); f.frequency.linearRampToValueAtTime(1500, z); ch.slice(1).forEach((x) => { osc("sawtooth", x, a, z, f, -8); osc("sawtooth", x, a, z, f, 8); }); const lo = gain(0.24, g); osc("sine", ch[0]!, a, z, gain(3, lo)); }
  const kick = (t: number, v: number, to = 38) => { const g = gain(0, out), o = osc("sine", 130, t, t + 0.9, g); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(to, t + 0.12); env(g.gain, t, v, 0.004, 0.42); };
  const swell = (t: number, d: number) => { const g = gain(0, out); g.connect(hall); const f = filt("bandpass", 300, 1.1, g), n = c.createBufferSource(); n.buffer = hiss; n.loop = true; n.connect(f); const a = Math.max(0, t - d); n.start(a); n.stop(t + 0.05); f.frequency.setValueAtTime(260, a); f.frequency.exponentialRampToValueAtTime(3800, t); g.gain.setValueAtTime(0.0001, a); g.gain.exponentialRampToValueAtTime(0.2, t - 0.02); g.gain.linearRampToValueAtTime(0, t + 0.03); };
  const boom = (t: number, v = 1) => { kick(t, 0.85 * v, 30); const g = gain(0, out); g.connect(hall); const n = c.createBufferSource(); n.buffer = hiss; n.connect(filt("lowpass", 1700, 0.5, g)); n.start(t); n.stop(t + 0.8); env(g.gain, t, 0.24 * v, 0.004, 0.5); };
  const pluck = (t: number, f: number, v: number, d = 0.5) => { const g = gain(0, out); g.connect(gain(0.9, hall)); osc("triangle", f, t, t + d + 0.1, g); osc("sine", f * 2.01, t, t + d, gain(0.3, g)); env(g.gain, t, v, 0.006, d); };
  s.cuts.forEach((b, i) => { if (b > 0) swell(at(b), beat * 1.6); boom(at(b), i ? 0.8 : 0.6); });
  if (s.drive) for (let b = s.drive[0]; b < s.drive[1]; b += 0.5) { const ch = ROOTS[Math.floor(b / 8) % 4]!; if (b % 1 === 0) kick(at(b), 0.42); pluck(at(b), ch[2 + ([0, 1, 2, 1, 2, 0, 1, 2][(b * 2) % 8]! % 3)]! * 2, 0.06, 0.28); if (b % 1 === 0.5) { const g = gain(0, out), n = c.createBufferSource(); n.buffer = hiss; n.connect(filt("highpass", 7000, 0.7, g)); n.start(at(b)); n.stop(at(b) + 0.1); env(g.gain, at(b), 0.045, 0.002, 0.06); } }
  s.bells?.forEach(([b, f]) => { pluck(at(b), f, 0.2, 1.4); pluck(at(b), f * 2.76, 0.03, 0.6); });
  if (s.end) { out.gain.setValueAtTime(0.8, at(s.end)); out.gain.linearRampToValueAtTime(0, len - 0.02); }
  const b = await c.startRendering(), n = b.length, v = new DataView(new ArrayBuffer(44 + n * 4)), w = (o: number, x: string) => [...x].forEach((q, i) => v.setUint8(o + i, q.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, 44100, true); v.setUint32(28, 176400, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 4, true);
  const L = b.getChannelData(0), R = b.getChannelData(1); for (let i = 0; i < n; i++) { v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i]!)) * 32767, true); v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i]!)) * 32767, true); }
  const u = new Uint8Array(v.buffer); let str = ""; for (let i = 0; i < u.length; i += 32768) str += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(str);
}
