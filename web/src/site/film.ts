/**
 * Phones: the same journey as pictures taken from the 3D scene (studio/frames.mjs). One small shader shows them and bends
 * them like glass under a finger. No 3D engine, and nothing is drawn while nothing moves.
 */
export const PER = 16, COUNT = 5 * PER + 1, WIDE = 720, HIGH = 1440;
/** Decided once per visit: touch screens and narrow windows get the light version. */
export const LITE = matchMedia("(pointer: coarse)").matches || innerWidth <= 800;
const DROPS = 6, LIFE = 1.5, KEEP = 5;
const VS = `attribute vec2 a; varying vec2 q; void main(){ q = a*.5+.5; gl_Position = vec4(a,0.,1.); }`;
const FS = `precision highp float; varying vec2 q; uniform sampler2D A, B; uniform float mixed, aspect, wideScreen; uniform vec4 drops[${DROPS}]; uniform vec2 scale;
vec3 look(vec2 p){ vec2 u = vec2(.5 + (p.x-.5)*scale.x, (1.-p.y)*scale.y + (1.-scale.y)*.22); float edge = 1.; if (wideScreen > .5) { u.x = (p.x - (1.-scale.x))/scale.x; edge = smoothstep(0.,.35,u.x); }
  u = clamp(u, .002, .998); return mix(texture2D(A,u).rgb, texture2D(B,u).rgb, mixed)*edge; }
void main(){ vec2 s = vec2(aspect,1.), push = vec2(0.);
  for (int i=0;i<${DROPS};i++){ vec4 d = drops[i]; if (d.z >= ${LIFE.toFixed(1)}) continue; vec2 v = (q-d.xy)*s; float r = length(v), x = r - d.z*.34; push -= v/max(r,.001)*exp(-x*x*260.)*exp(-d.z*2.6)*d.w; }
  push *= .05; vec2 o = push/s; gl_FragColor = vec4(look(q+o*.7).r, look(q+o).g, look(q+o*1.35).b, 1.); }`;

