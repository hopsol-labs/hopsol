import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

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
    for (let i = 0; i < 8; i++) { this.jac.uniforms.tP!.value = this.p[0]!.texture; run(this.jac, this.p[1]!); this.p.reverse(); }
    this.sub.uniforms.tP!.value = this.p[0]!.texture; this.sub.uniforms.tV!.value = this.v[1]!.texture; run(this.sub, this.v[0]!);
    this.from.copy(this.to); r.setRenderTarget(null);
  }
}

const LEVELS = 5, WEIGHT = [0.15, 0.18, 0.2, 0.23, 0.26];
/**
 * Everything between the scene and the screen, in one place and as few full size passes as possible: the smoke is drawn
 * small, the glow is built from small copies, and liquid bend, colour fringe, speed blur, flares, grain and film tone
 * are a single last pass. Changing the sharpness only resizes the pictures, so nothing is compiled again.
 */
export class Glass {
  readonly smoke = target(1, 1); private main: THREE.WebGLRenderTarget; private down = Array.from({ length: LEVELS }, () => target(1, 1)); private up = Array.from({ length: LEVELS - 1 }, () => target(1, 1)); private streak = target(1, 1);
  readonly focus = new THREE.Vector2(0.5, 0.5); readonly shade = { value: 0 }; private quad = new FullScreenQuad(); private px = { value: new THREE.Vector2() };
  private mat(fs: string, own: Record<string, THREE.IUniform>) { return new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: `varying vec2 q; uniform vec2 uPx;` + fs, uniforms: { uPx: this.px, ...own }, depthTest: false, depthWrite: false }); }
  private bright = this.mat(`uniform sampler2D t; vec3 one(vec2 o){ vec4 c = texture2D(t, q + o*uPx); if (any(isnan(c)) || any(isinf(c))) return vec3(0.); vec3 k = clamp(c.rgb, 0., 16.); return k*smoothstep(.95,.96,dot(k, vec3(.299,.587,.114))); }
    void main(){ gl_FragColor = vec4((one(vec2(-1.,-1.)) + one(vec2(1.,-1.)) + one(vec2(-1.,1.)) + one(vec2(1.,1.)))*.25, 1.); }`, { t: { value: null } });
  private shrink = this.mat(`uniform sampler2D t; void main(){ gl_FragColor = vec4((texture2D(t,q).rgb*4. + texture2D(t,q+uPx).rgb + texture2D(t,q-uPx).rgb + texture2D(t,q+vec2(uPx.x,-uPx.y)).rgb + texture2D(t,q+vec2(-uPx.x,uPx.y)).rgb)/8., 1.); }`, { t: { value: null } });
  private grow = this.mat(`uniform sampler2D t, tOwn; uniform float kOwn, k; void main(){ vec3 c = (texture2D(t,q+vec2(uPx.x,0.)*2.).rgb + texture2D(t,q-vec2(uPx.x,0.)*2.).rgb + texture2D(t,q+vec2(0.,uPx.y)*2.).rgb + texture2D(t,q-vec2(0.,uPx.y)*2.).rgb + 2.*(texture2D(t,q+uPx).rgb + texture2D(t,q-uPx).rgb + texture2D(t,q+vec2(uPx.x,-uPx.y)).rgb + texture2D(t,q+vec2(-uPx.x,uPx.y)).rgb))/12.;
    gl_FragColor = vec4(c*k + texture2D(tOwn,q).rgb*kOwn, 1.); }`, { t: { value: null }, tOwn: { value: null }, kOwn: { value: 0 }, k: { value: 1 } });
  private smear = this.mat(`uniform sampler2D t; void main(){ vec3 s = vec3(0.); for (int i=-12;i<=12;i++){ float x = float(i)*.6667; s += texture2D(t, q + vec2(x*.05,0.)).rgb*exp(-x*x*.045); } gl_FragColor = vec4(s*.45, 1.); }`, { t: { value: null } });
  private last: THREE.ShaderMaterial;
  constructor(private fluid: Fluid, shared: Record<string, THREE.IUniform>, samples: number) {
    this.main = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, resolveDepthBuffer: false });
    this.last = this.mat(`uniform sampler2D tDiffuse, tGlow, tFlow, tStreak; uniform vec2 uFocus; uniform float uTime, uWarp, uAspect, uShade; float hash(vec2 p){ vec3 a = fract(vec3(p.xyx)*.1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y)*a.z); }
      vec3 at(vec2 p){ vec3 c = texture2D(tDiffuse, clamp(p,.001,.999)).rgb; return (any(isnan(c)) || any(isinf(c))) ? vec3(0.) : clamp(c, 0., 16.); }
      void main(){ vec2 v = texture2D(tFlow,q).xy; float sp = length(v); v *= min(1., 1.5/max(sp,.001)); vec2 push = -v/vec2(uAspect,1.)*.062, away = q - uFocus, edge = (q-.5)*dot(q-.5,q-.5)*.012;
        float j = hash(gl_FragCoord.xy + fract(uTime)*613.); vec3 c;
        if (sp*.062 + uWarp*.3 < .003) c = vec3(at(q + push - edge*.6).r, at(q + push).g, at(q + push + edge*.6).b); // at rest, three looks are enough
        else { c = vec3(0.); vec3 w = vec3(0.); for (int i=0;i<10;i++){ float f = (float(i)+j)/10.; vec3 k = clamp(1.6-abs(4.*f-vec3(.8,2.,3.2)),0.,1.); vec2 o = push*(.55+.9*f) + (f-.5)*edge*2. - away*uWarp*.3*f; c += at(q+o)*k; w += k; } c /= w; }
        c += texture2D(tGlow, q + push - away*uWarp*.12).rgb; vec3 s = texture2D(tStreak, q + push).rgb; float hot = max(s.r - .9, 0.); c += s*.012 + vec3(1.,.12,.07)*hot*.03;
        c *= 1. - .62*smoothstep(.3,.95,length((q-.5)*vec2(1.08,1.)));
        c *= mix(1., .07 + .93*smoothstep(.27,.6,q.y), uShade); // words lie here: the scene itself dims, there is no panel
        c += (hash(gl_FragCoord.xy*.71 + fract(uTime*1.7)*471.)-.5)*(.008 + .011*sqrt(max(c.r,0.)));
        gl_FragColor = vec4(max(c,0.),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`, { tDiffuse: { value: null }, tGlow: { value: null }, tFlow: { value: null }, tStreak: { value: null }, uFocus: { value: this.focus }, uShade: this.shade, uTime: shared.uTime!, uWarp: shared.uWarp!, uAspect: shared.uAspect! });
  }
  /** In real pixels. */
  size(w: number, h: number) {
    this.main.setSize(w, h); this.smoke.setSize(Math.ceil(w / 5), Math.ceil(h / 5)); const at = (i: number) => [Math.max(4, Math.ceil(w / (4 << i))), Math.max(4, Math.ceil(h / (4 << i)))] as const;
    this.down.forEach((t, i) => t.setSize(...at(i))); this.up.forEach((t, i) => t.setSize(...at(i))); this.streak.setSize(...at(2));
  }
  /** Layer 1 holds the smoke, layer 0 everything else. */
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, dt: number) {
    this.fluid.step(r, dt); r.shadowMap.autoUpdate = false; cam.layers.set(1); r.setRenderTarget(this.smoke); r.render(scene, cam);
    cam.layers.set(0); r.shadowMap.needsUpdate = true; r.setRenderTarget(this.main); r.render(scene, cam);
    const run = (m: THREE.ShaderMaterial, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget | null) => { this.px.value.set(1 / from.width, 1 / from.height); if (m.uniforms.t) m.uniforms.t.value = from.texture; this.quad.material = m; r.setRenderTarget(to); this.quad.render(r); };
    run(this.bright, this.main, this.down[0]!); for (let i = 1; i < LEVELS; i++) run(this.shrink, this.down[i - 1]!, this.down[i]!);
    for (let i = LEVELS - 2; i >= 0; i--) { const u = this.grow.uniforms; u.tOwn!.value = this.down[i]!.texture; u.kOwn!.value = WEIGHT[i]; u.k!.value = i === LEVELS - 2 ? WEIGHT[i + 1] : 1; run(this.grow, i === LEVELS - 2 ? this.down[i + 1]! : this.up[i + 1]!, this.up[i]!); }
    run(this.smear, this.down[2]!, this.streak); const u = this.last.uniforms; u.tDiffuse!.value = this.main.texture; u.tGlow!.value = this.up[0]!.texture; u.tFlow!.value = this.fluid.flow; u.tStreak!.value = this.streak.texture; run(this.last, this.main, null);
  }
  /** Shaders are only right for where they draw to, so the scene's are prepared for this picture. */
  async prepare(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera) { r.setRenderTarget(this.main); await r.compileAsync(scene, cam); r.setRenderTarget(null); }
}
