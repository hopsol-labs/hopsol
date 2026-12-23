import * as THREE from "three";

/**
 * The grasshopper from the painting, sculpted as a full 3D body. All numbers below are read off the painting
 * (x right, y down, z towards the viewer, in painting pixels), so proportions and pose stay true to it.
 */
type P = [x: number, y: number, z: number];
type Ring = [x: number, y: number, z: number, across: number, deep?: number];
const S = 0.003;
export const at = ([x, y, z]: P) => new THREE.Vector3((165 + (x - 200) * 0.84 - 300) * S, (546 - 62 - (y - 70) * 0.832) * S, z * 0.84 * S);
const U = 0.84 * S;

let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bump = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));

/** A skin stretched over rings. `shape` pushes the surface in and out: v runs along the part, a around it. */
function loft(rings: Ring[], along: number, around: number, shape: (v: number, a: number) => number = () => 1) {
  const curve = new THREE.CatmullRomCurve3(rings.map((r) => at([r[0], r[1], r[2]])), false, "centripetal");
  const size = new THREE.CatmullRomCurve3(rings.map((r, i) => new THREE.Vector3(r[3], r[4] ?? r[3], i)));
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], Z = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= along; i++) {
    const v = i / along, c = curve.getPoint(v), t = curve.getTangent(v), s = size.getPoint(v);
    const n = new THREE.Vector3().crossVectors(t, Z).normalize(), b = new THREE.Vector3().crossVectors(n, t);
    for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI * 2, k = shape(v, a) * U;
      const q = c.clone().addScaledVector(n, Math.cos(a) * Math.max(0.05, s.x) * k).addScaledVector(b, Math.sin(a) * Math.max(0.05, s.y) * k);
      pos.push(q.x, q.y, q.z); uv.push(j / around, v);
      if (i < along && j < around) { const o = i * (around + 1) + j; idx.push(o, o + around + 1, o + 1, o + 1, o + around + 1, o + around + 2); }
    }
  }
  return solid(pos, uv, idx, along, around);
}
function solid(pos: number[], uv: number[], idx: number[], along: number, around: number, closed = true) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  if (closed) { // no visible seam where the skin meets itself
    const n = g.attributes.normal!, w = around + 1;
    for (let i = 0; i <= along; i++) { const a = new THREE.Vector3().fromBufferAttribute(n, i * w).add(new THREE.Vector3().fromBufferAttribute(n, i * w + around)).normalize(); n.setXYZ(i * w, a.x, a.y, a.z); n.setXYZ(i * w + around, a.x, a.y, a.z); }
  }
  return g;
}

