import { pass } from "../server/rpc";
export const onRequest = (c: { request: Request; env: { RPC_UPSTREAM_DEVNET?: string } }) => pass(c.request, c.env.RPC_UPSTREAM_DEVNET);
