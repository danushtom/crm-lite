# The clips on the website

Short films of the real app in use. `scenes.mjs` says what happens in each, and `studio.mjs` records
it and draws the pointer, the clicks and the zooms. Film them again when the app looks different.

You need `ffmpeg` and Chrome or Edge, but no database and no AI: `stand-in.mjs` plays the server, with
made-up people and example answers. Never film real customers.

```bash
node apps/site/clips/stand-in.mjs     # first terminal, answers on port 54399

cd apps/web                           # second terminal
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 NEXT_PUBLIC_API_URL=http://127.0.0.1:54399
export NEXT_PUBLIC_SUPABASE_ANON_KEY=local-stand-in
npx next build && npx next start -p 3100

pnpm --filter site clips              # third terminal: all of them, or name some
```

What the AI says in the clips was written by hand, so the pages call it an example. The films end up
in `public/clips`, each with its first picture beside it. Restart the stand-in for a second take.
