/** Keeps the X handle or email of someone who wants to know when hopSOL launches. Nothing else about them is stored. */
type Store = { put(key: string, value: string): Promise<void> };
/** `@name` or an email in a tidy form, or null when it is neither. */
export function contact(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const t = text.trim().toLowerCase().replace(/^(https?:\/\/)?(www\.)?(x|twitter)\.com\//, "@").replace(/[/?].*$/, "");
  if (/^@?[a-z0-9_]{1,15}$/.test(t)) return "@" + t.replace("@", "");
  return t.length <= 120 && /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/.test(t) ? t : null;
}
export async function join(request: Request, store: Store | undefined): Promise<Response> {
  const say = (status: number, ok: boolean) => Response.json({ ok }, { status, headers: { "cache-control": "no-store" } });
  if (request.method !== "POST") return say(405, false);
  if (request.headers.get("origin") !== new URL(request.url).origin) return say(403, false);
  if (!store) return say(503, false);
  const text = await request.text(); if (text.length > 400) return say(413, false);
  let q: any; try { q = JSON.parse(text); } catch { return say(400, false); }
  const who = contact(q?.who); if (!who) return say(400, false);
  try { await store.put(who, new Date().toISOString().slice(0, 10)); } catch { return say(503, false); }
  return say(200, true);
}
