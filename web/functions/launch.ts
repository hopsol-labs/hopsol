import { join } from "../server/launch";
export const onRequest = (c: { request: Request; env: { LAUNCH?: any } }) => join(c.request, c.env.LAUNCH);
