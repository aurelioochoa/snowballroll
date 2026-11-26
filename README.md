# Snowball Roll

Roll a tiny snowball down a snowy mountain. It grows with every patch of snow and every
pinecone it scoops up, and at the bottom it becomes your snowman. How big can you build it?

A first-party game for [KidtopiaPlay](https://kidtopiaplay.com), ages 5–10. The approved
design is [docs/DESIGN.md](docs/DESIGN.md).

## Snowball Roll Daily

The daily run gives everyone the same course for each UTC date. Its light and bonus goal rotate.
Retry it as often as you like, earn a badge for meeting the target, keep a local streak, and share
your snowman's height and gear. Free roll generates a fresh slope and supports Gentle mode.

The [Reddit edition](devvit/README.md) adds scheduled interactive posts, a community leaderboard,
and Reddit's share sheet. Players choose whether to post a score. The server checks the result by
replaying the steering inputs through the same fixed-step simulation.

## How it plays

- The start screen shows how to play in four pictures; any key, a tap or **Let's roll!** starts.
- The snowball rolls downhill by itself. **← → / A D**, or press and hold on the side of the
  screen you want to go to, steers it. Gamepad: left stick or d-pad.
- **Sparkly powder** grows it fast, the **groomed track** down the middle grows it slowly, and
  **ice** not at all. Anything up to half the ball's size sticks to it; bigger things are
  bumps that cost a little snow. Four size steps (Snowball, Big Ball, Boulder, Giant) turn
  logs, then fence posts and saplings, from bumps into pickups. Look for bells and ornaments near
  the woods, boots and lanterns farther down, and carts and trail kiosks for a Giant. A **blue
  ring** marks objects you can scoop up. **Coral rings** mark bumps. Collected objects stay visible
  on the rolling ball as it grows, and the result card counts them separately from the costume.
- Five **snowman kit** pieces (in **gold rings**, with rising sparkles) hide on every course: carrot, sticks, scarf, a hat (one of four
  styles) and buttons. There is no game over: every run ends in the meadow, where the
  snowball becomes a snowman wearing what you found, beside the last six you built.
- **P / Esc** pause, **M** mute. Settings include separate music and effects levels, visual effects
  quality, less motion, and Gentle mode for Free roll. You can open them from the launch screen,
  during a pause, or after a run.

Eight languages (en, es, de, pt, fr, no, ko, zh), chosen from the site's
`localStorage['kidtopia:lang']`, then the browser. The play screen names size steps, kit pieces and course parts in short toasts, each with an icon; it still plays with every string blanked (`?blank=1`).

## Commands

```bash
npm ci
npm run dev        # http://localhost:5197 — also /demo.html (renderer demo: ?t=20, ?view=snowman, ?view=gallery)
npm test           # Vitest: sim, course, bots on 200 courses, i18n, save, audio
npm run build      # tsc + vite build + license / zero-asset / no-URL / byte-budget gates
npm run smoke      # after a build: plays dist/ headlessly with keys and touch, in the site's iframe sandbox
npm run smoke:obstacles # checks that obstacles still render late in the run and correct rings appear
```

## Layout

```
src/sim/      deterministic simulation (no DOM, no Three.js): ball, run, course generator, bots
src/daily.ts UTC challenge rules and authoritative replay
src/data/     the chunk library the course is built from (the authored opening is INTRO)
src/render/   Three.js renderer: terrain, forest, things, ball, snowman, effects, camera
src/ui/       DOM overlays and input; src/main.ts is the fixed-step game loop
src/audio/    Web Audio synthesis; src/i18n/ eight strings tables; src/save/ localStorage
devvit/       Reddit client and server, with a separate build
```

Zero asset files: every mesh is built from Three.js primitives, every icon is inline SVG,
every sound is synthesized. Nothing is fetched from the network.

## License

PolyForm Noncommercial 1.0.0; see [LICENSE.md](LICENSE.md) and
[COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md).
