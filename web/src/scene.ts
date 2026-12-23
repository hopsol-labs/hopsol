import { cursor, stir } from "./site/cursor";
import { LITE, firstPicture } from "./site/lite";
import { sound } from "./site/sound";
/** The same living scene as the site's opening, behind the deposit form. It rests while the form is off screen. */
async function start() {
  sound.ready();
  const root = document.documentElement, canvas = document.querySelector<HTMLCanvasElement>("#scene")!;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { root.classList.add("still"); window.hopReady(); return; }
  if (LITE) { root.classList.add("lite"); void firstPicture()?.then(() => window.hopReady()); }
  const follow = cursor(); let last = performance.now(), paint: (dt: number) => void = () => {};
  const frame = (now: number) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; follow(dt); paint(dt); sound.frame(dt, 0, 0); requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  try {
    const { World } = await import("./site/world"), w = await World.open(canvas, canvas.clientWidth, canvas.clientHeight, () => {}); if (LITE) w.shade = 1;
    const fit = () => w.resize(canvas.clientWidth, canvas.clientHeight);
    let width = innerWidth; addEventListener("resize", () => { if (innerWidth !== width || innerWidth > 800) { width = innerWidth; fit(); } }); // phone address bars resize the page while scrolling
    stir(w, (y) => (y + scrollY) / canvas.clientHeight);
    let seen = true, drawn = 0; new IntersectionObserver(([e]) => { seen = e!.isIntersecting; }).observe(canvas);
    paint = (dt) => { if (seen) w.render(0, dt); if (++drawn === 2) { canvas.classList.add("on"); window.hopReady(); } };
  } catch (e) { console.warn("3D is not available, showing a picture.", e); root.classList.add("still"); window.hopReady(); }
}
start();