// ---- painted skins ----
type Ctx = CanvasRenderingContext2D;
function canvas(w: number, h: number, draw: (c: Ctx, w: number, h: number) => void, colour = true) {
  const el = document.createElement("canvas"); el.width = w; el.height = h; draw(el.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(el); t.flipY = false; t.anisotropy = 8; t.wrapS = THREE.RepeatWrapping; if (colour) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function speckle(c: Ctx, w: number, h: number, n: number, colours: string[], lo: number, hi: number, alpha: number) {
  for (let i = 0; i < n; i++) { c.globalAlpha = alpha * (0.3 + rnd() * 0.7); c.fillStyle = colours[Math.floor(rnd() * colours.length)]!; const r = lo + (hi - lo) * rnd() ** 3; c.beginPath(); c.ellipse(rnd() * w, rnd() * h, r, r * (0.6 + rnd()), rnd() * 3, 0, 7); c.fill(); }
  c.globalAlpha = 1;
}
const grain = () => canvas(512, 512, (c, w, h) => { c.fillStyle = "#808080"; c.fillRect(0, 0, w, h); speckle(c, w, h, 9000, ["#555", "#aaa", "#666", "#bbb"], 0.6, 3.4, 0.5); }, false);

const SEGMENTS = 8;
function bellySkin(colour: boolean) {
  return canvas(1024, 1024, (c, w, h) => {
    c.fillStyle = colour ? "#c98f38" : "#8c8c8c"; c.fillRect(0, 0, w, h);
    if (colour) { // dark back on both sides of the seam, pale belly in the middle
      const g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, "rgba(58,32,12,.95)"); g.addColorStop(0.16, "rgba(74,40,14,.9)"); g.addColorStop(0.27, "rgba(150,92,34,.35)"); g.addColorStop(0.4, "rgba(240,196,116,.35)"); g.addColorStop(0.62, "rgba(214,150,62,0)"); g.addColorStop(0.85, "rgba(98,58,20,.75)"); g.addColorStop(1, "rgba(58,32,12,.95)");
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      speckle(c, w, h, 380, ["#6d3f14", "#8d5a20", "#efc678"], 10, 54, 0.15); speckle(c, w, h, 6500, ["#6d3f14", "#7d4c18", "#f3cd82", "#3c200a"], 1, 6, 0.42);
    }
    for (let i = 1; i <= SEGMENTS; i++) {
      const y = (i / SEGMENTS) * h, g = c.createLinearGradient(0, y - h / SEGMENTS, 0, y);
      g.addColorStop(0, colour ? "rgba(255,226,160,.35)" : "rgba(200,200,200,.4)"); g.addColorStop(0.5, "rgba(120,70,20,0)"); g.addColorStop(0.86, colour ? "rgba(112,64,20,.62)" : "rgba(150,150,150,.3)"); g.addColorStop(1, colour ? "rgba(40,20,8,.95)" : "rgba(20,20,20,1)");
      c.fillStyle = g; c.fillRect(0, y - h / SEGMENTS, w, h / SEGMENTS);
    }
    if (!colour) speckle(c, w, h, 9000, ["#666", "#aaa"], 0.6, 2.4, 0.5);
  }, colour);
}
function chestSkin(colour: boolean) {
  return canvas(1024, 1024, (c, w, h) => {
    c.fillStyle = colour ? "#bd924f" : "#909090"; c.fillRect(0, 0, w, h);
    if (colour) { const g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, "rgba(82,48,18,.9)"); g.addColorStop(0.17, "rgba(140,92,40,.4)"); g.addColorStop(0.3, "rgba(255,236,190,.35)"); g.addColorStop(0.6, "rgba(180,120,54,.25)"); g.addColorStop(1, "rgba(82,48,18,.9)"); c.fillStyle = g; c.fillRect(0, 0, w, h); speckle(c, w, h, 420, ["#6b4118", "#8a5a26", "#e2c184"], 10, 60, 0.13); speckle(c, w, h, 5200, ["#6b4018", "#8f5f28", "#f1d79c", "#43260c"], 1, 6, 0.36); const e = c.createLinearGradient(0, 0, 0, h); e.addColorStop(0, "rgba(36,18,6,.9)"); e.addColorStop(0.2, "rgba(60,32,10,.3)"); e.addColorStop(0.32, "rgba(60,32,10,0)"); e.addColorStop(0.7, "rgba(60,32,10,0)"); e.addColorStop(0.9, "rgba(40,20,8,.6)"); c.fillStyle = e; c.fillRect(0, 0, w, h); }
    c.strokeStyle = colour ? "rgba(58,32,12,.85)" : "#1a1a1a"; c.lineCap = "round"; // plates of the chest
    const line = (width: number, pts: number[][]) => { c.lineWidth = width; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x! * w, y! * h) : c.moveTo(x! * w, y! * h))); c.stroke(); };
    line(7, [[0.08, 0.3], [0.2, 0.33], [0.29, 0.29], [0.38, 0.34], [0.5, 0.31]]); line(7, [[0.08, 0.62], [0.2, 0.6], [0.3, 0.66], [0.4, 0.6], [0.5, 0.63]]);
    line(5, [[0.29, 0.02], [0.28, 0.29]]); line(5, [[0.24, 0.33], [0.3, 0.48], [0.29, 0.65]]); line(5, [[0.4, 0.34], [0.36, 0.48], [0.39, 0.6]]); line(4, [[0.12, 0.32], [0.16, 0.6]]); line(5, [[0.3, 0.66], [0.31, 0.98]]);
    if (!colour) speckle(c, w, h, 9000, ["#666", "#b0b0b0"], 0.6, 2.8, 0.5);
  }, colour);
}
/** Long veins with irregular cells between them, like the painted wing. */
function wingSkin(kind: "colour" | "bump", tone: [string, string]) {
  const keep = seed; seed = 77;
  const t = canvas(512, 2048, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w * 0.4, h);
    if (kind === "colour") { g.addColorStop(0, "#8a5320"); g.addColorStop(0.12, tone[0]); g.addColorStop(0.5, tone[0]); g.addColorStop(1, tone[1]); } else { g.addColorStop(0, "#777"); g.addColorStop(1, "#777"); }
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    if (kind === "colour") { speckle(c, w, h, 1400, ["#6f4118", "#a5662a", "#f6c680"], 3, 26, 0.16); speckle(c, w, h, 90, ["#3c200b"], 10, 46, 0.42); }
    const dark = kind === "colour" ? "#3b2210" : "#fff", N = 9, x = (i: number, y: number) => w * (i / N + 0.02 * Math.sin(y * 5 + i * 1.7) * (i > 0 && i < N ? 1 : 0));
    for (let i = 0; i < N; i++) for (let y = 0; y < 1; y += 0.007 + rnd() * 0.013) { // cross veins and slightly different cells
      if (kind === "colour") { c.globalAlpha = 0.16 * rnd(); c.fillStyle = rnd() > 0.5 ? "#ffe0a0" : "#6b3b12"; c.fillRect(x(i, y) , y * h, w / N, h * 0.013); }
      c.globalAlpha = kind === "colour" ? 0.75 : 0.8; c.strokeStyle = dark; c.lineWidth = 2.2; c.beginPath(); c.moveTo(x(i, y), y * h); c.lineTo(x(i + 1, y), (y + (rnd() - 0.5) * 0.006) * h); c.stroke();
    }
    c.globalAlpha = 1;
    for (let i = 0; i <= N; i++) { c.strokeStyle = dark; c.lineWidth = i % 3 === 0 ? 7 : 4; c.beginPath(); for (let y = 0; y <= 1.001; y += 0.02) c.lineTo(x(i, y), y * h); c.stroke(); }
  }, kind === "colour");
  seed = keep; return t;
}
function legSkin(colour: boolean, chevrons: boolean) {
  return canvas(512, 1024, (c, w, h) => {
    c.fillStyle = colour ? "#b3843f" : "#808080"; c.fillRect(0, 0, w, h);
    if (colour) { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "rgba(92,52,18,.8)"); g.addColorStop(0.18, "rgba(236,204,140,.35)"); g.addColorStop(0.5, "rgba(140,86,34,.3)"); g.addColorStop(0.7, "rgba(236,204,140,.25)"); g.addColorStop(0.93, "rgba(84,46,16,.85)"); g.addColorStop(1, "rgba(48,26,10,.95)"); c.fillStyle = g; c.fillRect(0, 0, w, h); for (const m of [0, 0.5, 1]) { const e = c.createLinearGradient((m - 0.13) * w, 0, (m + 0.13) * w, 0); e.addColorStop(0, "rgba(84,46,16,0)"); e.addColorStop(0.5, "rgba(84,46,16,.6)"); e.addColorStop(1, "rgba(84,46,16,0)"); c.fillStyle = e; c.fillRect(0, 0, w, h); } speckle(c, w, h, 2600, ["#5b3411", "#7d4c1b", "#f5dca4", "#38200c"], 1, 8, 0.42); }
    if (chevrons) { // the herringbone muscles of the jumping leg
      c.strokeStyle = colour ? "rgba(84,48,18,.6)" : "#262626"; c.lineWidth = colour ? 5 : 9;
      for (const m of [0.25, 0.75]) { for (let y = 0.02; y < 0.74; y += 0.036) { c.beginPath(); c.moveTo((m - 0.15) * w, y * h); c.lineTo(m * w, (y + 0.05) * h); c.lineTo((m + 0.15) * w, y * h); c.stroke(); } c.beginPath(); c.moveTo(m * w, 0.02 * h); c.lineTo(m * w, 0.8 * h); c.stroke(); }
    }
    if (!colour) speckle(c, w, h, 5000, ["#5c5c5c", "#aaa"], 0.6, 2.4, 0.5);
  }, colour);
}
function eyeSkin() {
  return canvas(512, 512, (c, w, h) => { c.fillStyle = "#1a0d06"; c.fillRect(0, 0, w, h); for (let i = 0; i < 26; i++) { c.fillStyle = i % 2 ? "rgba(96,52,20,.55)" : "rgba(20,8,3,.6)"; c.fillRect((i / 26) * w, 0, w / 34, h); } });
}
function facets() {
  return canvas(512, 512, (c, w, h) => { c.fillStyle = "#333"; c.fillRect(0, 0, w, h); for (let y = 0, r = 0; y < h; y += 5, r++) for (let x = r % 2 ? 3 : 0; x < w; x += 6) { c.fillStyle = "#ddd"; c.beginPath(); c.arc(x, y, 2.3, 0, 7); c.fill(); } }, false);
}

