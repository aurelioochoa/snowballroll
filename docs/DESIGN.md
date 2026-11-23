# Snowball Roll — game design

| Field | Value |
|---|---|
| **Pitch** | Roll a tiny snowball down a snowy mountain. It grows with every patch of snow and every pinecone it scoops up, and at the bottom it becomes your snowman. How big can you build it? |
| **Track** | Play |
| **Age band** | 5–10 (catalog: All ages) |
| **Language** | All eight site languages from the first commit: en, es, de, pt, fr, no, ko, zh (§11) |
| **Target scope** | Small |
| **Status** | Approved 2026-11-22 — owner accepted every recommendation in §15: the name Snowball Roll, no failure state, pickups up to fence posts and saplings, the meadow of six in v1, and the game repo first with site wiring as a later step |

---

## 1. The pitch

A snowball the size of an orange sits at the top of a sunny mountain. Push it off and it rolls
downhill by itself. Fresh powder makes it fatter, and anything smaller than the ball sticks to
it with a *pok*: pinecones, twigs, mittens, then logs and sleds, and later a whole fence post.
Things bigger than the ball are bumps. You bounce off with a puff of snow and lose a little.
Halfway down, the log you bounced off is a thing you can scoop up. At the bottom the ball rolls
into a meadow and becomes the base of a snowman, which wears whatever you found on the way: a
carrot nose, stick arms, a scarf and a hat. Then it joins the other snowmen you built.

Lineage in one line: roll-and-grow, the genre where you get bigger by picking things up, joined
to the snowman every kid has built. **Next to its siblings:** Zoomway and Hedgehop end when you
make a mistake. Snowball Roll has no failure state. Every run reaches the bottom and every run
builds a snowman. The only question is how big it gets.

## 2. Track declaration

**Play.** It exercises route reading and steering with momentum, plus a felt sense of relative
size (§7c), and it claims nothing else. The height in metres and the comparison objects on the
results card (§8) are flavour, not a measurement lesson, and the catalog copy must not call it a
maths game.

## 3. First 30 seconds

- **0 s.** No menu. The orange-sized snowball wobbles on a little wooden starting ramp at the top
  of a sparkling slope, with "Snowball Roll" in a glass pill and two pulsing chevrons (‹ ›) at the
  bottom: arrow keycaps on a keyboard device, a thumb icon on touch. Directly ahead is a strip of
  glittering powder.
- **First input** (any key, tap or click): the ball tips off the ramp with a *whump*. Audio
  unlocks, a soft crunch starts, and within two seconds on the powder the ball is visibly fatter.
  The camera eases back a little to keep it the same size on screen, so the world seems to shrink.
  The kid learns "snow makes it grow" before anything else happens.
- **~4 s.** A curved line of pinecones bends to the left. Steering into them plays a rising
  *pok-pok-pok* up a scale, and each one sticks on the ball and rolls round with it.
- **~8 s.** A log lies across half the slope, too big to scoop up. A kid who hits it gets the
  first bump: a soft *pomf*, a burst of snow chunks, a little bounce sideways, and the ball rolls
  on, a little smaller. Nothing else happens.
- **~14 s.** The ball crosses its first size step: a bright chime, a ring of sparkle, and the
  camera pulls back further. A second log lies ahead. This time the ball rolls over it and scoops
  it up with a big *ka-POK*. Bigger means you can pick up more, and nobody had to say it.
- **~20 s.** A carrot glows in a garden patch at the slope's edge. Picking it up flies a carrot
  icon into an empty slot of the **snowman kit** strip at the top of the screen (§4).
- **~26 s.** A snow ramp gives the first airtime, with a *wheee* swirl and a *pomf* landing.
  By 30 s the kid has steered, grown, bumped, scooped something that had been a bump, and found a
  kit piece, and read nothing.

## 4. Core loop

**The verb:** steer left and right down the slope, choosing a line. **The feedback:** the ball
grows smoothly on powder (with a deeper crunch as it gets heavier), pickups *pok* on in a rising
scale and stay visible on the ball, bumps puff snow, and every size step chimes and pulls the
camera back. **The reason to repeat:** the snowman at the bottom. Its height is the whole score,
it stands in the meadow with the snowmen from earlier runs, and the biggest one wears a flag.

Inside a run the choice every second or two is *powder line, pickup or kit piece?* The fattest
powder, the cluster of things you can just now scoop up and the glowing scarf by the fence are
seldom on the same line. One run is about 75 s, so five or six fit in eight minutes: *roll →
grow → step up → scoop what used to block you → reach the meadow → see the snowman → again.*

