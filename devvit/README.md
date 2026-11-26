# Snowball Roll Daily

Snowball Roll Daily is a one-minute downhill game built for Reddit. Everyone opening a daily post starts on the same mountain. Steer through fresh powder to grow, pick up gear for your snowman, and take your height to the daily leaderboard. Each day changes the route, light, and bonus goal.

## Play

1. Open a Snowball Roll Daily post and choose **Play the daily run**.
2. Hold either side of the screen, or use the left and right arrow keys, to steer. Snow grows your ball, ice carries you across the slope without adding snow, and objects bigger than your ball knock a little snow off.
3. Blue rings mark objects you can scoop up, coral rings mark bumps, and golden rings mark the five costume pieces. The biggest snowballs can even roll up carts and trail kiosks. The current goal is shown before the run.
4. Your snowman appears at the bottom. Try the same slope again, practice, or share your result using Reddit’s share sheet. To compare routes or outfits in the post discussion, paste your shared result as a comment.

Signed-in Reddit players can appear on the leaderboard under their Reddit usernames. Each player keeps their best height per day. Finding more pieces breaks a height tie. Guests can play and read the leaderboard. The normal daily physics are shared by everyone. Practice and the assisted controls give players another way to explore the mountain.

## Built during the hackathon

This entry adapts the studio’s original [Snowball Roll on KidtopiaPlay](https://kidtopiaplay.com/games/snowballroll/). The Reddit build adds a daily mountain and goal, a persistent daily ranking, shared results, an Interactive Post preview, and scheduled community challenges. The update also improves the game's 3D lighting, scenery, snow effects, sound design, and play options. The original procedural geometry and Web Audio synthesis remain native to the game.

The server generates the post’s course from its UTC date and replays steering at 60 simulation steps per second. Redis stores each player’s best verified result in that community. It stores the score, collected pieces, and the Reddit username needed to display the ranking. Steering traces are used to verify scores and are discarded once the request finishes. Sharing requires a player action.

## Build and test

From the Snowball Roll repository root on Node 22.20 or newer:

```sh
npm ci
npm --prefix devvit ci
npm --prefix devvit test
npm --prefix devvit run build
```

The build writes the inline preview and expanded game to `dist/client` and the CommonJS backend to `dist/server`. The integration tests verify that dates are pinned to posts, replay scores are authoritative, personal bests survive weaker attempts, and the moderator action and scheduler share the same daily post.

## Create the contest demo

Sign into the entrant’s Reddit account in the Devvit CLI, then upload the app privately from `devvit/`.

```sh
cd devvit
npx devvit login
npm run upload
```

Use the returned test subreddit, or install the uploaded app on a public subreddit you moderate with fewer than 200 members. Installing or upgrading the app posts today’s challenge right away, and the scheduler creates the next day’s challenge at midnight UTC. From the subreddit menu, **Create today's Snowball Roll challenge** opens the existing post, or creates one if it is missing. For the demo link, open that post from a logged-out browser and verify that the inline preview opens the expanded game. Play and save a run while signed in, then open the same post on a phone and test the touch controls.

The Devpost entry uses the app listing URL, the test subreddit URL, and the actual playable post URL. It includes this README and a short English description. The private upload is sufficient for the hackathon and can remain private during judging.

## Devpost description

Snowball Roll Daily gives Reddit one snowy mountain to race down every day. Steer left and right through fresh powder and scoop up everything you can, from little bells to entire trail kiosks. Detours can earn a scarf or a ridiculous hat for the snowman you build at the bottom. Try a new line, climb the community leaderboard, and share your result in the daily thread. The course and target change together each day, and the server verifies ranked scores by replaying each run. This is a substantially updated Reddit edition of KidtopiaPlay’s original Snowball Roll.

## License

The game is original source-available work. License terms are in [LICENSE.md](../LICENSE.md) and [COMMERCIAL-LICENSE.md](../COMMERCIAL-LICENSE.md). The game’s third-party notices are in [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md). This wrapper also uses Devvit’s SDK (BSD-3-Clause) and Hono (MIT).
