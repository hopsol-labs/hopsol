# web

The scroll story at `/` and the deposit app at `/app`. Vite, three.js and React, hosted on Cloudflare Pages.

- `src/site/world.ts`: the space scene. `grasshopper.ts` builds the hopper in code, with no 3D model files.
- `src/site/lens.ts`: the liquid glass that bends the picture under your mouse or finger.
- `src/site/sound.ts`: every sound, made in the browser.
- `src/Money.tsx`: deposit and withdraw.
- `functions`: passes RPC calls on, so visitors never see the key.
- `studio`: films the scene for posts.

It respects reduced motion, steps down on slow devices and shows a still picture where 3D is missing.

    bun install && bun run dev

Set `RPC_UPSTREAM` in `.env.local` for your own RPC address. Never put a key in a `VITE_` variable: those are public.

## Phones

Touch screens and narrow windows don't run the 3D scene. They show 81 pictures taken from it, picked by scroll position, with one small shader for the glass effect (`src/site/film.ts`). Nothing is drawn while nothing moves. After changing the scene, take the pictures again:

    bunx vite --port 5179
    PUPPETEER_FROM=<a folder with puppeteer-core>/x.js node studio/frames.mjs
