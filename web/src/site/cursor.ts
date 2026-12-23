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