export function grasshopper(light = false, ember: (m: THREE.Material) => void = () => {}) {
  const k = light ? 0.6 : 1, n = (x: number) => Math.round(x * k), rough = grain();
  const skin = (o: THREE.MeshPhysicalMaterialParameters) => { const m = new THREE.MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.38, sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color("#ffc873"), envMapIntensity: 1.2, ...o, ...(light ? { clearcoat: 0, sheen: 0 } : {}) }); ember(m); return m; };
  const leg = skin({ map: legSkin(true, false), bumpMap: legSkin(false, false), bumpScale: 0.7 }), thigh = skin({ map: legSkin(true, true), bumpMap: legSkin(false, true), bumpScale: 2.2 });
  const horn = skin({ color: "#3a200e", roughness: 0.38, clearcoat: 0.6 }), shield = skin({ vertexColors: true, bumpMap: rough, bumpScale: 1.6, roughness: 0.55 }), face = skin({ vertexColors: true, bumpMap: rough, bumpScale: 0.7, roughness: 0.42, clearcoat: 0.5 });
  const whisker = skin({ color: "#b5742f", roughness: 0.4 });
  const root = new THREE.Group(), where = new Map<THREE.Object3D, THREE.Vector3>([[root, new THREE.Vector3()]]);
  const joint = (parent: THREE.Object3D, p: P) => { const g = new THREE.Group(), w = at(p); g.position.copy(w).sub(where.get(parent)!); where.set(g, w); parent.add(g); return g; };
  const add = (to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material) => { const o = where.get(to)!; g.translate(-o.x, -o.y, -o.z); const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; to.add(mesh); return mesh; };
  const ball = (to: THREE.Object3D, p: P, r: P, m: THREE.Material, turn = 0, d = 28) => { const g = new THREE.SphereGeometry(1, d, d); g.scale(r[0] * U, r[1] * U, r[2] * U); g.rotateZ(turn); const w = at(p); g.translate(w.x, w.y, w.z); return add(to, g, m); };

  // belly: eight overlapping rings
  const belly = joint(root, [365, 690, -105]);
  add(belly, loft([[352, 640, -112, 30, 34], [366, 690, -110, 55, 58], [392, 765, -104, 64, 63], [424, 850, -94, 69, 66], [455, 925, -84, 62, 59], [481, 985, -76, 48, 46], [500, 1036, -70, 31, 30], [507, 1060, -68, 12, 12]], n(200), n(72),
    (v, a) => { const s = (v * SEGMENTS) % 1; return 1 + 0.05 * Math.sqrt(s) - 0.055 * smooth(0.93, 1, s) - 0.025 - 0.05 * bump(a, Math.PI * 0.5, 0.28) * (1 - v); }), skin({ map: bellySkin(true), bumpMap: bellySkin(false), bumpScale: 2.4 }));
  ball(belly, [489, 1062, -62], [13, 27, 15], horn, 0.12); ball(belly, [515, 1056, -66], [12, 25, 14], horn, -0.05); ball(belly, [503, 1050, -84], [20, 22, 16], horn);

  // chest
  add(root, loft([[340, 395, -92, 34, 36], [338, 440, -98, 56, 56], [337, 505, -104, 66, 64], [337, 585, -108, 71, 66], [343, 660, -110, 66, 62], [354, 715, -110, 50, 50], [362, 745, -110, 20, 24]], n(130), n(80),
    (v, a) => 1 + 0.03 * Math.sin(v * 19) * Math.sin(a) - 0.07 * bump(v, 0.32, 0.018) - 0.07 * bump(v, 0.63, 0.018) + 0.03 * bump(a, Math.PI * 0.5, 0.5)), skin({ map: chestSkin(true), bumpMap: chestSkin(false), bumpScale: 2.2 }));

  // neck shield: a saddle over the back
  const saddle = loft([[300, 352, -118, 34, 46], [288, 380, -120, 54, 66], [280, 425, -122, 58, 74], [280, 470, -124, 54, 72], [284, 500, -126, 38, 58], [290, 515, -128, 10, 20]], n(90), n(80), (v, a) => 1 + 0.07 * bump(Math.min(a, 6.283 - a), 0, 0.12) - 0.035 * bump(v, 0.42, 0.02) - 0.035 * bump(v, 0.62, 0.02));
  tint(saddle, (p) => new THREE.Color("#8a5a1c").lerp(new THREE.Color("#3f260d"), smooth(-0.02, 0.22, noise(p.x * 14, p.y * 14 + p.z * 9) * 0.3 + (0.27 - Math.abs(p.y - at([0, 425, 0]).y)) * 0.25)).lerp(new THREE.Color("#c08a3a"), 0.55 * bump(p.y, at([0, 505, 0]).y, 0.05)));
  add(root, saddle, shield);

  // head
  const head = joint(root, [325, 400, -85]), c0 = at([322, 346, -80]), g = new THREE.SphereGeometry(1, n(170), n(140)), pos = g.attributes.position!, front = new THREE.Vector3(0.88, 0, 0.47), side = new THREE.Vector3(-0.47, 0, 0.88);
  const cols = new Float32Array(pos.count * 3), col = new THREE.Color(), q = new THREE.Vector3(), mix = (hex: string, k2: number) => col.lerp(new THREE.Color(hex), Math.min(1, Math.max(0, k2)));
  for (let i = 0; i < pos.count; i++) {
    q.fromBufferAttribute(pos, i).normalize();
    const f = q.dot(front), s = q.dot(side), y = q.y, low = smooth(0.15, -0.95, y), as = Math.abs(s), ahead = smooth(0.05, 0.5, f);
    const ridge = bump(as, 0.17, 0.035) * ahead * smooth(-0.75, -0.4, y) + 0.7 * bump(as, 0.6, 0.04) * smooth(-0.1, 0.3, f) * smooth(0.15, -0.15, y), valley = bump(s, 0, 0.09) * ahead * smooth(-0.6, -0.3, y);
    const suture = bump(as - 0.52 - 0.1 * y, 0, 0.018) * smooth(-0.1, 0.2, f) * smooth(0.1, -0.1, y) + bump(y + 0.66, 0, 0.022) * smooth(0.25, 0.45, f) * smooth(0.6, 0.45, as) + 0.8 * bump(f + 0.12 + 0.2 * y, 0, 0.02) * smooth(0.05, -0.2, y);
    const push = 1 + 0.03 * ridge - 0.02 * valley - 0.024 * suture;
    // a long wedge: the face slopes down and forward and narrows at the mouth
    const F = (f * (68 - 14 * low) + 30 * low - 7 * smooth(0.3, 1, y)) * push, W = s * (57 - 17 * low) * push, H = y * (66 + 17 * low) * push;
    pos.setXYZ(i, c0.x + (front.x * F + side.x * W) * U, c0.y + H * U, c0.z + (front.z * F + side.z * W) * U);
    const blot = noise(q.x * 11 + 3, q.y * 9 + q.z * 8);
    col.set("#bd7a24"); mix("#d3a75f", 0.8 * smooth(0.1, -0.7, y)); mix("#9a5a1c", 0.65 * smooth(0.45, 1, y)); mix("#6a3c14", 0.75 * blot * blot); mix("#54300f", 0.35 * noise(q.x * 31, q.y * 27 + q.z * 22) ** 3);
    mix("#4a2810", 0.8 * bump(as - 0.74 + 0.22 * low, 0, 0.1) * smooth(0.25, 0, y) * smooth(-0.35, 0, f)); mix("#5e3512", 0.55 * valley); mix("#f3d391", 0.6 * ridge); mix("#241206", 0.8 * suture); mix("#5b3413", 0.5 * smooth(-0.35, -0.8, f));
    if (rnd() < 0.08) mix("#3c210c", 0.45);
    col.toArray(cols, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(cols, 3)); g.computeVertexNormals(); add(head, g, face);
  const eye = new THREE.MeshPhysicalMaterial({ map: eyeSkin(), bumpMap: facets(), bumpScale: 0.15, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 2.2, emissive: new THREE.Color("#ff9a2e"), emissiveIntensity: 1.6 });
  const socket = skin({ color: "#c98d35" });
  ball(head, [277, 335, -46], [23, 33, 25], socket, 0.35); ball(head, [274, 334, -38], [19, 28, 24], eye, 0.35, 40);
  ball(head, [368, 318, -118], [21, 30, 24], socket, -0.2); ball(head, [371, 317, -121], [18, 27, 23], eye, -0.2, 40);
  // mouth: upper lip, jaws, feelers
  const jaw = skin({ color: "#3e170a", roughness: 0.28, clearcoat: 0.7 }), lip = skin({ color: "#b98644", bumpMap: rough, bumpScale: 1 });
  ball(head, [373, 418, -56], [19, 17, 17], lip, 0.3); ball(head, [362, 428, -50], [13, 15, 14], jaw, 0.4); ball(head, [380, 430, -64], [12, 14, 14], jaw, 0.1); ball(head, [358, 430, -72], [22, 12, 20], lip, 0.2);
  for (const r of [[[360, 430, -48, 4], [366, 444, -38, 4.4], [382, 452, -32, 3.6], [388, 464, -32, 3.8], [388, 469, -32, 1]], [[384, 428, -58, 4], [396, 440, -50, 4.2], [399, 456, -48, 3.6], [394, 466, -46, 3.4], [393, 470, -46, 1]], [[346, 432, -52, 3.6], [343, 446, -44, 3.8], [353, 457, -40, 3.2], [355, 462, -40, 1]]] as Ring[][]) add(head, loft(r, 30, 12, (v) => 1 + 0.22 * Math.abs(Math.sin(v * 9.4))), leg);
  const feelers = ([[[297, 296, -52, 5.4], [289, 268, -46, 4], [270, 200, -34, 3.2], [246, 138, -26, 2.8], [222, 84, -20, 2.6], [220, 80, -20, 0.6]], [[366, 300, -66, 5.4], [370, 262, -58, 4], [382, 205, -46, 3.2], [418, 134, -36, 2.8], [460, 70, -30, 2.6], [462, 67, -30, 0.6]]] as Ring[][]).map((r) => { const j = joint(head, [r[0]![0], r[0]![1], r[0]![2]]); add(j, loft(r, n(170), 10, (v) => 0.86 + 0.24 * Math.abs(Math.sin(v * Math.PI * 24))), whisker); ball(j, [r[0]![0], r[0]![1], r[0]![2]], [7.5, 9, 7.5], lip); return j; });

  // wings: thin, curved, veined
  const wing = (edge: (v: number) => [l: number, r: number, y: number], z: (u: number, v: number) => number, tone: [string, string]) => {
    const A = n(140), W = n(26), p: number[] = [], uv: number[] = [], id: number[] = [];
    for (let i = 0; i <= A; i++) for (let j = 0; j <= W; j++) { const v = i / A, u = j / W, [l, r, y] = edge(v), w = at([l + (r - l) * u, y, z(u, v)]); p.push(w.x, w.y, w.z); uv.push(u, v); if (i < A && j < W) { const o = i * (W + 1) + j; id.push(o, o + W + 1, o + 1, o + 1, o + W + 1, o + W + 2); } }
    return add(root, solid(p, uv, id, A, W, false), skin({ map: wingSkin("colour", tone), bumpMap: wingSkin("bump", tone), bumpScale: 1.5, roughness: 0.42, clearcoat: 0.45, side: THREE.DoubleSide, emissive: new THREE.Color("#c9751f"), emissiveMap: wingSkin("colour", tone), emissiveIntensity: 0.07 }));
  };
  const tip = (v: number) => Math.sqrt(Math.max(0, 1 - Math.max(0, (v - 0.86) / 0.14) ** 2)), base = (v: number) => smooth(-0.05, 0.12, v);
  wing((v) => { const c = 236 - 14 * v, h = (13 + 25 * base(v)) * (1 - 0.34 * v) * tip(v); return [c - h, c + h, 468 + 910 * v]; }, (u, v) => -150 + 42 * Math.sin(u * Math.PI * 0.86) * (1 - 0.35 * v) + 18 * v, ["#dc8f42", "#a98352"]);
  wing((v) => { const c = 282 + 34 * Math.sin(v * Math.PI * 0.8) - 14 * v, h = (12 + 36 * base(v)) * (1 + 0.2 * Math.sin(v * 3)) * (1 - 0.42 * v) * tip(v); return [c - h, c + h, 500 + 866 * v]; }, (u, v) => -176 + 34 * Math.sin(u * Math.PI) + 30 * v, ["#a9794a", "#8d7150"]);

  // legs
  const spines: { a: THREE.Vector3; d: THREE.Vector3; l: number; to: THREE.Object3D }[] = [];
  const limb = (to: THREE.Object3D, r: Ring[], m = leg, shape?: (v: number, a: number) => number) => add(to, loft(r, n(r.length * 14), n(26), shape), m);
  const claw = (to: THREE.Object3D, p: P, dir: number, down = 1) => { for (const s of [-1, 1]) add(to, loft([[p[0], p[1], p[2], 4.4], [p[0] + 9 * dir, p[1] - 5 * down + s * 3, p[2] + 7 + s * 5, 3.4], [p[0] + 17 * dir, p[1] + 1 * down + s * 4, p[2] + 6 + s * 8, 2.2], [p[0] + 20 * dir, p[1] + 9 * down + s * 4, p[2] + s * 9, 0.4]], 20, 10), horn); ball(to, [p[0] + 5 * dir, p[1], p[2] + 3], [6, 5, 6], horn); };
  const thorns = (to: THREE.Object3D, a: P, b: P, side: number, count: number, size: number) => { const A = at(a), B = at(b), T = B.clone().sub(A).normalize(), N = new THREE.Vector3(-T.y, T.x, 0).multiplyScalar(side); for (let i = 0; i < count; i++) for (const z of [-1, 1]) spines.push({ a: A.clone().lerp(B, (i + 0.5 + z * 0.12) / count).add(new THREE.Vector3(N.x * 5 * U, N.y * 5 * U, z * 4 * U)), d: N.clone().multiplyScalar(0.8).addScaledVector(T, 0.45).add(new THREE.Vector3(0, 0, z * 0.4)).normalize(), l: size * U * (0.8 + rnd() * 0.4), to }); };

  // hind legs, folded to spring
  const hipR = joint(root, [388, 668, -98]), kneeR = joint(hipR, [764, 797, -34]);
  limb(hipR, [[380, 664, -100, 14], [404, 668, -96, 27, 20], [470, 690, -86, 31, 21], [560, 722, -70, 23, 16], [650, 758, -54, 14, 12], [715, 785, -42, 11, 11], [748, 797, -36, 15, 14], [768, 799, -34, 14, 13], [778, 797, -34, 4]], thigh, (_v, a) => 1 + 0.05 * Math.cos(a * 4));
  limb(kneeR, [[768, 800, -34, 11], [772, 772, -32, 9.5], [768, 700, -28, 8], [752, 590, -18, 7.4], [733, 482, 6, 7.6], [728, 456, 14, 8.6], [726, 448, 16, 3]]);
  limb(kneeR, [[728, 456, 16, 6], [723, 438, 26, 5.4], [728, 424, 34, 5], [744, 415, 36, 4.4], [750, 414, 36, 2]], leg, (v) => 1 + 0.16 * Math.abs(Math.sin(v * 9.4))); claw(kneeR, [748, 414, 35], 1);
  thorns(kneeR, [770, 745, -30], [733, 480, 6], -1, 11, 17);
  const hipL = joint(root, [305, 705, -52]), kneeL = joint(hipL, [321, 1086, -14]);
  limb(hipL, [[312, 688, -62, 12], [303, 716, -52, 25, 21], [297, 785, -40, 31, 22], [301, 880, -28, 23, 17], [309, 985, -18, 14, 12], [314, 1050, -14, 11, 11], [320, 1080, -13, 15, 14], [326, 1097, -13, 13, 12], [328, 1106, -13, 4]], thigh, (_v, a) => 1 + 0.05 * Math.cos(a * 4));
  limb(kneeL, [[324, 1094, -12, 11], [337, 1072, -10, 9.5], [346, 990, -8, 8], [349, 880, -10, 7.4], [347, 770, -18, 7.6], [345, 736, -22, 8.6], [345, 726, -22, 3]]);
  limb(kneeL, [[345, 738, -20, 6], [344, 716, -8, 5.4], [343, 698, 12, 5], [348, 682, 30, 4.4], [352, 676, 33, 2]], leg, (v) => 1 + 0.16 * Math.abs(Math.sin(v * 9.4))); claw(kneeL, [350, 678, 32], 1);
  thorns(kneeL, [343, 1040, -10], [347, 765, -18], -1, 11, 16);
  // four small legs holding on
  const coxa = skin({ color: "#9b6a30", bumpMap: rough, bumpScale: 1.4 });
  const small = (hip: P, thighPts: Ring[], knee: P, shinPts: Ring[], foot: Ring[], dir: number) => {
    const h = joint(root, hip), kn = joint(h, knee); ball(h, hip, [14, 12, 12], coxa, 0.4);
    limb(h, thighPts, leg, (v) => 1 + 0.25 * bump(v, 0.35, 0.3)); ball(h, knee, [8.4, 7.6, 7.6], horn); ball(kn, [foot[0]![0], foot[0]![1], foot[0]![2]], [5.8, 5.8, 5.8], horn); limb(kn, shinPts); limb(kn, foot, leg, (v) => 1 + 0.16 * Math.abs(Math.sin(v * 9.4)));
    const e = foot.at(-1)!; claw(kn, [e[0], e[1], e[2]], dir); const s0 = shinPts[0]!, s1 = shinPts.at(-1)!; thorns(kn, [s0[0], s0[1], s0[2]], [s1[0], s1[1], s1[2]], dir > 0 ? 1 : -1, 5, 8); return [h, kn] as const;
  };
  const little = [
    small([392, 512, -78], [[388, 516, -80, 11], [430, 478, -56, 11], [472, 434, -36, 8], [487, 422, -30, 8]], [488, 422, -30], [[488, 422, -30, 7], [512, 448, -14, 5.6], [528, 490, 10, 5], [533, 516, 26, 5]], [[533, 514, 26, 5], [536, 528, 35, 4.8], [545, 540, 40, 4.4], [554, 546, 40, 3.6]], 1),
    small([396, 578, -78], [[390, 574, -80, 11], [440, 598, -62, 11], [500, 634, -46, 8], [524, 648, -40, 8]], [526, 649, -40], [[526, 649, -40, 7], [545, 624, -20, 5.6], [566, 580, 8, 5], [577, 556, 26, 5]], [[577, 558, 26, 5], [582, 544, 36, 4.8], [592, 530, 41, 4.4], [601, 524, 40, 3.6]], 1),
    small([356, 528, -50], [[358, 534, -52, 12], [347, 500, -28, 12], [337, 455, -10, 9], [335, 438, -6, 8]], [335, 436, -6], [[335, 436, -6, 7], [352, 466, 8, 5.6], [390, 524, 24, 5], [412, 556, 32, 5]], [[411, 554, 32, 5], [420, 570, 39, 4.8], [432, 584, 43, 4.4], [442, 590, 42, 3.6]], 1),
    small([345, 590, -48], [[350, 588, -50, 12], [310, 582, -32, 12], [250, 574, -22, 9], [220, 574, -20, 8]], [217, 575, -20], [[217, 575, -20, 7], [232, 596, -6, 5.6], [262, 636, 18, 5], [278, 662, 30, 5]], [[277, 660, 30, 5], [284, 674, 38, 4.8], [294, 688, 42, 4.4], [303, 693, 41, 3.6]], 1),
  ];
  // thorns and fine hair, drawn together per moving part
  for (const part of new Set(spines.map((s) => s.to))) hairs(part, spines.filter((s) => s.to === part).map((s) => ({ ...s, w: s.l * 0.16 })), horn);
  const fuzz: { a: THREE.Vector3; d: THREE.Vector3; l: number; w: number }[] = [];
  root.updateMatrixWorld(true);
  for (const o of [root.children[1] as THREE.Mesh, head.children[0] as THREE.Mesh]) { const p = o.geometry.attributes.position!, m = o.geometry.attributes.normal!; for (let i = 0; i < n(o.parent === head ? 130 : 420); i++) { const j = Math.floor(rnd() * p.count); fuzz.push({ a: new THREE.Vector3().fromBufferAttribute(p, j).applyMatrix4(o.matrixWorld), d: new THREE.Vector3().fromBufferAttribute(m, j).add(new THREE.Vector3(0, -0.6, 0)).normalize(), l: (3 + rnd() * 7) * U, w: 0.42 * U }); } }
  hairs(root, fuzz, skin({ color: "#f3dba6" }), false);

  function hairs(part: THREE.Object3D, list: { a: THREE.Vector3; d: THREE.Vector3; l: number; w: number }[], m: THREE.Material, shadow = true) {
    const cone = new THREE.ConeGeometry(1, 1, 6); cone.translate(0, 0.5, 0);
    const mesh = new THREE.InstancedMesh(cone, m, list.length), o = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0), w = where.get(part)!;
    list.forEach((s, i) => { o.position.copy(s.a).sub(w); o.quaternion.setFromUnitVectors(up, s.d); o.scale.set(s.w, s.l, s.w); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); }); mesh.castShadow = shadow; mesh.receiveShadow = true; part.add(mesh);
  }
  return {
    root, head, headAt: where.get(head)!,
    /** t is time, air is 0 on the vine and 1 at the top of a leap. */
    pose(t: number, air: number) {
      const kick = smooth(0.12, 0.75, air), breath = Math.sin(t * 1.9);
      belly.scale.set(1 + 0.012 * breath, 1 + 0.006 * breath, 1 + 0.02 * breath); belly.rotation.z = -0.05 * kick + 0.006 * breath;
      feelers.forEach((f, i) => { f.rotation.z = Math.sin(t * (1.1 + i * 0.35) + i * 2) * 0.06 + Math.sin(t * 3.7 + i) * 0.012 - 0.3 * kick * (i ? 0.4 : 1); f.rotation.x = Math.sin(t * 0.8 + i * 1.4) * 0.08; });
      head.rotation.z = Math.sin(t * 0.43) * 0.018; head.rotation.y = Math.sin(t * 0.31) * 0.04;
      hipR.rotation.z = -0.82 * kick; kneeR.rotation.z = -1.95 * kick; hipL.rotation.z = 0.1 * kick; kneeL.rotation.z = -2.75 * kick;
      little.forEach(([h, kn], i) => { h.rotation.z = [-0.25, -0.35, 0.12, 0.3][i]! * kick; kn.rotation.z = [-0.55, 0.5, -0.35, 0.55][i]! * kick; });
    },
  };
}
function noise(x: number, y: number) { return (Math.sin(x * 1.7 + 3 * Math.sin(y * 0.9)) + Math.sin(y * 2.3 + 2 * Math.sin(x * 1.3 + 1)) + 2) / 4; }
function tint(g: THREE.BufferGeometry, f: (p: THREE.Vector3) => THREE.Color) {
  const p = g.attributes.position!, c = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) f(v.fromBufferAttribute(p, i)).toArray(c, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
}
