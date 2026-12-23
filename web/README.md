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
