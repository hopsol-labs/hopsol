/** A point that is exactly where you are, and a ring that follows it. Only for a real mouse. */
export function cursor() {
  if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return () => {};
  const dot = document.createElement("i"), ring = document.createElement("i"); dot.className = "dot"; ring.className = "ring"; dot.ariaHidden = ring.ariaHidden = "true"; document.body.append(ring, dot);
  let x = 0, y = 0, rx = 0, ry = 0, live = false;
  addEventListener("pointermove", (e) => {
    x = e.clientX; y = e.clientY; if (!live) { live = true; rx = x; ry = y; document.documentElement.classList.add("pointer"); }
    ring.classList.toggle("over", !!(e.target as Element | null)?.closest?.("a, button"));
  }, { passive: true });
  addEventListener("pointerdown", () => ring.classList.add("down")); addEventListener("pointerup", () => ring.classList.remove("down"));
  document.documentElement.addEventListener("pointerleave", () => { live = false; document.documentElement.classList.remove("pointer"); });
  return (dt: number) => { const k = 1 - Math.exp(-dt * 11); rx += (x - rx) * k; ry += (y - ry) * k; dot.style.translate = `${x}px ${y}px`; ring.style.translate = `${rx.toFixed(1)}px ${ry.toFixed(1)}px`; };
}

type Scene = { look(x: number, y: number): void; touch(x: number, y: number, down: boolean): void };
/** Stirs the glass with the mouse or a finger. Touch events, unlike pointer events, keep coming while the page scrolls. */
export function stir(w: Scene, y: (clientY: number) => number) {
  addEventListener("pointermove", (e) => { if (e.pointerType !== "touch") w.look(e.clientX / innerWidth - 0.5, y(e.clientY) - 0.5); }, { passive: true });
  const at = (down: boolean) => (e: TouchEvent) => { const t = e.touches[0]; if (t) w.touch(t.clientX / innerWidth - 0.5, y(t.clientY) - 0.5, down); };
  addEventListener("touchstart", at(true), { passive: true }); addEventListener("touchmove", at(false), { passive: true });
}
