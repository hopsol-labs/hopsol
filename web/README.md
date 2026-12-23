# web

The scroll story at `/` and the deposit app at `/app`. Vite, three.js and React, hosted on Cloudflare Pages.

- `src/site/world.ts`: the space scene. `grasshopper.ts` builds the hopper in code, with no 3D model files.
- `src/site/lens.ts`: the liquid glass that bends the picture under your mouse or finger.
- `src/site/sound.ts`: every sound, made in the browser.
- `src/Money.tsx`: deposit and withdraw.
- `functions`: passes RPC calls on, so visitors never see the key.
- `studio`: films the scene for posts.

It respects reduced motion, lowers its sharpness on slow devices and shows a still picture where 3D is missing.

    bun install && bun run dev

Set `RPC_UPSTREAM` in `.env.local` for your own RPC address. Never put a key in a `VITE_` variable: those are public.

## Phones

Touch screens get the same live scene with simpler materials and plainer words (`src/site/lite.ts`). They open on a picture, `public/first.webp`, and the scene fades in over it once every shader is ready, so nothing is compiled while someone scrolls. The picture is as sharp as the device can draw smoothly: `watch` in `world.ts` lowers it a step only when frames come late.

After changing the opening scene, take the picture again:

    bunx vite --port 5179
    PUPPETEER_FROM=<a folder with puppeteer-core>/x.js node studio/first.mjs

`src/site/lens.ts` holds everything between the scene and the screen. Keep it to one full size pass.