**Size steps.** Four of them, by ball radius: **Snowball** (to 25 cm), **Big Ball** (to 50 cm),
**Boulder** (to 90 cm) and **Giant** (above). The rule underneath is a single number: anything
whose size is at most half the ball's radius is scooped up, and anything bigger is a bump. So
each step is a moment where a new family of things turns from obstacle into pickup:

| Family | Example things | Scooped from |
|---|---|---|
| Small | pinecones, acorns, twigs, mittens, snow-covered stones | Snowball |
| Medium | logs, buckets, sleds, wooden crates, hay bundles | Big Ball |
| Large | fence posts, benches, snow-covered bushes, small pine saplings | Boulder |
| Always bumps | rocks, big pine trees, the snowbanks at the edges | never |

No animals and no people are on the slope, so nothing alive is ever scooped up (§14).

**The snowman kit.** Five pieces are hidden on every run, one per stretch of the course: a
**carrot** (nose), **two sticks** (arms, one pickup), a **scarf**, a **hat** (one of four styles,
picked at random per run), and **three coal buttons** (one pickup). Kit pieces can be scooped up at
any size and sparkle so they can be seen from far away. Each one fills its slot in the kit strip at
the top of the screen, and the strip is the only HUD during a run apart from pause and mute.

## 5. Progression & session shape

A run is one descent of about 75 s and always ends at the meadow. The shortest satisfying session
is one run and one snowman. **Getting better is the kid's skill only:** no upgrades and no stats,
so the ball on run 50 grows exactly like the ball on run 1. The kid gets better at reading the
course (each run is generated, §B).

**The course** is about 800 m and runs through the same four stretches each time, so it has a
shape the kid can learn: **Pine Wood** (powder, pinecones, twigs, logs), **Garden Gate** (fences,
sleds, buckets, a carrot patch), **Frozen Pond** (icy patches where the ball slides and does not
grow, with snowbanks to grow on around them), and **the Meadow run-out**, a wide gentle finish
where the snowmen stand.

**Persists** (`localStorage`): the biggest snowman (height, kit, hat), the **meadow** of the last
six snowmen (height, kit and hat each, about 30 bytes apiece), and settings. **Quitting mid-run
loses nothing** because nothing was at stake. A hidden tab pauses the run and resumes on return.

## 7. Play track

### 7a. Game feel

**Weight changes with size, and that is the feel of the game.** A small ball is twitchy: lateral
response in about 0.15 s, top sideways speed about 5 m/s. A Giant is heavy and carries its
momentum: about 0.4 s to respond and 3.5 m/s sideways. A Giant also rolls faster downhill (from
about 6 m/s at the start to a 14 m/s cap), so the slope streams by faster just when the ball turns
more slowly. Steering never stops dead. A release eases the ball back to rolling straight.

**Growth is smooth, never stepped.** On powder the ball's radius grows steadily with distance
travelled (snow sticks over a contact patch that grows with the ball), so its volume swells fast:
a new ball doubles in two seconds. Packed snow grows it at a fifth of that rate, ice and airtime
not at all, so the line a kid picks decides how big the snowman gets. Pickups add their own
volume on top. The ball's surface is lumpy, and it rotates with true rolling speed, so the pickups
on it tumble round in a way that reads as rolling. As the ball grows, older pickups sink into the
snow and disappear, which keeps the count of attached objects bounded (§12).

**A bump** costs 8 % of the ball's volume. It throws a burst of snow chunks and bounces the ball
sideways off the obstacle's edge with 30 % of its speed gone, regained over one second, and gives
0.5 s of grace so one obstacle never bumps twice. The camera nudges once, a little. **Snowbanks**
at the edges bounce softly and cost nothing, so there is nothing to fall off.

**Ramps** are optional, always beside a normal route. They give 0.6–1.0 s of airtime, and the ball
cannot steer while airborne, so it lands on whatever line it took off on. **The camera** sits
behind and above, at a distance and height that scale with the radius, so the ball stays about the
same size on screen and the world appears to shrink as it grows.

### 7b. Mastery curve and return reason

On run 1 a kid bumps most logs, misses two kit pieces and builds a snowman about as tall as a door.
By run 10 they hug the powder line, scoop the small things early to reach Big Ball before the
garden, steer round the pond's ice onto the snowbanks, and pick the kit route or the size route on
purpose. They come back for the flag on the biggest snowman, a full kit, and the next hat style.

