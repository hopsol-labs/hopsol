import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
// Local runs send /rpc and /rpc-devnet to the addresses in .env.local. Online, the functions folder does it. The keys never reach the browser.
const keys = loadEnv("", process.cwd(), "RPC_");
const to = (address: string) => { const up = new URL(address); return { target: up.origin, changeOrigin: true, rewrite: () => up.pathname + up.search, configure: (p: any) => p.on("proxyReq", (r: any) => r.removeHeader("origin")) }; };
const proxy = { "/rpc-devnet": to(keys.RPC_UPSTREAM_DEVNET || "https://api.devnet.solana.com"), "/rpc": to(keys.RPC_UPSTREAM || "https://api.mainnet-beta.solana.com") };
export default defineConfig({
  plugins: [react(), {
    // The same loading screen on both pages, inside the HTML so it shows before anything else has arrived.
    name: "loading", transformIndexHtml: (html) => html.replace("<body>", `<body>\n${readFileSync("loading.html", "utf8").replace("/icon.svg", `data:image/svg+xml;base64,${readFileSync("public/icon.svg", "base64")}`)}`),
  }, {
    // `/app` without the slash should open the app in local runs too; static hosts do this on their own.
    name: "app-path",
    configureServer: (s) => { s.middlewares.use((q, _r, next) => { if (q.url === "/app") q.url = "/app/"; next(); }); },
    configurePreviewServer: (s) => { s.middlewares.use((q, _r, next) => { if (q.url === "/app") q.url = "/app/"; next(); }); },
  }],
  define: { global: "globalThis", "process.env": {} },
  resolve: { alias: { buffer: "buffer/" }, dedupe: ["react", "react-dom", "@solana/web3.js", "buffer"] },
  server: { fs: { allow: [".."] }, proxy }, preview: { proxy },
  build: { chunkSizeWarningLimit: 1200, rollupOptions: { input: { site: "index.html", app: "app/index.html" } } },
});
