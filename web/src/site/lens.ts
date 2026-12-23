import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";
import { NOISE } from "./glsl";

const VS = `varying vec2 q; void main(){ q = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const target = (w: number, h: number) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });

/** A small pool of liquid the size of the screen. The pointer stirs it; the lens below bends the picture with it. */
export class Fluid {
  private v = [target(1, 1), target(1, 1)]; private p = [target(1, 1), target(1, 1)]; private d = target(1, 1);
  private quad = new FullScreenQuad(); private aspect = { value: 1 }; private px = { value: new THREE.Vector2() };
  private from = new THREE.Vector2(); private to = new THREE.Vector2(); private goal = new THREE.Vector2(); private known = false; private quiet = 9; private soft = false;
  private stir = this.mat(`uniform sampler2D tV; uniform vec2 a, b, uF; uniform float uDt, uSpin; void main(){ vec2 s = vec2(uAspect,1.); vec2 v = texture2D(tV, q - texture2D(tV,q).xy*uDt/s).xy*exp(-uDt*1.7);
    vec2 p = q*s, ab = (b-a)*s, ap = p - a*s; float t = clamp(dot(ap,ab)/max(dot(ab,ab),1e-6),0.,1.); float d = length(ap - ab*t); gl_FragColor = vec4(v + uF*exp(-d*d/.0036) + uSpin*vec2(-ap.y,ap.x)*exp(-dot(ap,ap)/.006), 0., 1.); }`,
    { tV: { value: null }, a: { value: this.from }, b: { value: this.to }, uF: { value: new THREE.Vector2() }, uDt: { value: 0 }, uSpin: { value: 0 } });
  private div = this.mat(`uniform sampler2D tV; void main(){ gl_FragColor = vec4(.5*(texture2D(tV,q+vec2(uPx.x,0.)).x - texture2D(tV,q-vec2(uPx.x,0.)).x + texture2D(tV,q+vec2(0.,uPx.y)).y - texture2D(tV,q-vec2(0.,uPx.y)).y)); }`, { tV: { value: null } });
  private jac = this.mat(`uniform sampler2D tP, tD; void main(){ gl_FragColor = vec4((texture2D(tP,q+vec2(uPx.x,0.)).x + texture2D(tP,q-vec2(uPx.x,0.)).x + texture2D(tP,q+vec2(0.,uPx.y)).x + texture2D(tP,q-vec2(0.,uPx.y)).x - texture2D(tD,q).x)*.25); }`, { tP: { value: null }, tD: { value: null } });
  private sub = this.mat(`uniform sampler2D tP, tV; void main(){ vec2 g = .5*vec2(texture2D(tP,q+vec2(uPx.x,0.)).x - texture2D(tP,q-vec2(uPx.x,0.)).x, texture2D(tP,q+vec2(0.,uPx.y)).x - texture2D(tP,q-vec2(0.,uPx.y)).x); gl_FragColor = vec4(texture2D(tV,q).xy - g, 0., 1.); }`, { tP: { value: null }, tV: { value: null } });
  private mat(fs: string, own: Record<string, THREE.IUniform>) { return new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: `varying vec2 q; uniform float uAspect; uniform vec2 uPx;` + fs, uniforms: { uAspect: this.aspect, uPx: this.px, ...own }, depthTest: false, depthWrite: false }); }
  get flow() { return this.v[0]!.texture; }
  resize(aspect: number) { const h = 128, w = Math.max(48, Math.min(256, Math.round(h * aspect))); this.aspect.value = aspect; this.px.value.set(1 / w, 1 / h); [...this.v, ...this.p, this.d].forEach((t) => t.setSize(w, h)); }
  point(x: number, y: number) { this.goal.set(x, y); if (!this.known) { this.from.copy(this.goal); this.to.copy(this.goal); this.known = true; } else if (!this.soft) this.to.copy(this.goal); }
  /** A finger lands: start here, not where the last touch ended, and twist the glass a little so a plain tap shows too. */
  press(x: number, y: number) { this.soft = true; this.known = false; this.point(x, y); this.stir.uniforms.uSpin!.value = 26; }
  step(r: THREE.WebGLRenderer, dt: number) {
    if (this.soft) this.to.lerp(this.goal, 1 - Math.exp(-dt * 16)); // phones report a scrolling finger only a few times a second
    const f = this.stir.uniforms.uF!.value as THREE.Vector2, spin = this.stir.uniforms.uSpin!; f.copy(this.to).sub(this.from); f.x *= this.aspect.value; f.multiplyScalar(0.3 / Math.max(dt, 0.008)).clampLength(0, 1.5);
    this.quiet = f.lengthSq() > 1e-6 || spin.value ? 0 : this.quiet + dt; if (this.quiet > 5) return; // the water is flat again
    const run = (m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget) => { this.quad.material = m; r.setRenderTarget(t); this.quad.render(r); };
    this.stir.uniforms.tV!.value = this.v[0]!.texture; this.stir.uniforms.uDt!.value = dt; run(this.stir, this.v[1]!); spin.value = 0;
    this.div.uniforms.tV!.value = this.v[1]!.texture; run(this.div, this.d); this.jac.uniforms.tD!.value = this.d.texture;
    for (let i = 0; i < 10; i++) { this.jac.uniforms.tP!.value = this.p[0]!.texture; run(this.jac, this.p[1]!); this.p.reverse(); }
    this.sub.uniforms.tP!.value = this.p[0]!.texture; this.sub.uniforms.tV!.value = this.v[1]!.texture; run(this.sub, this.v[0]!);
    this.from.copy(this.to); r.setRenderTarget(null);
  }
}

/** Glass in front of the camera: liquid bend, colour fringe, speed blur, long flares, grain. */
export class Lens extends Pass {
  private quad: FullScreenQuad; m: THREE.ShaderMaterial;
  constructor(flow: THREE.Texture, streak: THREE.Texture, shared: Record<string, THREE.IUniform>) {
    super();
    this.m = new THREE.ShaderMaterial({ vertexShader: VS, depthTest: false, depthWrite: false,
      uniforms: { tDiffuse: { value: null }, tFlow: { value: flow }, tStreak: { value: streak }, uFocus: { value: new THREE.Vector2(0.5, 0.5) }, uTime: shared.uTime!, uWarp: shared.uWarp!, uAspect: shared.uAspect! },
      fragmentShader: `varying vec2 q; uniform sampler2D tDiffuse, tFlow, tStreak; uniform vec2 uFocus; uniform float uTime, uWarp, uAspect; ${NOISE}
        void main(){ vec2 v = texture2D(tFlow,q).xy; float sp = length(v); v *= min(1., 1.5/max(sp,.001)); vec2 push = -v/vec2(uAspect,1.)*.062, away = q - uFocus, edge = (q-.5)*dot(q-.5,q-.5)*.012;
          float j = h3(vec3(gl_FragCoord.xy, fract(uTime)*61.)); vec3 c = vec3(0.), w = vec3(0.);
          for (int i=0;i<12;i++){ float f = (float(i)+j)/12.; vec3 k = clamp(1.6-abs(4.*f-vec3(.8,2.,3.2)),0.,1.); vec2 o = push*(.55+.9*f) + (f-.5)*edge*2. - away*uWarp*.3*f; c += min(texture2D(tDiffuse, clamp(q+o,.001,.999)).rgb, 24.)*k; w += k; }
          c /= w; vec3 s = vec3(0.); for (int i=-8;i<=8;i++){ float x = float(i)+j-.5; s += texture2D(tStreak, q + push + vec2(x*.05,0.)).rgb*exp(-x*x*.045); }
          float hot = max(s.r - .9, 0.); c += (s*.012 + vec3(1.,.12,.07)*hot*.03);
          c *= 1. - .62*smoothstep(.3,.95,length((q-.5)*vec2(1.08,1.)));
          c += (h3(vec3(gl_FragCoord.xy*.71, fract(uTime*1.7)*47.))-.5)*(.012 + .05*sqrt(max(c.r,0.))*.35);
          gl_FragColor = vec4(max(c,0.),1.); }` });
    this.quad = new FullScreenQuad(this.m);
  }
  override render(r: THREE.WebGLRenderer, out: THREE.WebGLRenderTarget, input: THREE.WebGLRenderTarget) { this.m.uniforms.tDiffuse!.value = input.texture; r.setRenderTarget(this.renderToScreen ? null : out); this.quad.render(r); }
  override dispose() { this.m.dispose(); this.quad.dispose(); }
}

/** One broken pixel would bloom into a white square, so broken and absurdly bright ones are removed first. */
export class Clean extends Pass {
  private m = new THREE.ShaderMaterial({ vertexShader: VS, depthTest: false, depthWrite: false, uniforms: { t: { value: null } }, fragmentShader: `varying vec2 q; uniform sampler2D t; void main(){ vec4 c = texture2D(t,q); if (any(isnan(c)) || any(isinf(c))) c = vec4(0.,0.,0.,1.); gl_FragColor = vec4(clamp(c.rgb, 0., 16.), 1.); }` });
  private quad = new FullScreenQuad(this.m);
  override render(r: THREE.WebGLRenderer, out: THREE.WebGLRenderTarget, input: THREE.WebGLRenderTarget) { this.m.uniforms.t!.value = input.texture; r.setRenderTarget(this.renderToScreen ? null : out); this.quad.render(r); }
  override dispose() { this.m.dispose(); this.quad.dispose(); }
}