### 7c. What it exercises

**Route reading and steering with momentum:** looking ahead, choosing between competing lines,
and starting a turn early because a heavy ball turns late. **A felt sense of relative size:** at
every moment the kid judges "is that smaller than me now?", and the answer changes as the run goes
on. That is the whole claim.

## 8. Failure & frustration

**There is no failure state.** Every run reaches the meadow and every run builds a snowman. What
a run can be is smaller than the last one, and the card says why (below). This is deliberate for a
5-year-old, and the reason the game can be calm in a way its siblings cannot.

**The finish.** The ball rolls into the meadow and slows into a gap in the row of snowmen. Over
2.5 s, which any input skips, a middle ball (0.72 of the base) and a head (0.5) pop on top, then
the kit flies on: coal eyes and a smile always (the meadow has pebbles to spare, so no snowman is
ever faceless), and the carrot, stick arms, scarf, hat and buttons if they were found. The things
the ball scooped up on the way stay studded on its base. A robin lands on the hat, if there is
one.

**The results card** (glass panel, wordless): the snowman's height in metres beside a row of
silhouettes for scale (a mailbox, a front door, a house, a tall pine), with a line at the height;
the five kit slots, filled or empty; how many bumps (puff icons); and on a new biggest a flag and
a snow-sparkle burst. **Again** has focus: one tap, Space or Enter puts a fresh snowball on the
starting ramp in under a second (pools reset, no reload). The camera pans across the meadow to the
ramp on the way, so the row of earlier snowmen is seen at every restart.

**Rage-quit valves:** none are needed for failure, so they are about the size target. Even a kid
who never steers rolls down the middle and builds a snowman about 2 m tall (§12 tests it). Kit
pieces are never more than one lane off a sensible route. There is no timer, no "so close!", and
nothing to buy.

**No stuck states:** the slope is always downhill, a minimum forward speed of 3 m/s is enforced,
and a ball pressed against an obstacle slides round its edge. Pause and mute are always on screen
and on keys. A lost WebGL context shows one ↻ that rebuilds the scene with no page refresh.

## 9. Art & audio direction

**Zero asset files.** Three.js primitives with vertex colours, plus a few canvas textures drawn at
boot (snow sparkle, ice sheen, sky gradient). All sound and music is Web Audio synthesis.

**The look:** a bright, glossy winter morning, kin to the site's Frutiger Aero. A deep blue sky
with puffy clouds, snow in white with soft blue shadows and a glitter of sparkles on powder, pines
as stacked rounded cones, and candy-coloured things: a tomato-red hat, a teal scarf, orange
carrots, a yellow sled. **The three surfaces read by brightness and texture as well as colour:**
powder is bright, raised and sparkling; packed snow is smoother, slightly darker and lined with
sled tracks; ice is glossy pale blue with a moving sheen. The ball leaves a trail ribbon in the
snow behind it.

**The ball** is a lumpy sphere (vertex noise on an icosphere) with a soft rim light so it reads
against white snow. It has no face. The face arrives at the bottom with the snowman. **Pickups**
are drawn as one `InstancedMesh` per type, stuck at their contact point and rotating with the ball.

**Sound:** a gentle glockenspiel-and-sleigh-bell loop. The crunch of rolling is filtered noise
whose pitch drops as the ball grows. Pickups play a pentatonic *pok* scale, a bump is a soft
*pomf*, a size step is a chime, airtime is a wind swirl, the kit pieces have their own sparkle,
and the finish has a short music-box flourish. Pause, settings and the results card are DOM glass
panels in the site's idiom, built locally with no CSS shared with the site.

## 10. Controls & input

- **Keyboard:** ← → or A D steer; P or Esc pause; M mute. On the results card, Space or Enter
  means Again. Menus use arrows, Enter/Space and Esc with visible focus, so no mouse is needed.
  Game keys call `preventDefault`, so the frame never scrolls.
- **Touch:** press and hold anywhere: the ball steers towards the side of the screen your thumb is
  on, harder the further from the centre it is. A tap does nothing during a run. The canvas has
  `touch-action: none`, and pause and mute are 56 px corner buttons, excluded from steering.
- **Mouse:** the same as touch, with the button held.
- **Gamepad** (the frame allows it): left stick or d-pad steers, A confirms, Start pauses.
- **Screens:** portrait and landscape with no letterbox. The field of view is solved per aspect so
  the slope's full width always fits.

