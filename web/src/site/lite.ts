/** Decided once per visit: touch screens and narrow windows get simpler words and a lighter build of the same scene. */
export const LITE = matchMedia("(pointer: coarse)").matches || innerWidth <= 800;
/** The picture behind the scene while it is being prepared, on upright phones. Null where there is none, see #scene in the styles. */
export const firstPicture = () => { if (!LITE || !matchMedia("(max-width: 800px) and (max-aspect-ratio: 7/10)").matches) return null; const i = new Image(); i.src = "/first.webp"; return i.decode().catch(() => {}); };
