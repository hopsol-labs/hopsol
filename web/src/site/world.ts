import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { THREAD } from "../yields";
import { aura, ember } from "./aura";
import { NOISE } from "./glsl";
import { grasshopper } from "./grasshopper";
import { Fluid, Glass } from "./lens";
import { LITE } from "./lite";

const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;
const ease = (t: number) => { t = clamp(t, 0, 1); return t * t * t * (t * (6 * t - 15) + 10); };
const ADD = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;

// One molten thread climbs through the whole story. The grasshopper holds on to it, at the logo's angle.
const vy = (x: number) => 0.52 * x + 0.62 * Math.sin(x * 0.55), vz = (x: number) => 0.55 * Math.sin(x * 0.3);
const LEAN = 0.56, tilt = (x: number) => Math.atan(0.52 + 0.341 * Math.cos(x * 0.55)) - LEAN;
const N = THREAD.length, FIRST = 9.4, GAP = 21.6 / (N - 1), BIG = Math.min(1, GAP / 2.35), // coins share the same stretch of thread, however many there are
  LAND = 36, REST = 43, HOME = V(43.9, -0.6, -3), PERCH = V(42.6, 4.4, 0), R = 300;

/** base is the dark, glow is the gas. Red everywhere, except where the leap is weighed: that one is ours, green. */
const MOODS = [
  { base: "#0a0205", glow: "#8c0a1c" }, { base: "#0a0308", glow: "#7a0c34" }, { base: "#010a05", glow: "#0c7a3c" },
  { base: "#0c0204", glow: "#a80d18" }, { base: "#060507", glow: "#40303a" }, { base: "#0a0304", glow: "#8f1216" },
];

export class World {
  private r: THREE.WebGLRenderer; private fluid = new Fluid(); private glass!: Glass;
  private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(34, 1, 0.1, 900);
  private u = { uTime: { value: 0 }, uBase: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uImpact: { value: -1 }, uPixel: { value: 1 }, uAspect: { value: 1 }, uCam: { value: V(0, 0) }, uRush: { value: V(0, 0) }, uWarp: { value: 0 }, uVoid: { value: 0 }, uAura: { value: 1 }, uHold: { value: V(0, 0) } };
  private small = LITE; private hopper!: ReturnType<typeof grasshopper>; private pictures = new THREE.LoadingManager(); private glowing!: (t: number, air: number, spread: number) => void;
  private coins: THREE.Group[] = []; private lift = Array(N).fill(0) as number[]; private over = -1; private goalSize = Array(N).fill(0.4) as number[];
  private rocks: { mesh: THREE.InstancedMesh; list: { p: THREE.Vector3; s: THREE.Vector3; ax: THREE.Vector3; w: number }[] }[] = [];
  private star = new THREE.Group(); private tail!: THREE.Mesh; private arc!: THREE.Mesh; private sky = new THREE.Group(); private home: THREE.Object3D[] = []; private eclipse: THREE.Object3D[] = [];
  private key = new THREE.DirectionalLight("#ffe9dc", 1.9); private back = new THREE.DirectionalLight("#ff2a22", 7); private side = new THREE.DirectionalLight("#ff5a3c", 2.6); private lamp = new THREE.PointLight("#ff1c14", 42, 16, 1.7); private cool = new THREE.DirectionalLight("#8fa4ff", 0.5);
  private t = 0; private w = 1; private h = 1; private narrow = false; private sharp = 1; private slow = 0; private seen = 0;
  private seat = 0; private arcSeat = -1; private from = 0; private leap = 1; private mouse = V(0, 0); private drift = V(0, 0); private last = V(0, 0); private lastP = 0; private spread = 0.8;