## 11. Language & text

Eight flat strings tables live in `src/i18n/` (`en.ts` … `zh.ts`), and a Vitest check holds their
keys and `{placeholders}` identical. The language comes from `localStorage['kidtopia:lang']`
(read-only, the contract with the site), then `navigator.languages`, then English. "Snowball Roll"
is not translated. Heights use `Intl.NumberFormat` with the metre unit. **The play screen has no
words**, only the kit strip, icons and numerals. There are about 25 strings in all (pause menu,
settings, the four size steps, the four stretches, icon-button labels), every button has an icon,
and **the game is fully playable with every string blanked**. The system font stack covers Hangul
and Han, so no web font is loaded.

## 12. Technical shape

- **Stack:** TypeScript + Three.js (pinned) + Vite + Vitest, the house choice for real-time 3D
  (Zoomway, Hedgehop, Starhaven). No physics engine: the slope is a height field and the ball is a
  circle in the slope's plane plus a vertical airtime state, so contact is exact arithmetic.
- **Sim and render are separate.** `src/sim/` is pure and deterministic (seeded PRNG per run, a
  fixed 60 Hz step, the steering model, growth, pickup-or-bump, the course generator, scoring) and
  has no DOM or Three.js imports. `src/render/` interpolates it, so a Chromebook at 30 fps plays
  by the same rules as a phone at 60. `src/audio/`, `src/ui/` (DOM overlays), `src/i18n/` and
  `src/save/` sit beside them.
- **Chromebook budget, fixed before content:** one `InstancedMesh` per thing type (on the slope
  and stuck to the ball share the same mesh), pooled for 120 m of course; at most 64 attached
  pickups shown on the ball, with the oldest sinking in first; zero per-frame allocation in hot
  paths; no shadow maps (a blob shadow under the ball and under each tree), one hemisphere and one
  directional light, Lambert with vertex colours, fog; **≤ 40 draw calls, ≤ 80k triangles**.
  Pixel ratio is `min(dpr, 1.5)` times a tier scale, across three tiers stepped by a rolling-FPS
  monitor with hysteresis, as Zoomway does. No tier touches fog, draw distance or anything the kid
  reads the course by. A 4× CPU-throttled headless FPS harness is built first.
- **Invariants:** `base: './'`; no network calls (the vendor scan greps `dist/`, with Three.js's
  inert error URLs on its documented allowlist); `localStorage` only, one versioned key
  `snowballroll:save` (`{ v, best, meadow, muted, music, reducedMotion, gentle }`, with a
  field-by-field fallback that keeps `best` whenever it parses); no routing; the existing
  `/play/[id]` sandbox is enough (WebGL, Web Audio and gamepad, no pointer lock or fullscreen
  API); a `check-licenses.mjs` like Zoomway's (free dependencies, no asset files, no external
  URLs, the byte budget).
- **Byte budget:** ≤ 1.5 MiB, enforced by the build. Expect about 700 KB, mostly Three.js.
- **Repo:** canonical `~/Repos/snowballroll` → `github.com/aurelioochoa/snowballroll` (public),
  PolyForm Noncommercial with a commercial-license note like Zoomway's, copied to
  `games/snowballroll/` with an `UPSTREAM.json`, built by `vendor_snowballroll()` in
  `scripts/vendors/friend-games.sh`, listed in `FIRST_PARTY`, with `public/g/snowballroll/`
  gitignored.
- **Tests.** The key ones are about **size outcomes**, run by bots on the real sim:
  - **Idle bot** (no input) on 200 seeds: reaches the meadow every time, in 50–85 s (60–100 s
    before the 2026-11-23 speed-up, see §16), and builds a snowman of at least 1.8 m.
  - **Greedy bot** (steers for the best powder and pickups it can reach) on 200 seeds: at least
    5 m, and an all-seeing planner reaches 8 m or more on most seeds, so the size steps are all
    reachable and the target has headroom.
  - **Kit reachability:** on every seed each kit piece lies on a route the steering model can
    reach from the route before it, at the slowest and the fastest steering response.
  - Also: growth is monotone on powder and zero on ice and in the air; the half-radius
    pickup-or-bump rule; bump cost and grace; minimum forward speed; no obstacle wall spans the
    full width; determinism per seed; save parsing and migration; strings-table parity.
  - `npm run build` = `tsc --noEmit && vite build && node scripts/check-licenses.mjs`.
    `scripts/smoke.mjs` drives `dist/` in headless Chromium with keys only (first input → steer →
    finish → results → Again), asserting a canvas that is not one flat colour and a clean console.
    The screenshot `prep` pauses at Big Ball in Garden Gate with pickups on the ball, a fence and
    a sled in shot.

