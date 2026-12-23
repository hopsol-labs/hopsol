/** Passes the app's Solana requests on to our RPC provider, so its key stays on the server. */
const ALLOWED = new Set(["getAccountInfo", "getMultipleAccounts", "getBalance", "getEpochInfo", "getLatestBlockhash", "getBlockHeight", "getSignatureStatuses", "simulateTransaction", "sendTransaction"]);
const no = (status: number, message: string) => Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message } }, { status });
export async function pass(request: Request, upstream: string | undefined): Promise<Response> {
  if (request.method !== "POST") return no(405, "POST only");
  if (request.headers.get("origin") !== new URL(request.url).origin) return no(403, "Only for the hopSOL app");
  if (!upstream) return no(503, "RPC is not set up");
  const text = await request.text(); if (text.length > 20_000) return no(413, "Too large");
  let q: any; try { q = JSON.parse(text); } catch { return no(400, "Not JSON"); }
  if (!q || typeof q !== "object" || !ALLOWED.has(q.method)) return no(403, "Method not allowed");
  const body = JSON.stringify({ jsonrpc: "2.0", id: q.id ?? null, method: q.method, params: q.params ?? [] });
  try {
    const r = await fetch(upstream, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(20_000) });
    return new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch { return no(502, "Solana did not answer"); }
}