  /** `later` builds nothing yet: use World.open, which does it in small steps so the page never stands still. */
  constructor(canvas: HTMLCanvasElement, later = false) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, depth: false, powerPreference: "high-performance" });
    this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.05; this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.glass = new Glass(this.fluid, this.u, this.small ? 2 : 4); if (!later) for (const _ of this.parts());
  }
  /** Builds the scene piece by piece, waits for logos and shaders, and draws every chapter once, so that nothing is left to do for the first time while someone scrolls. */
  static async open(canvas: HTMLCanvasElement, w: number, h: number, before: (world: World) => void) {
    const world = new World(canvas, true), breathe = () => new Promise((ok) => setTimeout(ok)); const logos = new Promise<void>((ok) => { world.pictures.onLoad = ok; setTimeout(ok, 4000); });
    for (const _ of world.parts()) await breathe(); before(world); world.resize(w, h); await logos; await world.glass.prepare(world.r, world.scene, world.cam);
    for (const p of [0.5, 1, 1.5, 2, 2.6, 3, 3.6, 4, 4.4, 4.8, 5, 0, 0]) { world.render(p, 1 / 60); await breathe(); } world.seen = 0; world.slow = 0; return world;
  }
  private *parts() {
    this.hopper = grasshopper(this.small, ember(this.u)); yield;
    const pm = new THREE.PMREMGenerator(this.r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); this.scene.environmentIntensity = 0.17; this.key.castShadow = true;
    const sc = this.key.shadow; sc.mapSize.setScalar(this.small ? 1024 : 2048); sc.bias = -0.0006; sc.normalBias = 0.006; sc.radius = 4; Object.assign(sc.camera, { left: -2.3, right: 2.3, top: 2.3, bottom: -2.3, near: 1, far: 20 }); sc.camera.updateProjectionMatrix();
    for (const l of [this.key, this.back, this.side, this.cool]) this.scene.add(l, l.target);
    this.scene.add(this.lamp, this.hopper.root); yield;
    this.glowing = aura(this.hopper, this.u, this.shader.bind(this), this.small); this.space(); yield; this.threads(); yield; this.pools(); yield; this.bodies(); yield; this.asteroids(); yield; this.sol(); this.dust();
  }
  private shader(vs: string, fs: string, extra: Partial<THREE.ShaderMaterialParameters> = {}, own: Record<string, THREE.IUniform> = {}) {
    const head = `uniform float uTime, uAura; uniform vec3 uBase, uGlow; ${NOISE}`;
    return new THREE.ShaderMaterial({ uniforms: { ...this.u, ...own }, vertexShader: head + vs, fragmentShader: head + fs.replace(/\}\s*$/, "\nif (any(isnan(gl_FragColor)) || any(isinf(gl_FragColor))) gl_FragColor = vec4(0.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}"), ...extra });
  }

  /** Black space with thick lit gas. It goes dark while you travel. */
  private space() {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.shader(`varying vec2 q; void main(){ q = uv; gl_Position = vec4(position.xy, .9999, 1.); }`,
      `varying vec2 q; uniform float uAspect, uVoid; uniform vec3 uCam; void main(){ vec2 p = (q-.5)*vec2(uAspect,1.); vec3 s = vec3(p*1.5 + uCam.xy*.05, uCam.x*.03 + uTime*.012);
       float w = fbm(s*1.3 + 4.), g = fbm(s*vec3(1.2,2.,1.) + w*1.8), cloud = smoothstep(.32,.9,g); vec2 a = (q - vec2(uAspect > 1. ? .66 : .5, uAspect > 1. ? .5 : .68))*vec2(uAspect > 1. ? 1.15 : .8, 1.); float aim = exp(-2.6*length(a));
       vec3 c = uBase*.8 + uGlow*(cloud*(.1+.95*aim) + aim*aim*.55); c *= 1.-.82*uVoid; gl_FragColor = vec4(c + (h3(vec3(gl_FragCoord.xy, 1.))-.5)*.008, 1.); }`, { depthWrite: false, depthTest: false }));
    m.frustumCulled = false; m.renderOrder = -20; m.layers.set(1); this.scene.add(m);
    const show = new THREE.Mesh(m.geometry, new THREE.ShaderMaterial({ vertexShader: `varying vec2 q; void main(){ q = uv; gl_Position = vec4(position.xy, .9999, 1.); }`, fragmentShader: `varying vec2 q; uniform sampler2D t; void main(){ gl_FragColor = vec4(texture2D(t,q).rgb, 1.); }`, uniforms: { t: { value: this.glass.smoke.texture } }, depthWrite: false, depthTest: false })); show.frustumCulled = false; show.renderOrder = -20; this.scene.add(show);
    const n = this.small ? 700 : 1500, a = new Float32Array(n * 3), k = new Float32Array(n);
    for (let i = 0; i < n; i++) { a.set([(Math.random() - 0.5) * 300, (Math.random() - 0.5) * 220, -70 - Math.random() * 60], i * 3); k[i] = Math.random(); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(a, 3)); g.setAttribute("s", new THREE.BufferAttribute(k, 1));
    const stars = new THREE.Points(g, this.shader(`attribute float s; uniform float uPixel; varying float b; void main(){ b = (.15 + .5*fract(s*77.) + 1.6*pow(s,14.))*(.75+.25*sin(uTime*(.6+2.*fract(s*31.)) + s*90.)); gl_PointSize = uPixel*(1.2 + 1.3*fract(s*13.) + 3.*pow(s,14.)); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      `varying float b; void main(){ float r = length(gl_PointCoord-.5)*2.; gl_FragColor = vec4(vec3(1.,.78,.74)*b, smoothstep(1., .1, r)); }`, ADD));
    stars.frustumCulled = false; stars.renderOrder = -19; this.sky.add(stars); this.scene.add(this.sky);
  }

  /** Molten core, its glow, and thin strands that wander around it. Everything trembles, except where it is held. */
  private molten(pts: THREE.Vector3[], seg: number) {
    const curve = new THREE.CatmullRomCurve3(pts), len = curve.getLength().toFixed(1);
    const vs = (amp: string) => `varying vec2 q; varying float near; varying vec3 n, e; uniform vec3 uHold; uniform float uWarp; void main(){ q = uv; float x = q.x*${len}; vec3 p = position; float far = smoothstep(.7,3.2,distance(p.xy, uHold.xy)), ends = smoothstep(0.,.02,q.x)*smoothstep(1.,.98,q.x); near = smoothstep(1.7,3.4,distance(p.xy, uHold.xy));
      ${amp} vec4 mv = modelViewMatrix*vec4(p,1.); e = normalize(-mv.xyz); n = normalize(normalMatrix*normal); gl_Position = projectionMatrix*mv; }`;
    const wave = `vec3 j = vec3(0., n3(vec3(x*1.1, uTime*.5, 1.))-.5, n3(vec3(x*1.1, uTime*.5, 7.))-.5)*.16 + vec3(0., n3(vec3(x*6., uTime*3., 3.))-.5, 0.)*(.035+.12*uWarp); p += j*far;`;
    const core = new THREE.Mesh(new THREE.TubeGeometry(curve, seg, 0.03, 10), this.shader(vs(`p += normal*.03*(n3(vec3(x*2.3 - uTime*1.6, 0., 5.))*1.5 - .55); ${wave}`),
      `varying vec2 q; varying vec3 n, e; void main(){ float x = q.x*${len}, f = max(dot(n,e),0.), h = n3(vec3(x*1.7 - uTime*2.2, uTime*.4, 0.)), pulse = pow(.5+.5*sin(x*.8 - uTime*2.4), 16.); gl_FragColor = vec4(heat(.36 + .5*f*f*(.55+.6*h) + .4*pulse)*(1.35 + 1.2*f*h + 2.4*pulse), 1.); }`));
    const halo = (r: number, k: number, p: number) => new THREE.Mesh(new THREE.TubeGeometry(curve, seg, r, 14), this.shader(vs(wave), `varying vec2 q; varying vec3 n, e; void main(){ float x = q.x*${len}, h = .6 + .7*n3(vec3(x*.9 - uTime*1.4, 0., 2.)); gl_FragColor = vec4(vec3(1.,.03,.035)*h, pow(max(dot(n,e),0.), ${p.toFixed(1)})*${k.toFixed(2)}); }`, ADD));
    const strand = (i: number) => new THREE.Mesh(new THREE.TubeGeometry(curve, seg, 0.0065, 5), this.shader(vs(`float a = x*${(0.9 + i * 0.37).toFixed(2)} + ${(i * 2.1).toFixed(1)} + uTime*${(0.35 - i * 0.2).toFixed(2)}, r = (.1 + .75*pow(n3(vec3(x*.35, uTime*.12, ${i * 9}.)), 2.))*(.35+.65*far); p += vec3(0., cos(a), sin(a))*r + vec3(0., n3(vec3(x*5., uTime*2., ${i}.))-.5, 0.)*.1*far;`),
      `varying vec2 q; varying float near; varying vec3 n, e; void main(){ float x = q.x*${len}, a = near*smoothstep(.35,.7,n3(vec3(x*.5 - uTime*.9, ${i}., 0.))); gl_FragColor = vec4(heat(.35+.5*a)*(.5+2.*a), a); }`, ADD));
    for (const m of [core, halo(0.1, 0.7, 2.4), halo(0.5, 0.3, 3), strand(0), strand(1)]) { m.frustumCulled = false; this.scene.add(m); }
  }
  private threads() {
    const line: THREE.Vector3[] = []; for (let x = -26; x <= 72; x += 0.8) line.push(V(x, vy(x), vz(x)));
    this.molten(line, this.small ? 760 : 1500);
    this.molten([V(24, -8.5, -6), V(33, -1.6, -1.4), V(38.5, 1.75, -0.1), V(PERCH.x, PERCH.y, 0), V(45.8, 6.7, 0), V(51, 11, -0.6), V(62, 21, -4)], 500);
    this.arc = new THREE.Mesh(new THREE.BufferGeometry(), this.shader(`varying vec2 q; void main(){ q = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`, `varying vec2 q; void main(){ if (fract(q.x*90. - uTime*.8) > .4) discard; gl_FragColor = vec4(vec3(.82,1.,.72)*1.2, 1.); }`)); this.scene.add(this.arc);
  }

  /** The real token logos, struck as thick coins. */
  private pools() {
    const R0 = 0.93, prof = [[R0, -0.09], [R0, -0.12], [0.96, -0.135], [0.995, -0.11], [1.01, -0.05], [1.01, 0.05], [0.995, 0.11], [0.96, 0.135], [R0, 0.12], [R0, 0.09]].map(([x, y]) => new THREE.Vector2(x, y)), rim = new THREE.LatheGeometry(prof, 96).rotateX(Math.PI / 2), face = new THREE.CircleGeometry(R0 + 0.005, 72), load = new THREE.TextureLoader(this.pictures);
    const metal = new THREE.MeshPhysicalMaterial({ color: "#b9a9ab", metalness: 1, roughness: 0.24, envMapIntensity: 3.2, clearcoat: this.small ? 0 : 0.6 });
    THREAD.forEach((p) => {
      const g = new THREE.Group(), map = load.load(`/pools/${p.symbol}.webp`); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
      const m = new THREE.MeshPhysicalMaterial({ map, emissiveMap: map, emissive: "#ffffff", emissiveIntensity: 0.5, roughness: 0.32, metalness: 0.15, clearcoat: this.small ? 0 : 1, clearcoatRoughness: 0.12, envMapIntensity: 1.6 });
      const front = new THREE.Mesh(face, m), rear = new THREE.Mesh(face, m); front.position.z = 0.1; rear.position.z = -0.1; rear.rotation.y = Math.PI;
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.shader(`varying vec2 q; void main(){ q = uv*2.-1.; vec4 mv = modelViewMatrix*vec4(0.,0.,0.,1.); float s = length(modelMatrix[0].xyz); mv.xy += position.xy*4.2*s; mv.z -= .5; gl_Position = projectionMatrix*mv; }`,
        `varying vec2 q; uniform float uLit; void main(){ float r = length(q)*2.1; gl_FragColor = vec4(heat(.3+.2*uLit)*(exp(-abs(r-1.)*7.)*.8 + exp(-max(r-1.,0.)*2.6)*.35)*(.35+1.5*uLit)*smoothstep(2.1,1.4,r), 1.); }`, ADD, { uLit: { value: 0 } }));
      g.add(new THREE.Mesh(rim, metal), front, rear, glow); g.scale.setScalar(0.01); this.coins.push(g); this.scene.add(g);
    });
  }
  /** Light bending around a sphere: air, or the corona of an eclipse. */
  private air(radius: number, reach: number, colour: string, power: number, sun: THREE.Vector3, geo: THREE.BufferGeometry, corona = false) {
    return new THREE.Mesh(geo, this.shader(`varying vec3 w, c; void main(){ c = (modelMatrix*vec4(0.,0.,0.,1.)).xyz; vec4 p = modelMatrix*vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }`,
      `varying vec3 w, c; uniform vec3 uAir, uSun; uniform float uR; void main(){ vec3 d = normalize(w - cameraPosition), t = c - cameraPosition; vec3 near = cameraPosition + d*dot(t,d) - c; if (dot(t,d) < 0.) near = -t; float alt = length(near)/uR - 1.; vec3 up = normalize(near);
       float k = exp(-max(alt,0.)/${reach.toFixed(4)}); ${corona ? "float an = atan(up.y, up.x); k = k*.8 + exp(-max(alt,0.)/.012)*2. + exp(-max(alt,0.)/.4)*pow(n3(vec3(cos(an)*5., sin(an)*5., uTime*.12)), 2.)*2.2;" : "k *= smoothstep(-.45, .75, dot(up, normalize(uSun)));"}
       gl_FragColor = vec4(uAir*k*${power.toFixed(2)}, 1.); }`, { ...ADD, side: THREE.BackSide }, { uAir: { value: new THREE.Color(colour) }, uSun: { value: sun }, uR: { value: radius } }));
  }
  private bodies() {
    const put = (o: THREE.Object3D, p: THREE.Vector3, list: THREE.Object3D[]) => { o.position.copy(p); list.push(o); this.scene.add(o); };
    const e = V(LAND - (this.small ? 5.4 : 10.2), vy(LAND) + (this.small ? 4.2 : 6.6), -24), sun = V(-0.6, 0.7, -0.3);
    put(new THREE.Mesh(new THREE.SphereGeometry(4.6, 96, 64), new THREE.MeshBasicMaterial({ color: "#030001" })), e, this.eclipse); put(this.air(4.6, 0.08, "#ff2418", 1.7, sun, new THREE.SphereGeometry(13, 48, 32), true), e, this.eclipse);
    // the end: a dark world at red dawn. Your SOL lands on it and the ground lights up.
    const cap = (r: number) => new THREE.SphereGeometry(r, 200, 110, 0, Math.PI * 2, 0, 0.42), east = V(0.25, 0.2, -1), c = V(HOME.x, HOME.y - R, HOME.z), air = (reach: number, col: string, k: number) => this.air(R, reach, col, k, east, new THREE.SphereGeometry(R * 1.05, 96, 90, 0, Math.PI * 2, 0, 1.2));
    put(new THREE.Mesh(cap(R), this.shader(`varying vec3 o, n, e; void main(){ o = normalize(position); n = normalize(normal); vec4 w = modelMatrix*vec4(position,1.); e = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix*viewMatrix*w; }`,
      `varying vec3 o, n, e; uniform float uImpact; uniform sampler2D tGround; float hgt(vec2 p){ return texture2D(tGround, p/.24 + .5).r; }
       void main(){ vec3 N = normalize(n); float h = hgt(o.xz), dx = hgt(o.xz+vec2(.00043,0.))-h, dz = hgt(o.xz+vec2(0.,.00043))-h; N = normalize(N - vec3(dx,0.,dz)*7.); float g = length(o.xz*300.), d = max(dot(N, normalize(vec3(.22,.12,-1.))),0.);
       vec3 col = mix(vec3(.02,.014,.018), vec3(.09,.06,.065), h)*(.25+2.*d*vec3(1.,.3,.2)); float hit = step(0.,uImpact), front = smoothstep(uImpact*34., uImpact*34.-7., g), crack = smoothstep(.05,.0,abs(fract(h*3.2)-.5));
       col += heat(.3+.7*exp(-g*.12))*crack*front*hit*exp(-g*.07)*2.6 + vec3(1.,.1,.05)*exp(-g*.2)*hit*.9 + heat(.6)*hit*exp(-.8*(g - fract(uTime*.16)*34.)*(g - fract(uTime*.16)*34.))*exp(-g*.1)*.9; col += vec3(1.,.06,.05)*pow(1.-max(dot(normalize(n),e),0.),6.)*.22; gl_FragColor = vec4(col, 1.); }`, {}, { tGround: { value: this.ground() } })), c, this.home);
    put(air(0.0011, "#ffb08a", 1.6), c, this.home); put(air(0.0042, "#ff2a1c", 0.7), c, this.home); put(air(0.013, "#c01030", 0.35), c, this.home);
    this.home.push(this.flare(V(HOME.x + 26, HOME.y - 8.5, -118), 70, "#ff5a30", 1));
  }
  /** The dark world's hills never change, so they are worked out once instead of for every pixel of every frame. */
  private ground() {
    const n = this.small ? 1024 : 2048, t = new THREE.WebGLRenderTarget(n, n, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping, anisotropy: 8 });
    const q = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: `varying vec2 q; void main(){ q = uv; gl_Position = vec4(position.xy, 0., 1.); }`, fragmentShader: `varying vec2 q; ${NOISE} void main(){ vec2 a = (q-.5)*.24; vec3 p = vec3(a.x, sqrt(1.-dot(a,a)), a.y)*70.; gl_FragColor = vec4(fbm(p) + .35*fbm(p*4.3), 0., 0., 1.); }`, depthTest: false }));
    this.r.setRenderTarget(t); q.render(this.r); this.r.setRenderTarget(null); q.material.dispose(); q.dispose(); return t.texture;
  }
  private flare(p: THREE.Vector3, size: number, colour: string, k: number) { // light with a long thin streak
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.shader(`varying vec2 q; void main(){ q = uv*2.-1.; vec4 mv = modelViewMatrix*vec4(0.,0.,0.,1.); mv.xy += position.xy*${size.toFixed(1)}; gl_Position = projectionMatrix*mv; }`,
      `varying vec2 q; uniform vec3 uC; uniform float uK; void main(){ float r = length(q), edge = smoothstep(1.,.6,max(abs(q.x),abs(q.y))); float a = exp(-r*r*900.)*5. + exp(-r*13.)*.8 + exp(-r*4.)*.14 + exp(-abs(q.y)*150.)*exp(-abs(q.x)*3.)*.9; gl_FragColor = vec4(mix(uC, vec3(1.,.9,.8), exp(-r*22.))*a*uK*edge, 1.); }`, ADD, { uC: { value: new THREE.Color(colour) }, uK: { value: k } }));
    m.position.copy(p); m.frustumCulled = false; this.scene.add(m); return m;
  }

  private asteroids() {
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, dir = () => { const z = rnd() * 2 - 1, a = rnd() * 6.2832, k = Math.sqrt(1 - z * z); return V(k * Math.cos(a), k * Math.sin(a), z); }; // the same rocks every time, so the first picture fits
    const nz = (x: number, y: number, z: number) => Math.sin(x * 1.7 + 2 * Math.sin(y * 1.3)) * Math.sin(y * 2.1 + 1.4 * Math.sin(z * 1.9)) * Math.sin(z * 1.5 + 1.8 * Math.sin(x * 1.1));
    const el = document.createElement("canvas"); el.width = el.height = 512; const c = el.getContext("2d")!; c.fillStyle = "#808080"; c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 5200; i++) { const v = Math.floor(40 + rnd() * 180), r = 0.6 + 9 * rnd() ** 5; c.fillStyle = `rgba(${v},${v},${v},.4)`; c.beginPath(); c.arc(rnd() * 512, rnd() * 512, r, 0, 7); c.fill(); }
    const tex = new THREE.CanvasTexture(el); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(3, 2);
    const mat = new THREE.MeshStandardMaterial({ color: "#6a6266", map: tex, roughness: 0.95, bumpMap: tex, bumpScale: 5, envMapIntensity: 0.5 });
    for (let kind = 0; kind < 3; kind++) {
      const g = new THREE.SphereGeometry(1, this.small ? 30 : 72, this.small ? 20 : 52), p = g.attributes.position!, v = new THREE.Vector3(), cuts = Array.from({ length: 11 }, () => [dir(), 0.72 + rnd() * 0.24] as const);
      for (let i = 0; i < p.count; i++) { // broken rock: a lump with flat faces knocked off it
        v.fromBufferAttribute(p, i).normalize(); const s = kind * 5 + 1; let r = 1.05 + 0.12 * nz(v.x * 1.4 + s, v.y * 1.4, v.z * 1.4 + s);
        for (const [d, h] of cuts) { const k = v.dot(d); if (k > 0) r = Math.min(r, h / k); }
        r += 0.05 * nz(v.x * 4, v.y * 4 + s, v.z * 4) + 0.025 * nz(v.x * 10, v.y * 10, v.z * 10 + s); p.setXYZ(i, v.x * r * 1.15, v.y * r * 0.95, v.z * r);
      }
      g.computeVertexNormals();
      const list: { p: THREE.Vector3; s: THREE.Vector3; ax: THREE.Vector3; w: number }[] = Array.from({ length: this.small ? 40 : 70 }, () => {
        const x = -14 + rnd() * 76, far = rnd(), z = -3.5 - far * 16, off = (rnd() - 0.5) * (14 + far * 18), s = (0.1 + 0.8 * rnd() ** 3) * (0.7 + far);
        return { p: V(x, vy(x) + off, z), s: V(s, s * (0.75 + rnd() * 0.4), s), ax: dir(), w: (rnd() - 0.5) * 0.35, off };
      }).filter((q) => (q.off < 0 ? q.off < -2.6 : q.off > 4.5) && ![0, LAND, REST].some((x) => Math.abs(q.p.x - x) < 5 && Math.abs(q.off) < 6) && !(q.p.x > 6 && q.p.x < 30 && q.s.x > 0.5));
      // the opening: a broken ring of rock around the grasshopper, lit by it
      for (let i = 0; i < 5; i++) { const a = ((i * 3 + kind) / 15) * Math.PI * 2 + 0.2, d = 3.3 + 0.7 * Math.sin(i * 7.7 + kind * 3), s = 0.34 + 0.3 * Math.abs(Math.sin(i * 5.1 + kind * 2.3)); if (Math.cos(a) < -0.45 && Math.sin(a) > -0.3) continue; list.push({ p: V(Math.cos(a) * d * 1.1, Math.sin(a) * d - 0.1, -1.7 - 1.2 * Math.abs(Math.sin(i * 3.3))), s: V(s, s * 0.86, s), ax: dir(), w: 0.1 * (i % 2 ? 1 : -1) }); }
      const mesh = new THREE.InstancedMesh(g, mat, list.length); mesh.frustumCulled = false; this.rocks.push({ mesh, list }); this.scene.add(mesh);
    }
  }
  private sol() { // your SOL: a small white-hot star
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.17, 40, 30), this.shader(`varying vec3 n, e, o; void main(){ o = position*6.; vec4 mv = modelViewMatrix*vec4(position,1.); e = normalize(-mv.xyz); n = normalize(normalMatrix*normal); gl_Position = projectionMatrix*mv; }`,
      `varying vec3 n, e, o; void main(){ float f = 1.-max(dot(n,e),0.), t = fbm(o*2.4 + uTime*.25); gl_FragColor = vec4(mix(vec3(1.,.9,.74), vec3(1.,.25,.1), .2 + .7*f)*(1.6 + 2.*smoothstep(.4,.75,t)), 1.); }`));
    this.tail = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), this.shader(`varying vec2 q; void main(){ q = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      `varying vec2 q; void main(){ float n = n3(vec3(q.x*5., q.y*7. + uTime*7., 0.)), x = abs(q.x-.5 + (n-.5)*.25*q.y)*2.; float a = smoothstep(1.,0.,x/(1.-q.y*.8))*pow(1.-q.y,1.8); gl_FragColor = vec4(heat(1.-q.y*1.1)*(1.6+n), a); }`, { ...ADD, side: THREE.DoubleSide }));
    this.star.add(ball, this.flare(V(0, 0), 3.6, "#ff6a3a", 0.6), this.tail); this.scene.add(this.star);
  }
  private dust() { // soft out-of-focus motes, and sparks that stretch into streaks at speed
    const n = this.small ? 420 : 1000, a = new Float32Array(n * 6), e = new Float32Array(n * 2), s = new Float32Array(n * 2), b = new Float32Array(n * 3), k1 = new Float32Array(n);
    const spot = () => { const x = -14 + Math.random() * 78; return [x, (Math.random() < 0.8 ? vy(x) : 6) + (Math.random() - 0.5) * 20, (Math.random() - 0.6) * 19]; };
    for (let i = 0; i < n; i++) { const p = spot(), k = Math.random(); a.set([...p, ...p], i * 6); e.set([0, 1], i * 2); s.set([k, k], i * 2); b.set(spot(), i * 3); k1[i] = Math.random(); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(a, 3)); g.setAttribute("end", new THREE.BufferAttribute(e, 1)); g.setAttribute("s", new THREE.BufferAttribute(s, 1));
    const m = new THREE.LineSegments(g, this.shader(`attribute float end, s; uniform vec3 uRush; varying float a, k; void main(){ vec3 p = position + uRush*end; vec4 mv = modelViewMatrix*vec4(p,1.); mv.x += end*.018; k = s; a = (1.-end*.85)*(.25+.75*s)*smoothstep(.6,2.,-mv.z)*smoothstep(30.,10.,-mv.z); gl_Position = projectionMatrix*mv; }`,
      `varying float a, k; void main(){ gl_FragColor = vec4(mix(vec3(1.,.8,.74), heat(.6), step(.4,k))*1.6, a); }`, ADD));
    const h = new THREE.BufferGeometry(); h.setAttribute("position", new THREE.BufferAttribute(b, 3)); h.setAttribute("s", new THREE.BufferAttribute(k1, 1));
    const o = new THREE.Points(h, this.shader(`attribute float s; uniform float uPixel; varying float a, k; void main(){ vec3 p = position + .35*vec3(sin(uTime*.2+s*50.), cos(uTime*.17+s*80.), 0.); vec4 mv = modelViewMatrix*vec4(p,1.); float d = -mv.z, blur = abs(d-7.5)/7.5; k = s; gl_PointSize = min(uPixel*(1.5 + 10.*s*s)*(.5+blur*1.5)*8./max(d,.5), uPixel*44.); a = (.75/(1.+7.*blur))*smoothstep(.8,2.5,d)*smoothstep(26.,12.,d); gl_Position = projectionMatrix*mv; }`,
      `varying float a, k; void main(){ float r = length(gl_PointCoord-.5)*2.; gl_FragColor = vec4(mix(vec3(.62,.55,.56), vec3(1.,.09,.07), step(.45,fract(k*7.))), a*smoothstep(1.,.75,r)); }`, ADD));
    m.frustumCulled = o.frustumCulled = false; this.scene.add(m, o);
  }
  private drawArc() {
    this.arcSeat = this.seat; const a = this.seatAt(this.seat), b = this.on(LAND), pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) pts.push(this.jump(a, b, i / 40, 4).p.add(V(0, 0, -0.3)));
    this.arc.geometry.dispose(); this.arc.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 240, 0.01, 5);
  }

  // ---- what the page can ask for ----
  sizes(apy: number[]) { const lo = Math.min(...apy.filter(Boolean)), hi = Math.max(...apy); this.goalSize = apy.map((a) => (this.small ? 0.68 : 1) * BIG * (0.6 + 0.36 * clamp((a - lo) / (hi - lo || 1), 0, 1))); }
  sit(i: number, leap: boolean) { if (i === this.seat) return; if (leap) { this.from = this.seat; this.leap = 0; } this.seat = i; }
  /** 0 to 1: the last push, through the grasshopper's gaze and into the app. */
  dive = 0;
  get warp() { return this.u.uWarp.value; }
  hover(i: number) { this.over = i; }
  look(x: number, y: number) { this.mouse.set(x, y, 0); this.fluid.point(x + 0.5, 0.5 - y); }
  /** The same for a finger, which is mostly here to scroll: the glass follows it, the camera only leans sideways. */
  touch(x: number, y: number, down: boolean) { this.mouse.set(x * 0.5, 0, 0); if (down) this.fluid.press(x + 0.5, 0.5 - y); else this.fluid.point(x + 0.5, 0.5 - y); }
  /** 0 to 1: how much the lower part dims for words lying on it. */
  set shade(k: number) { this.glass.shade.value = this.narrow ? k : 0; } get shade() { return this.glass.shade.value; }
  resize(w: number, h: number) { this.w = w; this.h = h; this.narrow = w <= 800 || w < h * 0.85; this.build(); }
  /** Sharp, within a budget of pixels that this kind of device can fill 60 times a second. */
  private build() {
    const { w, h } = this, k = Math.max(0.7, Math.min(devicePixelRatio, 2, Math.sqrt((this.small ? 1.5e6 : 2.6e6) / (w * h))) * this.sharp);
    this.r.setPixelRatio(k); this.r.setSize(w, h, false); this.glass.size(Math.round(w * k), Math.round(h * k)); this.u.uPixel.value = k * Math.max(0.8, h / 900); this.u.uAspect.value = this.cam.aspect = w / h; this.fluid.resize(w / h);
  }
  /** A little less sharp, step by step, while this device cannot keep up. 30 a second is fine: phones saving power stop there. */
  private watch(dt: number) {
    if (++this.seen < 30) return; this.slow = lerp(this.slow || dt, dt, 0.05);
    if (this.seen > 90 && this.slow > 1 / 27 && this.sharp > 0.5) { this.sharp *= 0.8; this.seen = 0; this.slow = 0; this.build(); }
  }
  spots() {
    const at = (d: THREE.Object3D, k: number) => { const v = d.position.clone(); v.y += d.scale.x * k; v.project(this.cam); return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h }; };
    return this.coins.map((d) => { const a = at(d, 1.05), b = at(d, -1.12); return { x: b.x, y: a.y, drop: b.y - a.y }; });
  }
  private on = (x: number) => ({ p: V(x, vy(x), vz(x)), a: tilt(x) });
  private seatAt = (i: number) => this.on(FIRST + i * GAP - (this.small ? 1.5 : 1.12));
  private jump(a: { p: THREE.Vector3; a: number }, b: { p: THREE.Vector3; a: number }, t: number, high: number) {
    const e = clamp(t, 0, 1), p = a.p.clone().lerp(b.p, e); p.y += 4 * high * e * (1 - e); p.z += Math.sin(e * Math.PI) * 0.7;
    const air = Math.sin(e * Math.PI), dir = Math.sign(b.p.x - a.p.x) || 1;
    return { p, a: lerp(a.a, b.a, e) - Math.pow(air, 0.7) * dir * (dir > 0 ? 1.02 : 0.5), air };
  }
  private view(i: number, sit: THREE.Vector3): [THREE.Vector3, THREE.Vector3] {
    const n = this.narrow, mid = FIRST + 10.6;
    switch (i) {
      case 0: { const c = V(0.05, 0.12); return [c.clone().add(V(2.6, -1.9, n ? 11.4 : 7.7)), c]; }
      case 1: { const c = n ? sit.clone().add(V(0.5, -0.5)) : V(mid + 2.6, vy(mid) + 1.1); return [c.clone().add(n ? V(2, -0.6, 13) : V(5, -4, Math.max(33.5, 54 / this.cam.aspect))), c]; }
      case 2: { const c = this.jump({ p: sit, a: 0 }, this.on(LAND), 0.52, 4).p.add(n ? V(0.1, -0.4) : V(0.3, -0.3)); return [c.clone().add(V(-5.4, 0.4, n ? 11.5 : 7.6)), c]; }
      case 3: { const c = V(LAND + 0.1, vy(LAND) + (n ? 0.05 : 0.62)); return [c.clone().add(V(2.3, -0.75, n ? 9.4 : 4.4)), c]; }
      case 4: { const c = V(REST + (n ? 0.4 : 0.1), vy(REST) - 0.25); return [c.clone().add(V(-3.2, -1.3, n ? 11.5 : 7)), c]; }
      default: { const c = V(PERCH.x + 0.2, PERCH.y - 0.7); return [c.clone().add(V(2.4, 0.7, n ? 13.5 : 9.6)), c]; }
    }
  }
  render(p: number, dt: number) {
    this.t += dt; const t = this.t, u = this.u; u.uTime.value = t; this.watch(dt);
    const i = Math.min(4, Math.floor(p)), k = p - i, s = ease(k), fly = i < 4 ? Math.sin(clamp(k, 0, 1) * Math.PI) : 0, ride = i < 4 ? ease(k / 0.42) * ease((1 - k) / 0.42) : 0;
    const speed = Math.abs(p - this.lastP) / Math.max(dt, 0.004); this.lastP = p;
    u.uWarp.value = lerp(u.uWarp.value, clamp(speed * 0.55, 0, 1) * (i < 4 ? fly : 0.4 * Math.sin(k * Math.PI)), 1 - Math.exp(-dt * 7)); if (this.dive > 0) u.uWarp.value = Math.max(u.uWarp.value, this.dive * 0.95); u.uVoid.value = ride;

    const A = MOODS[i]!, B = MOODS[i + 1]!, c = new THREE.Color(); u.uBase.value.set(A.base).lerp(c.set(B.base), s); u.uGlow.value.set(A.glow).lerp(c.set(B.glow), s);
    this.eclipse.forEach((m) => (m.visible = p > 2.3 && p < 3.76)); this.home.forEach((m) => (m.visible = p > 4.02));
    const shrink = Math.max(0.001, 1 - ease((p - 3.15) / 0.6)); this.eclipse.forEach((m) => { m.scale.setScalar(shrink); const un = ((m as THREE.Mesh).material as THREE.ShaderMaterial).uniforms; if (un?.uR) un.uR.value = 4.6 * shrink; });

    this.coins.forEach((d, j) => {
      const x = FIRST + j * GAP, lit = j === this.over ? 1 : j === this.seat ? 0.6 : 0; this.lift[j] = lerp(this.lift[j]!, lit, 1 - Math.exp(-dt * 9)); const up = this.lift[j]!;
      d.scale.setScalar(d.scale.x + (this.goalSize[j]! * (1 + 0.14 * up) - d.scale.x) * (1 - Math.exp(-dt * 5)));
      d.position.set(x, vy(x) - 0.05 + Math.sin(t * 0.7 + j * 1.7) * 0.05, vz(x) + 0.1 + 0.4 * up); d.rotation.set(-0.1 + this.drift.y * 0.5, 0.12 + (0.42 - 0.3 * up) * Math.sin(t * 0.55 + j * 0.9) + this.drift.x * 0.9, 0.06 * Math.sin(t * 0.4 + j));
      ((d.children[3] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uLit!.value = up;
    });
    const o = new THREE.Object3D();
    for (const { mesh, list } of this.rocks) { list.forEach((q, j) => { o.position.copy(q.p); o.position.y += Math.sin(t * 0.25 + j) * 0.06; o.quaternion.setFromAxisAngle(q.ax, t * q.w + j); o.scale.copy(q.s); o.updateMatrix(); mesh.setMatrixAt(j, o.matrix); }); mesh.instanceMatrix.needsUpdate = true; }

    // the grasshopper
    this.leap = Math.min(1, this.leap + dt / 1.05);
    const here = this.leap < 1 ? this.jump(this.seatAt(this.from), this.seatAt(this.seat), ease(this.leap) * 0.55 + this.leap * 0.45, 1.5 + Math.abs(this.seat - this.from) * 0.32) : { ...this.seatAt(this.seat), air: 0 };
    const start = { ...this.on(0), air: 0 }, land = { ...this.on(LAND), air: 0 }, rest = { ...this.on(REST), air: 0 }, perch = { p: PERCH, a: 0.02, air: 0 };
    let h: { p: THREE.Vector3; a: number; air: number };
    if (i === 0) h = this.jump(start, here, clamp((k - 0.1) / 0.76, 0, 1), 2.6);
    else if (i === 1) h = this.jump(here, land, 0.52 * ease((k - 0.08) / 0.92), 4);
    else if (i === 2) h = this.jump(here, land, lerp(0.52, 1, ease(k / 0.78)), 4);
    else if (i === 3) h = this.jump(land, rest, clamp((k - 0.12) / 0.7, 0, 1), 2.2);
    else h = this.jump(rest, perch, clamp((k - 0.3) / 0.62, 0, 1), 1);
    const g = this.hopper.root; g.position.copy(h.p); g.position.y += h.air * Math.sin(t * 1.4) * 0.07; g.rotation.set(0, Math.sin(t * 0.5) * 0.04 + this.drift.x * 0.3 + h.air * 0.2, h.a + h.air * 0.05 * Math.sin(t * 1.1));
    this.hopper.pose(t, h.air);
    g.scale.setScalar(this.narrow ? 1 : 1 + 0.18 * ease(1 - Math.abs(p - 1) / 0.5)); const rest0 = [0.72, 0, 1, 0.5, 0.62, 1], want = Math.max(lerp(rest0[i]!, rest0[i + 1]!, s), Math.min(1, h.air * 2.2)); this.spread = lerp(this.spread, want, 1 - Math.exp(-dt * 6)); this.glowing(t, h.air, this.spread);
    u.uAura.value = (i === 1 || (i === 0 && k > 0.5) ? 0.8 : 1) * (0.92 + 0.08 * Math.sin(t * 2.3)); u.uHold.value.copy(h.air < 0.05 ? h.p : V(0, -99));
    this.arc.visible = p > 1.75 && p < 2.35; if (this.arc.visible && this.arcSeat !== this.seat) this.drawArc();

    // your SOL lets go and falls home
    const fall = p >= 4 ? clamp((k - 0.14) / 0.56, 0, 1) : 0, tx = REST + 1.0, ty = vy(tx) - 0.75, done = p >= 5 ? 1 : p < 4 ? 0 : clamp((k - 0.7) / 0.3, 0, 1);
    this.star.position.set(lerp(tx, HOME.x, fall), lerp(ty, HOME.y, fall * fall), lerp(vz(tx), HOME.z, fall)); this.star.visible = p > 3.5 && done === 0; this.tail.scale.set(0.5, 0.01 + 7 * Math.min(1, fall * 2.2), 1);
    u.uImpact.value = done > 0 ? Math.max(0.02, done * 1.4) : -1;

    // the camera: settle in front of each chapter, and chase the grasshopper through the dark in between
    const [ea, la] = this.view(i, here.p), [eb, lb] = this.view(i + 1, here.p), eye = ea.lerp(eb, s), at = la.lerp(lb, s);
    eye.lerp(h.p.clone().add(V(-3.6, 1.25 + 0.5 * Math.sin(k * 6), 2.1 - 1.6 * Math.sin(k * 5))), ride * 0.94); at.lerp(h.p.clone().add(V(1.9, 0.1, -0.4)), ride * 0.94);
    this.drift.lerp(this.mouse, 1 - Math.exp(-dt * 2.6));
    if (this.dive > 0) { const d = this.dive * this.dive * (3 - 2 * this.dive); eye.lerp(h.p.clone().add(V(0.75, 0.8, 1.15)), d); at.lerp(h.p.clone().add(V(0.02, 0.78, 0.05)), d); }
    const away = eye.clone().sub(at), calm = 1 - 0.7 * ride; away.applyAxisAngle(V(0, 1, 0), (-this.drift.x * 0.42 + Math.sin(t * 0.21) * 0.05) * calm); away.y += away.length() * (this.drift.y * 0.24 + Math.sin(t * 0.29) * 0.02) * calm; eye.copy(at).add(away);
    const roll = ride * 0.32 * Math.sin(k * Math.PI * 2) + this.drift.x * 0.03; this.cam.up.set(Math.sin(roll), Math.cos(roll), 0); this.cam.fov = lerp(34, 62, ride) + 9 * u.uWarp.value;
    const off = 1 - ride, { w, h: H } = this; this.cam.setViewOffset(w, H, this.narrow ? 0 : -w * 0.17 * off, this.narrow ? H * 0.18 * off : 0, w, H);
    this.cam.position.copy(eye); this.cam.lookAt(at); this.cam.updateMatrixWorld(); u.uCam.value.copy(eye); this.sky.position.copy(eye).multiplyScalar(0.94);
    const rush = eye.clone().sub(this.last).multiplyScalar(this.last.lengthSq() ? 0.075 / Math.max(dt, 0.004) : 0).clampLength(0, 3.4); this.last.copy(eye); u.uRush.value.lerp(rush, 1 - Math.exp(-dt * 8));
    const l = g.position; this.key.position.copy(l).add(V(3.5, 5.5, 7)); this.back.position.copy(l).add(V(-5, 2.5, -4)); this.side.position.copy(l).add(V(5, -2.5, -3)); this.cool.position.copy(l).add(V(-3, 5, 5)); for (const x of [this.key, this.back, this.side, this.cool]) x.target.position.copy(l); this.lamp.position.copy(l).add(V(-0.3, 0.1, -1.1));
    const f = h.p.clone().project(this.cam); this.glass.focus.set(clamp(f.x / 2 + 0.5, 0.2, 0.8), clamp(f.y / 2 + 0.5, 0.2, 0.8)); this.glass.render(this.r, this.scene, this.cam, dt);
  }
}