## 13. Catalog entry draft

- **genre:** Arcade · **genreColor:** `#ff4081` · **ageRating:** All ages · **license:**
  First-party · **popularity:** 3
- **description:** "Roll a tiny snowball down a snowy mountain and watch it grow! Scoop up
  pinecones, logs and sleds on the way, find a carrot and a hat, and at the bottom your snowball
  becomes a snowman. How big can you build it?"
- **howToPlay:** (1) "The snowball rolls downhill by itself. Steer left and right with the arrow
  keys, or hold your finger on the side you want to go." (2) "Fresh snow makes it bigger, and
  anything smaller than your snowball sticks to it. Bump into something bigger and you lose a
  little snow, so steer round it. Once you've grown, you can scoop it up!" (3) "At the bottom your
  snowball becomes a snowman. Find the carrot, the sticks, the scarf, the hat and the buttons on
  the way down to dress it."
- **controls:** "← → / A D, or hold left or right" steer · "P or Esc" pause · "M" sound on/off.
- **tips:** (1) "Sparkly powder snow makes your snowball grow fastest. Ice makes it slide, but it
  won't grow there." (2) "Pick up lots of small things early. The sooner you're big, the sooner
  logs and sleds stick to you instead of bumping you." (3) "Big snowballs turn slowly, so start
  steering early."
- **genres.json:** an `arcade/snowballroll` pick. The arcade intro is left as it is, as it was for
  Hedgehop, Zoomway, Spindrop and Flingdom: the pick is what names the game on the genre page.

## 14. Out of scope

- **The reference genre's furniture:** no royal father, no space, no picking up animals or people,
  no timer, no city to roll up. The world is a snowy mountain and the goal is a snowman.
- **Failure states:** no lives, no game over, no crevasses or cliffs to fall into, no avalanche
  chasing you (a chaser is a timer in disguise and the wrong kind of tension for this age).
- **Any economy:** pickups buy nothing. No shop, coins, upgrades, dailies, streaks or come-back
  rewards. Hats are found, never bought.
- **Also out:** a free-roaming mountain (v1 is one downhill course), building a snowman by hand,
  multiplayer, leaderboards, shared snowmen, level select, story, seasonal events.

## 15. Open questions

1. **The name.** The November batch uses one coined word (Hedgehop, Zoomway, Spindrop). "Snowball
   Roll" says exactly what it is, which is good for a 5-year-old and for search. **Decided
   2026-11-23:** the player-facing name stays "Snowball Roll"; the project id, repo and site id
   are `snowballroll` (no spaces, no dashes).
2. **No failure state** (§8). I recommend it: the run always ends in a snowman and the score is
   its size. The alternative, a melting meter that ends the run early, adds tension for older kids
   and a bad ending for younger ones. Please confirm.
3. **What can be scooped up.** The draft goes as far as fence posts, benches and pine saplings at
   Boulder size, which is the funny part of the genre. Is that fine, or should pickups stay to
   loose natural things and lost winter clothes?
4. **The meadow of six snowmen** (§5). It is a souvenir with no reward attached. Keep it in v1, or
   ship with only the biggest snowman?
5. **Scope of this build.** I recommend building and verifying the game repo first, then wiring it
   into the site (catalog entry in eight languages, icon, screenshot, accessibility row, deploy)
   as a separate step once you have played it.

---

## Optional sections

**A. Meta-progression & economy: kept, minimal.** The four hat styles (bobble hat, top hat,
flowerpot, earmuffs) are found at random, one per run, and a found style is remembered for the
results card's kit row. Nothing is locked, bought or lost.

**B. Content pipeline: kept, because the size targets depend on it.** The course is assembled
from a chunk library in `src/data/chunks.ts`: typed patches of terrain (powder, packed, ice, ramp)
and things (type, lateral position), tagged with the stretch they belong to and the size step they
are designed for. The generator picks chunks for each stretch in order, places the five kit pieces
one per stretch, and never lays a full-width wall of bumps. The bot tests in §12 run whole
generated courses, so a bad chunk fails `npm test`, never a kid's run.

