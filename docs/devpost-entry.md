# Devpost entry — Reddit's Game of the Day Hackathon

Copy-ready fields for https://redditgameofday2026.devpost.com/. Deadline: Tue Dec 8, 2026, 6:00 pm PT (9:00 pm Ecuador).

## Project name

Snowball Roll Daily

## Elevator pitch (200 characters max)

One shared snowy mountain a day. Steer to grow your snowball, roll up everything from bells to trail kiosks, build a snowman at the bottom and climb your community's leaderboard.

## Links

- App listing: https://developers.reddit.com/apps/snowball-daily
- Test subreddit: https://www.reddit.com/r/snowball_daily_dev
- Demo post: _paste the playable post URL from r/snowball_daily_dev_
- Source: https://github.com/aurelioochoa/snowballroll (README for the Reddit edition: `devvit/README.md`)
- Original game: https://kidtopiaplay.com/games/snowballroll/

## Built with

devvit, reddit, typescript, three.js, webgl, web-audio-api, hono, redis, vite, vitest

## About the project

### Inspiration

Snowball Roll started as a one-minute downhill game on KidtopiaPlay. It always generated its mountain from a seed, so every player could ride the same slope. That made it a natural fit for a daily Reddit thread, where the conversation is about routes and outfits rather than only scores.

### What it does

Every day, each community gets one Snowball Roll Daily post. Everyone who opens it rides the same mountain toward the same bonus goal. You only steer left and right. Powder grows your snowball and ice makes it slide. Anything smaller than your ball sticks to it, from bells and sticks up to carts and trail kiosks once you reach Giant size. Golden rings mark the five costume pieces, a carrot, sticks, a scarf, a hat and buttons, and your snowman is built from what you collected. Signed-in players get a daily leaderboard with their best verified height. Anyone can retry the same slope, practice, and share their snowman in the comments.

### How we built it

The game is TypeScript and Three.js with procedural geometry, so it ships no image or audio files. Sound and music are synthesized with the Web Audio API, and the music adapts to the run. The Reddit edition runs on Devvit Web. An inline preview in the feed opens the full game in expanded mode. A Hono server pins each post to its UTC date, and a scheduler posts the next challenge at midnight UTC. Installing the app posts today's challenge right away. Ranked scores are never trusted from the client. The server replays each run's steering at 60 simulation steps per second and stores the verified height, pieces and Reddit username in Redis. Steering traces are discarded after the replay.

### Challenges we ran into

- Making a fair daily leaderboard meant making the simulation deterministic and cheap enough to replay a full run on the server for every submission.
- Some obstacles stayed solid but stopped rendering late in a run, because Three.js culled them against a stale bounding sphere. A browser regression test now reproduces the old bug before checking the fix.
- Fitting a 3D game into a feed post meant splitting it into a lightweight preview and an expanded game, with touch controls that work in Reddit's mobile app.

### Accomplishments that we're proud of

- A readable result in a single image: your snowman, its height, and the pieces you found.
- Server-verified daily scores without storing players' input traces.
- 118 game tests, 7 server tests and headless browser smoke tests for desktop, phone touch controls, sandboxed iframes and blanked UI strings.

### What we learned

Reddit-native means building around the discussion. The best daily prompt is a decision players want to argue about, like whether to take the line that grows you most or detour for the hat.

### What's next for Snowball Roll Daily

Weekly themed mountains, community-voted bonus goals, and a seasonal snowman gallery made from each day's top results.
