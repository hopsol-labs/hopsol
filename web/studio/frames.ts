import { World } from "../src/site/world";
import { THREAD, savedYields } from "../src/yields";
/** Walks the whole story in small steps and hands out pictures of it. Phones show these instead of running the 3D scene. */
const canvas = document.querySelector<HTMLCanvasElement>("#scene")!, w = new World(canvas), any = w as any, y = savedYields().apy, best = THREAD.map((p) => p.symbol).sort((a, b) => (y[b] ?? 0) - (y[a] ?? 0))[0]!;
w.sizes(THREAD.map((p) => y[p.symbol] ?? 0)); w.sit(THREAD.findIndex((p) => p.symbol === best), false); w.resize(innerWidth, innerHeight);
any.watch = () => {}; // never step down in quality here
any.lens.m.fragmentShader = any.lens.m.fragmentShader.replace(/c \+= \(h3\(vec3\(gl_FragCoord\.xy\*\.71[^;]*;/, ""); any.lens.m.needsUpdate = true; // no film grain: it does not compress
let at = 0; const DT = 1 / 30, breathe = () => new Promise((r) => setTimeout(r));
(window as any).shot = async (p: number, steps: number, quality: number, width = canvas.width) => {
  const from = at; for (let i = 1; i <= steps; i++) { w.render(from + ((p - from) * i) / steps, DT); if (i % 8 === 0) await breathe(); } at = p;
  const c = document.createElement("canvas"); c.width = width; c.height = width * 2; const x = c.getContext("2d")!; x.imageSmoothingQuality = "high"; x.drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL("image/webp", quality); // read in the same task as the drawing, so the picture is still there
};
(window as any).ready = new Promise((r) => setTimeout(r, 2500)); // coin logos