**C. Save format & migration: deleted.** One small object with a version field and field-by-field
fallback (§12).

**D. Accessibility beyond baseline: kept.** **Reduced motion** follows `prefers-reduced-motion`
(with a toggle in settings) and drops the camera nudge, the sparkle bursts and the trail shimmer.
**Shape, brightness and texture, not colour,** tell the three surfaces and the things apart.
**Sound is never the only cue:** every sound has a visible partner. **Gentle** (a turtle icon in
settings) caps speed at 9 m/s and makes steering respond 30 % faster at every size, for kids with
slower timing or motor control. It shares the normal biggest snowman, because there is no failure
to make it unfair. No move needs holding a key down for long, rapid tapping or precise timing.

## 16. Revision after the owner's playtest (2026-11-23)

The owner played the first build and asked for four things: make it more self-explanatory, a bit
faster, better sound and music, and more particles and sound effects.

- **Faster (§7a).** Downhill speed 8.5 → 17 m/s (was 7 → 14), minimum 3.5 m/s, Gentle capped at
  10.5 m/s. Sideways speed (6 → 4.3 m/s) and response (0.133 → 0.36 s, from 0.15 → 0.4) rose
  with it, so the same lines stay reachable. Growth is per metre, so the size targets did not move; a run now takes
  50–85 s and the first size step comes at 8–13.5 s (bots.test.ts). The camera widens a little
  at speed.
- **Self-explanatory.** The start screen now has a how-to card: four pictures with one short line
  each (snow grows you, blue rings can be scooped, five kit pieces in gold rings, the snowball
  becomes a snowman), how to steer for keys or touch, and a big "Let's roll!" button; any key or
  a tap anywhere still starts. On the slope, a **blue ring** lies under everything the ball can
  scoop up right now and a **gold ring** under each kit piece, so when the ball grows a step the
  logs, then the posts, light up: "bigger means you can pick up more" is now visible. Kit pieces
  turn, bob and give off rising sparkles. Two chevrons coach steering until the kid has steered
  for half a second. The HUD has a size gauge (four balls for the four steps, a bar to the next,
  and the snowman's height so far), and toasts name each size step, each kit piece (the hat by its
  style) and each part of the course. This amends §11: the play screen shows those names, but
  every one has an icon and the game still plays with every string blanked.
- **Particles.** A shader-drawn particle pool (soft flakes, four-point glints, confetti), recycled
  through a ring cursor: snow spray behind the ball (more on powder, glints on ice, a spray to the
  outside on hard turns), puffs and glints on pickups, a star fountain for kit pieces, tumbling
  snow chunks on bumps, a ring of light and confetti on size steps, splashes on landing and on the
  banks, falling snow around the camera, twinkling powder glitter, puffs as the snowman assembles,
  and confetti fountains when it is done (more for a new best).
- **Sound and music (§9).** A 16-bar tune at 116 BPM on FM glockenspiel bells, triangle bass,
  warm pads, sleigh-bell shaker and jingles, through a generated reverb and a compressor, still on
  C major pentatonic only. It gains a soft kick at Big Ball, a snap at Boulder and a sparkle
  arpeggio at Giant, and ducks under the finish. New and reworked effects: a start whump, a
  pitched *pok* (and a big *ka-POK* for things that used to be bumps), a magic run for kit pieces,
  a *pomf* bump, a rising chime run for size steps, a slide-whistle *wheee* on take-off, landing
  thuds, bank swishes, a chime for each new part of the course, a sound for every step of the
  snowman assembly, a fanfare for a new best and button clicks. The rolling crunch pulses once per
  turn of the ball, a low rumble grows with a big ball and wind rises with speed.
- **Menus by keyboard (§10), found in the accessibility pass.** ArrowDown in the pause menu stuck
  on Settings, because it tried to focus a button inside the closed settings panel; it now skips
  buttons that are not shown and wraps. The settings toggles were buttons reading only "On" or
  "Off"; each is now a switch named by its row ("Gentle mode, switch, off"), and opening the
  settings puts focus on the first one, Back returns it to Settings. The results card's gear
  opened the settings inside the hidden pause menu, so it did nothing visible; the one settings
  panel now opens in whichever card asked for it, and Escape closes it there. Cards taller than
  the screen scroll instead of clipping, and the kit strip and gauge hide behind the pause menu.
  The smoke test walks all of this with keys and failed on the old menu code.