export class Film {
  private gl!: WebGLRenderingContext; private at: Record<string, WebGLUniformLocation | null> = {}; private tex: WebGLTexture[] = []; private held = [-1, -1];
  private files: (Blob | undefined)[] = []; private pics = new Map<number, ImageBitmap>(); private busy = new Set<number>(); private want = 0;
  private drops = new Float32Array(DROPS * 4).fill(9); private next = 0; private w = 0; private h = 0; private lost = false;
  /** Called when a sharper or missing picture has arrived and the page should draw again. */
  onpicture = () => {};
  constructor(private canvas: HTMLCanvasElement) {
    this.setup();
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.lost = true; }); // phones do this to pages in the background
    canvas.addEventListener("webglcontextrestored", () => { this.lost = false; this.setup(); this.w = 0; this.resize(); this.onpicture(); });
  }
  private setup() {
    const gl = this.canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" }); if (!gl) throw new Error("no WebGL"); this.gl = gl;
    const prog = gl.createProgram()!; for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }
    gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("shader did not build"); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, "a"); gl.vertexAttribPointer(gl.getAttribLocation(prog, "a"), 2, gl.FLOAT, false, 0, 0);
    for (const n of ["A", "B", "mixed", "aspect", "wideScreen", "drops", "scale"]) this.at[n] = gl.getUniformLocation(prog, n);
    this.held = [-1, -1]; this.tex = [0, 1].map((i) => { const t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR); return t; });
  }
  /** Only a new width counts. The address bar of a phone changes the height all the time. */
  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (w === this.w) return false; this.w = w; this.h = h; const gl = this.gl, k = Math.min(devicePixelRatio, 2, 1100 / Math.max(w, 1));
    this.canvas.width = Math.round(w * k); this.canvas.height = Math.round(h * k); gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const a = w / h, pic = WIDE / HIGH, wide = a > 0.9; gl.uniform1f(this.at.aspect!, a); gl.uniform1f(this.at.wideScreen!, wide ? 1 : 0);
    if (wide) gl.uniform2f(this.at.scale!, 0.56, Math.min(1, pic / (a * 0.56))); else gl.uniform2f(this.at.scale!, Math.min(1, a / pic), Math.min(1, pic / a)); return true;
  }
  private async file(i: number) { if (!this.files[i]) { const r = await fetch(`/f/${String(i).padStart(2, "0")}.webp`); if (!r.ok) throw new Error(`picture ${i}: ${r.status}`); this.files[i] = await r.blob(); } return this.files[i]!; }
  private async open(i: number) {
    if (i < 0 || i >= COUNT || this.pics.has(i) || this.busy.has(i)) return; this.busy.add(i);
    try { const pic = await createImageBitmap(await this.file(i)); if (Math.abs(i - this.want) > KEEP + 1 && i) pic.close(); else { this.pics.set(i, pic); if (Math.abs(i - this.want) <= 1) this.onpicture(); } } catch { /* the nearest picture we have stays up */ } finally { this.busy.delete(i); }
  }
  first() { return this.open(0).then(() => { if (!this.pics.has(0)) throw new Error("the first picture did not load"); }); }
  /** The rest, a few at a time: first where each chapter rests, then ever finer steps between. */
  async rest() {
    const order = [PER, 4, 2, 1].flatMap((n) => Array.from({ length: COUNT }, (_, i) => i).filter((i) => i % n === 0)), line = [...new Set(order)];
    await Promise.all([0, 1, 2].map(async () => { while (line.length) { const i = line.shift()!; await this.file(i).then(() => { if (Math.abs(i - this.want) <= KEEP) void this.open(i); }).catch(() => {}); } }));
  }
  private near(i: number) { let best = -1; for (const k of this.pics.keys()) if (best < 0 || Math.abs(k - i) < Math.abs(best - i)) best = k; return best; }
  drop(x: number, y: number, force: number) { this.drops.set([x, y, 0, force], this.next * 4); this.next = (this.next + 1) % DROPS; }
  /** Draws place `p` in the story. True while the glass still moves. */
  draw(p: number, dt: number) {
    if (this.lost) return false; const gl = this.gl, f = Math.min(COUNT - 1, Math.max(0, p * PER)), lo = Math.floor(f); this.want = Math.round(f); let moving = false;
    for (let i = 2; i < DROPS * 4; i += 4) { if (this.drops[i]! < LIFE) moving = true; this.drops[i]! += dt; }
    for (let k = 0; k <= KEEP; k++) for (const i of k ? [this.want + k, this.want - k] : [this.want]) if (this.files[i] || k < 2) void this.open(i);
    for (const [k, pic] of this.pics) if (k && Math.abs(k - this.want) > KEEP) { pic.close(); this.pics.delete(k); }
    const a = this.near(lo), b = this.pics.has(lo + 1) && a === lo ? lo + 1 : a; if (a < 0) return moving;
    let sa = this.held.indexOf(a), sb = this.held.indexOf(b); if (sa < 0) sa = sb >= 0 && b !== a ? 1 - sb : 0; if (sb < 0) sb = 1 - sa; if (a === b) sb = sa;
    for (const [slot, i] of [[sa, a], [sb, b]] as const) if (this.held[slot] !== i) { gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, this.tex[slot]!); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, this.pics.get(i)!); this.held[slot] = i; }
    gl.uniform1i(this.at.A!, sa); gl.uniform1i(this.at.B!, sb); gl.uniform1f(this.at.mixed!, a === b ? 0 : Math.min(1, Math.max(0, (f - lo - 0.3) / 0.4))); gl.uniform4fv(this.at.drops!, this.drops); gl.drawArrays(gl.TRIANGLES, 0, 3); return moving;
  }
}
/** Two pictures laid over each other look like a double image, so it always comes to rest on a single one. Shows the film on `canvas`, at the place `where()` says. Sleeps whenever nothing moves. */
export async function play(canvas: HTMLCanvasElement, where: () => number, each: (p: number, dt: number, speed: number) => void = () => {}) {
  const film = new Film(canvas); film.resize(); let p = Math.round(where() * PER) / PER, last = 0, awake = false;
  const frame = (now: number) => {
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016), goal = Math.round(where() * PER) / PER, was = p; last = now; p += (goal - p) * (1 - Math.exp(-dt * 9)); if (Math.abs(goal - p) < 0.002) p = goal;
    const glass = film.draw(p, dt); each(p, dt, Math.abs(p - was) / dt); if (glass || p !== goal || p !== was) requestAnimationFrame(frame); else { awake = false; last = 0; }
  };
  const wake = () => { if (!awake) { awake = true; requestAnimationFrame(frame); } };
  await film.first(); film.onpicture = wake; wake(); addEventListener("scroll", wake, { passive: true }); addEventListener("resize", () => { if (film.resize()) wake(); });
  let dropped = 0; const touch = (force: number) => (e: TouchEvent) => { const t = e.touches[0], now = performance.now(); if (!t || (force < 1 && now - dropped < 90)) return; dropped = now; const r = canvas.getBoundingClientRect(); film.drop((t.clientX - r.left) / r.width, 1 - (t.clientY - r.top) / r.height, force); wake(); };
  addEventListener("touchstart", touch(1), { passive: true }); addEventListener("touchmove", touch(0.6), { passive: true });
  canvas.classList.add("on"); return film;
}
