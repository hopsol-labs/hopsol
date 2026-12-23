import * as THREE from "three";
import { THREAD, savedYields } from "../src/yields";
import { World } from "../src/site/world";
/** The site's own 3D world with a film camera: any chapter, any angle, on a clock we control. */
export type V3 = [number, number, number];
export type Lens = { p: number; eye?: V3; aim?: V3; follow?: boolean; ox?: number; oy?: number; fov?: number; coins?: boolean };
export class Stage {
  w: any; W = 0; H = 0; private lens: Lens = { p: 0 };
  constructor(canvas: HTMLCanvasElement, W: number, H: number) {
    this.W = W; this.H = H; const w = (this.w = new World(canvas) as any); w.watch = () => {};
    w.sizes(THREAD.map((x) => savedYields().apy[x.symbol] ?? 0)); w.seat = 0; w.resize(W, H); w.narrow = H >= W; w.build();
    const view = w.view.bind(w), cam = w.cam as THREE.PerspectiveCamera, off = cam.setViewOffset.bind(cam), look = cam.lookAt.bind(cam);
    w.view = (i: number, sit: THREE.Vector3) => {
      const l = this.lens; if (!l.eye) return view(i, sit);
      const h = w.hopper.root.position as THREE.Vector3, c = h.clone().add(new THREE.Vector3(...(l.aim ?? [0, 0, 0]))); return [h.clone().add(new THREE.Vector3(...l.eye)), c];
    };
    cam.setViewOffset = ((a: number, b: number, _x: number, _y: number, c: number, d: number) => { if (this.lens.fov) cam.fov = this.lens.fov; off(a, b, (this.lens.ox ?? 0) * a, (this.lens.oy ?? 0) * b, c, d); }) as any;
    cam.lookAt = ((at: THREE.Vector3) => look(at)) as any;
  }
  /** A cut: forget the old speed and let wings, camera and light settle before the first frame. */
  cut(l: Lens) { this.lens = l; this.w.lastP = l.p; this.w.u.uWarp.value = 0; for (let i = 0; i < 14; i++) { this.w.last.set(0, 0, 0); this.w.render(l.p, 1 / 30); } this.w.lastP = l.p; }
  draw(l: Lens, dt: number) { this.lens = l; this.w.render(l.p, dt); }
  hop(to: number, leap = true) { this.w.sit(to, leap); }
  spots() { return this.w.spots() as { x: number; y: number; drop: number }[]; }
}
