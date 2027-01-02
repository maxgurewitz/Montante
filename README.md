# Montante

[Play Montante](https://montante.maxgurewitz.com/) · [Open the QA fixture picker](https://montante.maxgurewitz.com/qa/)

A dark-fantasy survival game with a pulled-back, oblique third-person camera built with TypeScript, Three.js and pnpm. An armored swordsman wields a two-handed montante against horned beasts under a changing sky.

The year has four seasons of five waves each, and the fall of a boss ends one. The world’s seed says in which one a run begins, so a quarter of all runs begin in each. In spring both grasses are in flower, in mixed drifts after the fields of the Sierra Nevada, and a sword slam throws up the petals of the flowers under it. Summer is the land as it is laid out. Autumn is copper and olive, with golden, thinner crowns and more haze. In winter the ground is under snow. The change spreads over the land from the fallen boss while the time of day stays as it was. The seasons change what you see and hear, never the rules. `?seed=180` begins in spring, `?seed=4003` in summer, `?seed=4000` in autumn and `?seed=4002` in winter.

Choose **Encyclopedia** on the title screen or in the pause menu to read about items, moves and enemies, each with a short recording. Keys and a mouse, or the two sticks and Leap, are drawn over it, whichever you are using, and you can switch between them. Enemies, and items that only have to be worn, show no controls. A link can lead to one entry: [the Gale gloves](https://montante.maxgurewitz.com/?entry=gale-gloves).

Choose **Co-op** on the title screen to fight beside a friend, somebody else who is looking for a partner, or an AI companion. A friend only has to open the link that you send them. [Playing with somebody else](#playing-with-somebody-else) says more.

After death, choose **Play again?** to watch the blood fade overnight. The landscape changes around the clearing where the sword fell. At dawn the fighter walks back, reclaims the sword and meets the reward giver. If the next run begins in another season, that one spreads out from the sword overnight. Choose an item to begin wave one at full health. For a repeatable landscape, add `?seed=7189` to the game URL.

Your run is saved in the browser every few seconds, and whenever you pause or leave. If you reload or close the page, it opens again at that very moment, stopped until you choose **Continue**. After an update of the game, or if that copy can't be used, the run continues from the start of the wave instead. Dying or starting a new game clears the save.

The Ford, Montante’s orchestral score, follows the action from the title screen through combat, healing, boss encounters and death. If your browser blocks autoplay, tap the title screen or select **Play music** to hear the opening. Adjust **Music volume** independently of effects in **Settings**.

[Listen to The Ford](https://montante.maxgurewitz.com/music/the-ford/) · [Orchestral score and rendering notes](tools/score/)

## Play locally

Use Node.js 22.12 or later and pnpm 10.

```sh
pnpm install
pnpm dev
```

Open the URL printed by Vite. On a phone connected to the same Wi-Fi, use the network URL and turn the phone to landscape. WebGL 2 is required. To type-check and bundle the game, run `pnpm build`. Use `pnpm preview` to serve the bundle.

### Replaying the motion study

Run `pnpm study:wheel game-take.json` to replay the fixed QA inputs and export the final body and prop transforms at 30 fps. The tool starts its own local server and uses installed Chrome. Set `CHROME_PATH` to choose another Chromium executable. To compare that capture with the tracked reference using the Game Motion Study skill, use the following command.

```sh
python3 ~/.codex/skills/game-motion-study/scripts/compare_tracks.py \
  tools/studies/wheel-footwork.json game-take.json -o comparison.svg --poses 0 136 273
```

The source and game takes share an opening shoe anchor, a standing-height scale and an elapsed timebase. The performances have independent timing. The source supplies tracked body and foot positions. The game export also includes the hands, elbows and prop.

`tools/studies/composed-rule-1.json` tracks the composed rule of the montante as [Ton Puey Figueiredo performs it](docs/motion-studies/composed-rule-1-sword.png): 19 points of the sword and body over the six advancing cuts. It holds positions only, no footage. `python tools/plot_motion_paths.py tools/studies/composed-rule-1.json docs/motion-studies` draws each point's path with its frame numbers (it needs `numpy` and `matplotlib`).

### Playing the game from a script

`tools/qa/game.mjs` opens the real game in headless Chromium, replaces its clock and plays it with ordinary key presses and mouse clicks. It works without a graphics card. `node tools/qa/checkpoint.mjs` plays into wave two, reloads the page in the middle of the fight and checks that the run goes on from there. `tools/qa/coop.mjs` plays a shared run with the AI companion, `tools/qa/coop.mjs shots 5 5` starts one at a boss, `tools/qa/falls.mjs both` checks falling, reviving and restarting, `tools/qa/coop-checkpoint.mjs` continues a saved run with the companion, and `tools/qa/title.mjs` goes back and forth between that and a run alone. Each takes a folder for screenshots. Set `CHROME_PATH` to choose another Chromium executable.

`tools/qa/online-run.mjs 5 5` starts a room server and lets two browsers fight wave five together, then checks that both hold exactly the same game and that no enemy appeared on either screen. The third argument sets the network delay in milliseconds, and the fourth loses one packet in so many. `tools/qa/online-lobby.mjs` tries codes, links and strangers. `tools/qa/online-drops.mjs` cuts connections, reloads pages and restarts the server. `tools/qa/online-back.mjs` takes the run from one browser and checks that the other one brings it back. `tools/qa/online-falls.mjs` loses a run and starts another. They need the room server's program, which `ROOMS_SERVER` names, and `TRANSPORT=websocket` runs them over WebSockets.

`tools/qa/render-profile.mjs 6` plays from wave six and lists shaders that are first drawn after loading, and the longest frames. `tools/qa/render-kills.mjs` measures a blow that kills four enemies at once. [docs/rendering-performance.md](docs/rendering-performance.md) explains how to use them to find and remove stutter.

### Playing with somebody else

Two browsers play through a small room server, which lives in a private repository. [docs/online-design.md](docs/online-design.md) explains how it all fits together. A build that knows no server offers only the AI companion. Playing alone never calls the server.

**Co-op** on the title leads to the clearing. A run of your own stays behind the title meanwhile. The clearing is the waiting room, and it asks one question at a time (`src/ux`, `src/coopView.ts`). **Invite a friend** makes a link, which leads your friend straight there. The same link stands beside it as a QR code (`src/scanCode.ts`), for the phone of somebody next to you, and there is a five-letter code for someone who can't open links. **Find a partner** pairs you with whoever else is looking.

The server knows your browser again, so a link to a room leads you back to your own place, also after a reload. Invites don't run out: a link to a room that the server has forgotten opens it again. Two tabs of one browser are one player, so to try both sides alone, use another browser or a private window.

A ring of the fairy's light marks your partner's place. They walk to it by themselves. Once one of you has pressed **Ready** half the ring is lit. When both have, it closes and the run begins (`src/rules/gathering.ts`). On a computer you can wait in another tab: a chime and the tab's title say when somebody comes. **Back** and Escape always go back one step.

If a connection drops, or a player leaves the run, the fighter stands translucent and safe while the other plays on. Returning within a minute resumes in the same spot. After that, the player rejoins when the next wave begins. **Go back to your run** in the clearing does that. Your browser remembers one such run, and asks before you give it up for another. The browsers keep the game, so a run outlives a restart of the server. Online games never pause. After you have both fallen, you stand in the clearing together again, and the next run begins once both are ready.

Which server the page uses is decided when it is built. [The publishing workflow](.github/workflows/pages.yml) names the one that the published game and its QA page use. The variables `ROOMS_URL` and `ROOMS_TRANSPORT` in the repository's settings can name another.

| Build variable | Meaning | Default |
| --- | --- | --- |
| `VITE_ROOMS_URL` | The room server, such as `https://rooms.example` | None, so no online play |
| `VITE_ROOMS_TRANSPORT` | `webtransport` or `websocket`. The server has to use the same | `webtransport` |

| Transport | For | Against |
| --- | --- | --- |
| `webtransport`, over UDP | A lost packet holds up nothing else, which matters most on mobile networks | Needs a recent Chrome, Edge, Firefox or Safari (26.4 on iPhone), a network that lets UDP through, and a server that takes it |
| `websocket`, over TCP | Works in every browser, on nearly every network and with cheap hosts | After a lost packet everything waits for it, so a poor connection stutters more |

A link can lead the QA page to another server: `?fixture=co-op&server=name.example:443&transport=websocket`. For a WebTransport server that signed its own certificate, `&cert=` gives the fingerprint. The clearing shows which server a link leads to. Only open links from people you trust, as whoever runs the server sees your address and could spoil your game. The main game ignores such links.

### Speaking to your partner (a trial)

The plan is that a player can speak, and the partner sees the words over the fighter's head and hears them as babble. So far there is only [a page that tries it out](https://montante.maxgurewitz.com/qa/hearing) on a player's own device (`hearing.html`): how fast it listens, what the microphone does to the sound of the game, and whether the game's own babble is taken for words.

```ts
// src/hearing: the player's voice never leaves the device
microphone -> ear(worker) -> { k: "heard", text: "Behind you." }    // one thread, beside the game
play(voiceFrom(takes)("Behind you.", "partner"))                     // src/babble.mjs, the fairy's tongue
```

The ear is [Moonshine](https://github.com/moonshine-ai/moonshine)'s smallest English model that listens along, under the MIT licence. It is about 60 MB with its engine, in files of their own that no page fetches before its player asks for it. A build gets them from their makers once, and checks them against the hashes in `tools/hearing.mjs`. The engine needs memory that threads share, so the page has to be [cross-origin isolated](https://developer.mozilla.org/docs/Web/API/Window/crossOriginIsolated) (`public/_headers`).

### How the game is put together

There is one game state and one set of rules. The same state and the same inputs always give the same next state, bit for bit, on any machine.

```ts
// src/rules: no screen, no sound, no clock, no Math.random
advance(inputs)                    // one tick of 1/60 s, on the game that was entered

// The state lies in columns, all in one block. A game is a copy of that block
const Health = component("Health", group({ left: num(), most: num() }), bodies)
Health.left[e] -= damage
game.enter(); game.save(); game.load(bytes); game.copy(other); game.hash()

// Alone (src/session.ts)
every(tick) { advance([input]); draw() }                         // never needs a server

// Together, in each browser: two copies of the game
every(tick)      { send(input); advance(predicted, [mine, guess(partner)]); draw() }
on(news)         { advance(verified, news.inputs)                // what the room says counted
                   if (guess was wrong) { predicted.copy(verified); replay to now } }
every(60 ticks)  { send(verified.hash()) }                       // on a mismatch: the host's copy
every(5 seconds) { storage.keep(verified) }                      // to come back to

// The room, on the server. It knows no rules and has no copy of the game
every(tick)      { send(both, whatever arrived, or the last movement again) }
```

[How the rules hold and change a game](docs/data-layout.md) explains the columns, the order of a tick, and the skeletons.

The room only decides which inputs count in each tick. Both browsers work out the same game from that. A browser shows the player's own moves at once by playing ahead, and puts itself right when the partner did something else. Someone who joins or returns takes the game from their partner's browser, or from their own if nobody else is there. Only inputs cross the line, a few kB a second.

Four things keep the copies identical. Rules must follow them:

- `src/rules/stableMath.ts` replaces the functions of `Math` that browsers round differently. It has to be imported first.
- Dice belong to an entity: `roll(entity)`.
- Everything that matters from one tick to the next lives in a component. A skeleton holds nothing between ticks. `src/view` can read the state, but never writes it.
- Sights and sounds are cues: `fx.landed(who, travel)`. A cue from a guess can be taken back. Kills, waves and checkpoints wait until the room has confirmed them.

### The screens around the game

The title, menus, settings, encyclopedia, clearing, invites and saved runs are one state machine in `src/ux`, and the game runs on it. `pnpm verify` goes through every order of events that a player, a partner, the server or a bad connection can bring about, and checks that no run is lost, no screen says something untrue, and nobody is ever stuck. It uses [tla-ts](https://github.com/aidenybai/tla-ts) on the same files that the game loads. [How the machine works, what is promised and what the checks have found](docs/ux-state-machine.md).

The title comes into focus from a blurred picture of its land. Each season has one, so the page has to know the season before it shows anything: a few lines in its head (`src/opening.ts`, which the build writes there) draw the seed of a new run, or look up how far the waiting one has come. The game then takes the same seed. A friend's invitation and the fixtures begin with a picture of no season. `node tools/bake_loading.mjs` takes the four again, which is worth doing when the land has changed its colors.

The settings, the pause, the defeat and the encyclopedia are pages of one book printed about 1620. It is a real book in three dimensions, lit by a candle that follows the pointer: the type is pressed into the paper, its ink is uneven, the leaves turn, and the recordings play on the page as they were filmed. Its leaves sound like those of real books (`foley.ts`). The browser still lays its pages out and hears every click and key (`src/book/type.ts` reads the words from there, `paper.ts` prints them, `folio.ts` binds and lights them). Without WebGL it stays flat. The title page is a copperplate: the fighter and the Cyclops stand in its niches, and the other three bosses sit on top. The main menu, a run for two and whatever stands over the fight have plain lettering that is easier to read. Every kind of page has a family of ornaments of its own, such as knots for the settings or thistles for the enemies, and what stands beside the name of a wave goes with the season. The rules are in `src/book/book.css`, the pictures are drawn by `tools/book`, and the books it follows are in `docs/reference` ([bindings, title page and spread](docs/reference/old-book-binding-title-and-spread.png), [bindings, emblem and plate](docs/reference/old-book-bindings-emblem-and-plate.png)).

### Baked models

The code in `src` carves every creature, garment, tree and gift. That takes seconds, so a build does it once and packs the finished shapes for the loading screen to download. [The publishing workflow](.github/workflows/pages.yml) has a step for it and keeps them until a source changes. Nothing baked is checked in.

Each animal and each boss has a pack of its own, and the fighter and the rest of the world have one each. The name of a file says what kind it is and holds a hash of what is in it, and nothing else. `public/_headers` lets browsers keep such files for a year, so a release only costs a returning player the packs that have changed. They keep a "not found" just as long, which somebody gets who comes in the middle of an upload. So if the game can't start, `src/repair.ts` asks past the cache for what is missing and loads the page again.

The bosses are left out of the loading screen. Their packs are fetched once the title is there, and then `prepareBosses` in `src/view/warmup.ts` builds and draws each of them out of sight, a piece with each frame. It only works at the title, in a menu or while no enemy is about, so that it can't cost anybody a fight. The loading screen still does all of this if a saved run is at a boss or one wave before, for a link to a friend's game, and on the QA page.

Every pack is there twice, with brotli and with gzip. Brotli is about a tenth smaller, but not every browser can undo it, so the game takes it only where that works. A rotation is kept as three numbers, since the fourth follows from them.

Cloudflare takes no file of more than 25 MiB. So a pack of more than 8 MiB is cut into parts, which the game joins again. `node tools/file_sizes.mjs dist` looks at every file of a build. It warns from 20 MiB and fails above 25, and nothing is published then.

```ts
const shape = baked("hound", sculptHound);  // from the file, or carved here if there is none
```

To bake a new model, wrap whatever builds its geometry in `baked` or `bakedCloud`, and have `src/models.ts` build it once. A model that is missing from the file still works, but the console warns about it. Only geometry goes in, never materials. The numbers are rounded the same way with and without the file, so two players always measure the same shapes.

`pnpm bake` makes the file by hand, along with the shade on bodies, in about a minute. The dev server uses one that matches the sources, and otherwise carves the models itself. What depends on the seed of a run is always built on the spot.

The rest of the loading screen builds the shaders and draws everything once. `src/pace.ts` hands that to the graphics card in small parts and lets the page breathe in between. Don't read pixels back there: it stops the page until the card is done.

### Publishing

Every push to `main` is built and published by [one workflow](.github/workflows/pages.yml), while [another](.github/workflows/test.yml) runs the tests. Publishing does not wait for them: [CLAUDE.md](CLAUDE.md) says what to run before a push and what to do if they fail. The game lies at Cloudflare as plain files, at `montante.maxgurewitz.com`, and [wrangler.jsonc](wrangler.jsonc) is all there is to set there. The workflow needs two secrets in the repository's settings: `CLOUDFLARE_API_TOKEN`, made from Cloudflare's template “Edit Cloudflare Workers”, and `CLOUDFLARE_ACCOUNT_ID`. Without them it publishes the game to GitHub Pages instead.

The game used to live at GitHub Pages. A browser keeps runs and settings for one address alone, so the old pages send visitors on with theirs in the link, and the game puts them away when it starts (`src/moving.ts`). That happens once. Whatever somebody has already played at the new address stays.

Cloudflare's file server sends a file only as a whole. Safari won't play a film or a recording from there by its address, so fetch it first and play the blob, as the encyclopedia does.

### Writing fairy dialogue

The fairy lives in the world of the game and never speaks of anything outside it. If a line drops, she has lost contact with your companion. She knows no connection, server, player, page or wave. Only her lessons about the controls name a key or a stick.

Edit the captions in `src/fairyScript.ts`. Register a new spoken line with `line("…")` and pass it to the fairy. The dev server and both production builds automatically bake the text into a compact MP3 bank. Repeated words keep their invented syllables, while punctuation and delivery shape pauses, stress, and pitch. Item descriptions and control-specific tutorial lines use the same workflow.

She says everything the player needs to know during a fight. Never put a message on the screen in any other way. For something that stays true for a while, such as a partner on the ground, add a line to `reminders` and have `Guide.company` return it while it holds. She says it at once, ahead of any lesson, and again about every twelve seconds until it is over.

The Hungry Bear has its own lines in `src/grizzlyScript.ts`, sorted by the moment they belong to. It politely begs you to let it eat you, and never threatens. Add a string to any list, and the same baker speaks it in the grizzly's far deeper voice. The `starved` and `ravenous` profiles in `tools/fairy_voice.mjs` set its pitch, pace, throat and roughness.

The fairy's syllables use the SLT voice from CMU Flite. To regenerate the source sounds, run `python3 tools/bake_fairy_units.py` with Flite 2.2 installed. Normal game builds use the checked-in syllables.

The Mistaken Cyclops speaks the same invented language through a longer throat: lower, slower and rasping. His lines are in `src/cyclopsScript.ts`, grouped by what he is doing when he says them, and `src/cyclopsSpeech.ts` picks one. They are baked into a bank of their own, which only loads for his fight, along with how far his jaw opens for each.

### Atmospheric lighting

The game blends adjacent layers of a baked 3D texture as clouds drift. The fighter samples a second texture for diffuse light and steel highlights. Each minute has a baked light color, shadow projection, softness and opacity. The game projects the current pose, cape and sword so the shadow follows every movement. Scene depth and moving shadows shape the shafts, which render at a quarter of the screen width and height. The shaft pass turns off from 09:00 through 15:00 and overnight.

After editing the sky in `src/dayNight.ts` or the presets in `src/atmosphereCycle.ts`, run `pnpm bake:atmosphere` to rebuild `src/atmosphere.bin`. Only regenerating the source noise requires NumPy and `python3 tools/bake_atmosphere.py`.

## QA fixtures

The **Wheeling sword style** comparison switch only affects QA and development fixtures.

When aiming behind you in normal play, the fighter steps under the raised sword, cuts across the target and finishes facing it.

In development and QA builds, tap **New game** and choose **Chimera boss** to start on wave five with full health, or **Normal game** to meet the lift keeper before wave one. From pause, **Main menu** suspends your run. **Continue** takes it up again. Selecting a new scenario asks you to confirm before replacing a suspended run. The address follows the scenario you choose, so a reload opens the page on it again. Then press **New game**. If the picker opens, the scenario in the address is highlighted.

Press **Co-op** on the title, as in the game itself, and then **Fight with the AI** to begin a full run with a companion. The second fighter is the same man in other colors: light blond hair with brown streaks, fair skin, green cloth and a green riding cape lined with amber satin. A silver moon is embroidered on the back of it, where the first fighter's black and crimson cape has a golden sun. Both follow pictures: the [sun](docs/reference/riding-cape-sun.png) and the [moon](docs/reference/riding-cape-moon.png). Their Feather cloak is white instead of raven black. Their fairy is amber, and so is the light that heals them. When the partner is out of view, a band of their fairy's light pulses on the ground and points the way. Two fighters can't go more than 30 metres apart. Whoever walks off is met by their own fairy at about 28 metres. She pushes them back by the forehead and tells them to stay close (`src/rules/tether.ts`). The other one is never moved, and an attack or a leap shakes her off. Only your own kills make the picture flash. Each fighter has their own lift and gifts. If one of you is on the ground when a boss falls, both lifts still come up. The other one has to revive you, then you choose, and only then does the next wave come. The companion uses every gift with the same controls and limits as a player (`src/rules/companionGifts.ts`): it spins the Gale gloves in a crowd, hops back to bomb a group, shoots while nobody is close, comes down on enemies from a Feather cloak leap and keeps its distance with the Grafted point. The partner's lift is a ghost you can't click. Only its cloth presses the grass flat, so that you can see what they bend down for. A fighter who loses all their vitality goes down inside a halo of their fairy's light. Stand in the halo for four seconds to revive them. Their fairy's light runs round the ring as you do, and closes it when they wake with two thirds of their vitality. The AI companion does the same for you, before anything else. The run ends when both are down. Online, the next one begins once both of you have pressed **Play again?**. If your partner's connection dropped, it waits up to a minute for them. If they chose someone else, your press is enough. A run with the companion is saved like a run alone, and a reload opens it where it was. [Open the clearing on the QA page](https://montante.maxgurewitz.com/qa/?fixture=co-op).

Choose **Strikes that fit the moment** to practise the strikes, which answer where the enemy is and which way you are going. Pick who you fight at the top of the screen: a mix of enemies, one kind of enemy, or a boss, and how many enemies come at once. The same fight then comes again and again, in full health and without the keeper's gifts. Another choice, or **Start over**, begins at once. **Grafted point** puts the point on the sword or takes it off without a new start. The address keeps the choice, as in [five wolves](https://montante.maxgurewitz.com/qa/?fixture=answers&foe=wolf&count=5) or [the Chimera](https://montante.maxgurewitz.com/qa/?fixture=answers&foe=chimera).

A run and every other fixture use the same strikes. The same moment always gets the same strike, from whichever side the sword is on, and any strike can follow any other. A strike aimed at 125° or more to the side comes before all of these. With two or more enemies within 5 m, on any side, it's the spin. Otherwise he turns about on the same two steps with the sword held high and close, and cuts straight down in front of him. The first of these that holds decides the rest:

1. A boss has just finished an attack, or had one broken off: the sword goes once round overhead before it cuts.
2. You back away: a wide cut at full reach.
3. Somebody's head is within 1.2 m right in front of him, and no higher than his own: the pommel comes down on it, as **Pommel strike** shows below.
4. The target is ahead, a step away, and nobody else is within 2.5 m in front or to the side, or within 1.2 m of the target: a cut straight down from overhead. He dives past his front foot behind it, and the rear foot swings through to catch him.
5. The same, but further off than a step: a stab with a long lunge, which lands sooner than a cut.
6. The target is just out of reach when you press, from 3.4 to 4.9 m away: a step that drives into the cut, even if you are already running in. If the run alone takes you to someone upright, it stays an ordinary cut.
7. The target is well off to the side, and two or more are within 5 m: the overhead crossing again. The sword only goes round him for a crowd, or for a boss that stands open.
8. You stand beside a boss's body: a level cut.
9. The part of a boss that you aim at is high: a rising cut.
10. The target is straight ahead within reach, and alone: the cut from overhead again, with no more than an ordinary step.
11. Anything else: the usual cuts.

How far to the side the overhead cut and the stab still answer depends on the distance. Within reach any cut gets there, so the aim has to be within 7.5° of straight ahead. From 3.4 to 4.9 m they have the 20° on either side of it, and the cut with the driving step has the rest, as far round as 125°. Further off it is 75°, since nothing but the stab reaches.

The cut from overhead, the stab and the turn about only take who is on their line, so he helps the aim a little sideways, as every cut already does in height. He turns part of the way to whoever is closest to the aim, and ahead of them if they move. An aim more than 12° off gets less of this, and at 25° there is none. It is settled about a quarter of the way into the strike, so a late step aside still gets away. A drag still steers, and wide cuts go exactly where you point.

The Grafted point moves every one of these distances 0.85 m out, apart from the one for the pommel. The steps stay as long.

The crossing, the overhead cut, the turn and the stab each have a tempo (`tempos` in `src/wheelingStroke.ts`): the blade goes up quickly, nearly stops with the hips already open, and then comes all at once. The tempo leaves the length of the strike and the moment of contact alone.

The wide answers come in a form for a high target and one for a low target. `src/rules/situation.ts` asks every boss the same questions, so a new one needs no strikes of its own. The wide strikes come from the composed rule of the montante, taken apart. The stab and the overhead cut have motion studies of their own in `tools/studies`, with plots in `docs/motion-studies`. [Open the fixture](https://montante.maxgurewitz.com/qa/?fixture=answers), or [the Chimera's](https://montante.maxgurewitz.com/qa/?fixture=chimera).

A kill doesn't stop the sword. The swing runs on into a cut at the next enemy, if that gets there (`src/rules/flow.ts`):

| He killed with | Next enemy | What he does |
| --- | --- | --- |
| a cut | on the side that the blade goes to | on round behind him and through them, the same way again |
| a cut | on the other side | over his head and down on them |
| anything | in front, more than 3.7 m away | a long step, with the blade low behind him |
| a cut from overhead, or a slam | in front | up through them from below |
| a stab | in front | a second one, a step further on |
| the spin | two or more | once more round, through most of them |
| anything | 125° or more to the side | he turns about |
| anything | none within 7.5 m, but more to come | the sword goes up on his shoulder |

All but the last are cuts like any other, with the same damage. One press is good for one more cut than it asks for. If you strike again meanwhile, that becomes the next of them, as long as somebody stands where you point. A leap or the pistol ends one that you didn't ask for. They gather speed late and let it go all at once: `whip` in `src/wheelingStroke.ts`. Kills within 3 seconds of each other make the next one a little larger, until a blow lands on him.

A cut into somebody who is swinging at him goes deeper (`src/rules/into.ts`). It is the same strike, chosen as always, with the same damage and the same risk: strike too late, and the blow lands. He sinks and leans out of its line, and they go on past him while he goes down into the end of the cut. Bosses aren't moved by it.

Choose **Pommel strike** to see what he does with somebody right up against him, where a blade this long is no use. He raises the sword over his head in both hands, with the blade hanging down behind him, and brings the butt of the pommel down on the skull like a hammer. The blade stands up from it as it lands. The whole game has it, and this fixture shows it on its own. It takes a head that is no more than 1.2 m in front of him, no more than 40° to either side of where he faces and aims, and no higher than his own. That means hyenas and macaques, and anybody taller only while they duck that low. Everybody else gets the usual cuts, and so does every boss. In the middle of a combination he turns up to 85° into it, and it goes before the cuts that follow from a kill. He bends down to a macaque. The damage is that of any other strike. It goes to one enemy, staggers them and cuts nothing, so nobody it kills comes apart, and the swing doesn't run on to the next. **Demonstration** stands somebody there and repeats it from one guard and then the other. Without **Plays by itself** it waits for your click, and **Speed** slows the whole game down. Turn **Demonstration** off for a free fight. [Open the fixture](https://montante.maxgurewitz.com/qa/?fixture=pommel), or [the free fight](https://montante.maxgurewitz.com/qa/?fixture=pommel&demo=0).

Choose **Strikes while moving away** to see what he does to somebody he moves away from. Only this fixture has these strikes so far; everywhere else he cuts as before.

- **Backing off, and they stay behind:** a long, level cut at the full length of his arms. He leans in after it while his feet carry him back.
- **Backing off, and they come after him:** a cut up from below, after which the blade stays between them. It is for anybody who comes at more than 1.2 m/s and will still be within reach. They close in while he cuts, so he takes longer or shorter over the way up, and the blow lands as they get there.
- **Running, and they are behind him:** one of the same two, but first he turns round to them, the short way. That takes about half a second for half a turn (`turnsAtMost` in `src/wheelingStroke.ts`), which is as fast as a man with a greatsword can do it. The turn is the windup, and only then does the blade come through and can hit anybody. His feet go on at full speed meanwhile, so it reaches only those close behind him. Then he backs off with his front to them, ready for the next strike, or turns back and runs on.

They come before the strikes for a crowd. `chases` in `src/rules/situation.ts` picks between the two, for bosses as well. **Show** picks one of the three and repeats it, or a free fight. [Open the fixture](https://montante.maxgurewitz.com/qa/?fixture=leaving), or go straight to [the long cut](https://montante.maxgurewitz.com/qa/?fixture=leaving&show=longCut), [the rising cut](https://montante.maxgurewitz.com/qa/?fixture=leaving&show=fend) or [the one on the run](https://montante.maxgurewitz.com/qa/?fixture=leaving&show=running).

Shadows fall on bodies in two ways. Whoever or whatever stands between a body and the sun darkens it, by the same map of shadows that the ground uses. And each body shades itself: eye sockets, the underside of a chin, the gaps between plates. `tools/bake_shade.mjs` looks at every dab from 256 directions before the page is built, and keeps how high its own part of the body stands around it on eight sides, in ten bytes. `src/bodyShade.ts` compares that with the sun. Parts that move on their own are baked on their own, so an arm doesn't shade the chest this way. The fighters and all ordinary enemies have both. Bosses, hair and bare bones have only the first, which is fine enough for something that large that a limb darkens the flank behind it. A skeleton also throws a shadow of its own, bone by bone (`castVertex` in `src/corpseDecay.ts`).

Choose **Rock-throwing monkey** to face a lone macaque. It draws a stone beside its ear at medium range and lunges with a swipe when you close in. A sideways step can dodge the stone. A hit costs vitality and lets you keep moving and swinging. [Open the monkey fixture](https://montante.maxgurewitz.com/qa/?fixture=monkey).

In QA, choose [The Contankerous Centipede](https://montante.maxgurewitz.com/qa/?fixture=centipede) to start the fight. It creeps toward you, stops and watches you as a ripple passes down its legs and its pincers clack. Hitting it cuts the display short. In combat its pincers open before a lunge. A pulse at the mouth warns of a charge. It can follow a walking target as it accelerates, but commits to a straight line at full speed. Run sideways to evade it. Its forked tail can stab or make a short sweep if you linger near the rear.

Each crawler splits evenly after losing any two legs. The halves flee briefly, then the smaller heads take ten-second turns pursuing you in the order they split off. Killing the pursuer immediately passes its turn to the next surviving child. The full-sized original circles until it is alone again. Any crawler can bite or strike with its tail if you get close.

The camera follows the pursuer. Each turn starts with at least three seconds before a charge can wind up. Children have flat black eyes, deal half damage and can charge once per turn. The original also waits three seconds when it takes over, then uses its normal seven-second charge cooldown.

Cuts leave open wounds in the shell that stay with each ring through a split. Listen for rising squeals mixed with the hisses. A dying child convulses, sprays blue-green ichor and bursts as its short cry ends. Children still alive when the original dies burst with it at the end of its longer cry.

The centipede starts with 32 rings and can divide into eight four-ring crawlers. At that size, the original takes eight ordinary hits or four jumping slams to kill at full strength, and six hits or three slams on wave ten. Each child takes two hits. A jumping slam can sever both limbs needed for a split. Any extra damage follows the half you struck. Any crawler can start another bite after 2.25 seconds if you're still in reach. The health bar counts the whole brood, but killing the original immediately kills all remaining children, even those that could still split. The reward lift follows the original's final burst of ichor.

In QA, choose [The Mistaken Cyclops](https://montante.maxgurewitz.com/qa/?fixture=cyclops) to find him sitting in the grass. The Greeks took the hole for an elephant's trunk to be the socket of one eye, and here they were right. In a run he is the third boss: he walks up from far off, and leaps the rest of the way. You start with the sanguine amethyst there: the blow that blinds him feeds it, as a kill does. From further off he opens one hand out to the side and runs you down: he outruns a sprint, but he can hardly turn, and not at all once he is near. Run away from that hand, early or late, and he skids past, and an oak stuns him. Every cut makes his body give where it lands, but only a jumping slam, a pistol ball or a blast breaks off his attack and sends him reeling. His flesh withers and leaves his whole skeleton in the grass (`src/cyclopsBones.ts`), which turns to dust with his skull a few seconds later.

- **Grab.** He draws one hand back and sweeps it in along the grass. A step to the side leaves it empty. If he catches you, three strokes make him let go before he throws you.
- **Hammer fists.** Both fists go up over his head. Get out from under them, then jump the ring that runs through the ground.
- **Standing jump.** Watch his shadow. It stops following you just before he lands on it with both feet.
- **Trunk sweep.** It crosses two hundred degrees in front of him at the height of a knee. Leap over it.
- **Stampede.** He runs in a straight line. An oak in his way stuns him.

His eye takes double damage. At half his blood he loses it, and from then on he hunts by sound: he runs at whatever made the last noise.

Choose **The Hungry Bear** to face the fourth boss of a run. Its human eyes follow you wherever its head is turned. It stays on all fours and rises onto two legs only for certain attacks. It's starving, and begs you to let it eat you. It walks, ambles and gallops on paws that stay where it sets them (`src/rules/grizzlyGait.ts`). Hips and shoulders ride on their own legs, and the skin of its back bends between them (`src/grizzlyBack.ts`). Circling at its flank buys you a moment at most: it gives ground, whips round and strikes. Its fat (`src/grizzlyFlesh.ts`) hangs on springs, so it sways, sags and ripples with every step and blow. Its coat (`src/grizzlyHair.ts`) is made of real hairs that ride on that fat and swing on springs of their own. From further off fewer and wider hairs are drawn, as on the Cyclops. Its tongue (`src/grizzlyTongue.ts`) rolls around its mouth, and threads of spit (`src/grizzlyDrool.ts`) stretch from its jaws until they part.

It can use any of its six attacks from the start, and always does two others before it repeats one.

- **Rake:** it follows a swipe of one hand with the other if you stay within reach.
- **Bite:** it rears back with its jaws wide, then lunges. If it catches you, it lifts you in its teeth, shakes you and slams you down. Attack three times to break free. In co-op, a partner's jumping slam also opens its jaws.
- **Charge:** it scrapes the ground first. Put an oak in its way to stun it.
- **Slam:** it slowly rises to its full height, holds its arms over you, and comes down with both hands. Once it stands at its full height it has settled on a spot, and the earth there begins to tremble: pebbles hop, the grass sways away in slow waves, and thin cracks creep out as far as the shock will reach, shedding dust (`src/brokenGround.ts`). It only breaks when the hands come down. Then turf tips up around a bowl of crushed soil, the cracks gape, and clods fly (`src/looseEarth.ts`). The broken earth is drawn with the ground’s own material, so it has the same soil, relief and light. That gives you time to run past the last crack or to leap over the shock wave.
- **Thrown voice:** it calls from one side while it circles to pounce from the other.
- **Keening:** it draws a long breath, which drags dust and grass towards its mouth from wherever the scream will go. Then the breath catches, it stops turning, and the scream rolls out over that ground. Step out of the way, or stand behind a tree. Cuts to its head or throat do double damage and stop the scream.

A jumping slam or a cinder bomb that connects staggers it and breaks off its attack. A cut from the ground doesn’t.

[Open the grizzly fixture](https://montante.maxgurewitz.com/qa/?fixture=grizzly).

Turkey vultures can appear from wave eleven onward, after you defeat the Centipede for the first time that run. Sprint sideways to outrun the acid stream. The pools it leaves behind are harmless.

Choose **Jackal greatbow** to face a lone wave-six archer with the Feather Cloak already equipped. Leap again in midair to double jump, or hold Leap to glide. The jackal tracks you throughout the draw and commits its aim as the arrow leaves the bow. You can dodge during the arrow’s flight or use a tree for cover. Closing the distance early in the draw can provoke a stomp or a backhand. In this fixture, pause and open **Settings → Jackal aim lead** to try values from 0 (current position) to 1 (full predicted lead). The game default is `greatbow.aimLead` in `src/bestiary.ts`. [Open the jackal fixture](https://montante.maxgurewitz.com/qa/?fixture=jackal). The bow is two horns set root to root, with sinew down the far side and cord over the joints (`src/hornBow.ts`). At night its tips warm a little as it is drawn.

The [Wheellock pistol fixture](https://montante.maxgurewitz.com/qa/?fixture=wheellock) puts the pistol on the canvas and lines up targets for piercing shots. Clear the group to repeat the drill.

[Try the pistol with Gale Gloves equipped](https://montante.maxgurewitz.com/qa/?fixture=wheellock&gloves=1). Quickly circling the attack stick or mouse starts Whirlwind and cancels the pistol draw for the rest of that hold. Once the pistol is drawn, you can aim freely.

Choose **Cinder bombs combat** to start on wave three with Cinder bombs equipped and ready. Leap backward and attack in the air to throw the first volley. Combat drills keep the original blast size. Choose **Normal game** for the 50% larger effects, damage radius and stagger radius. [Open the Cinder bombs combat fixture](https://montante.maxgurewitz.com/qa/?fixture=cinder-bombs).

Choose **Gale gloves combat** to start on wave three wearing the gloves. Whirlwind is ready immediately. On mobile, quickly circle the attack stick to activate it. [Open the Gale gloves combat fixture](https://montante.maxgurewitz.com/qa/?fixture=gale-gloves). To try the longer blade immediately, choose [Gale gloves + Grafted point](https://montante.maxgurewitz.com/qa/?fixture=grafted-whirlwind).

Choose **Dog collar combat** to have the keeper offer you the collar. Take it, and Mostaza, a black dachshund, trots in and sits down to have it put on. In a shared run the second fighter's dog is a blond one. He stays with you for wave three and beyond. In the normal game the keeper may offer the collar on any visit. He goes for those who strike from afar first, then for whoever is already hurt, then for the closest. He bites a nearby enemy for one hit, then rests for five seconds. Nothing can hurt him, and his kills count as yours. He has moods as well, and his tail shows them: stiff at a threat, wild after a bite, a won wave or under your hand, and mostly still when nothing is going on. He growls at a threat, whines when you are hurt, howls when you fall, dances when the wave is cleared, drinks from a pond, splashes through it and shakes himself dry afterwards, begs at the keeper's cloth, and yawns, sniffs, scratches or lies down when left in peace. Stand still beside him while no enemy is on screen, and you go down to pet him: strokes, pats, a scratch on the head, behind an ear, down the neck or under the chin. [Open the Dog collar combat fixture](https://montante.maxgurewitz.com/qa/?fixture=dog-collar).

Choose **Berserker armbands combat** to start wave three at full vitality wearing both cuffs. Take successive hits to hear the battle cries and see steam rise as your rage builds. Evade further hits until the rage fades. The armbands are put aside for now: the source keeps them (`src/armbands.ts`), and no published page has them or this fixture. Run `pnpm dev` and open `/?fixture=berserker-armbands`.

No enemy begins an attack from outside the picture. One that is about to strike and can't be seen comes closer until it can, and then winds up (`inPicture` in `src/rules/hunting.ts`).

Enemies have a temper, and show it between their attacks. The wolf stalks you, feints a pounce, howls to drive the pack on and glares at whoever killed one of them. The hyena runs in and out behind your back, laughs, shies away when you come at it, bolts when another falls and creeps back to smell the dead. The pack shares out places round you and keeps them while you run. Some cut you off, and one that you have outrun comes again from where you are going. The macaque hides behind the largest of the others and throws over them, mocks you, pretends to throw, scampers off when you come for it and throws a tantrum after two misses or once its cover is dead. The ram paws the ground and charges in a straight line: it makes up its mind a moment before it goes, and stops just past the spot where it thought you would be. Step aside, and it stands next to you, out of breath and with its head down. A tree in its way stuns it, and its own kind is thrown but never killed. Every miss makes it angrier, quicker and wilder, and two rams may butt heads over who goes first. The Minotaur walks up slowly, shoves small ones out of its way, and with every wound it bellows, stamps and gets faster. The crocodile lies flat in tall grass and bursts out when you come near. A cut goes twice as deep into a ram that is stunned or out of breath, or a macaque that is mocking you. All of them strike sooner when a cut misses, when you land from a leap, turn your back or stand about. The rules are in `src/rules/temper.ts` and `src/rules/ways.ts`, and the poses in `src/moodPose.ts`. Pick any of them under **Strikes that fit the moment** to see it alone. The five animals wear splats, which the build makes out of the skin that their wounds are measured on (`src/folkSplats.ts`).

Choose **Horns and teeth · new surface** to study what horns, tusks, teeth and claws are made of. One of each kind stands in front of a low sun. **New horns and teeth** switches between the old and the new surface, **Look closer** between a near and the usual camera, and **Hold still** lets everybody loose. The slider moves the sun, and under **Foe** there is a single kind from three sides, or a boss. Every horn knows which way it grows and how far along it a point lies, so it can be dark and dense at the root and clear at the tip, with fibres under a polished skin and light coming through from behind. The surface is in `src/hornSurface.ts`. Every game has it, and only this fixture can turn it off. [Open the horns fixture](https://montante.maxgurewitz.com/qa/?fixture=horns).

At night golden eyes give off a faint light: those of the ram, the wolf, the jackal, the Minotaur and the Cyclops, and of the Chimera's goat and lion. Nothing of it shows until the sun has set, and then it is a glint and no lamp. It grows a little as a blow is prepared, nearly goes out while they are dazed or stumble, and is gone once they are dead or blind. The tips of a ram's horns warm very slightly before a charge. It is in `src/eyeGlow.ts`.

The Motley Chimera walks in slowly, stops at a distance to watch you, then roars before choosing its first attack. Striking it during the entrance brings it straight into combat.

Add `hour` to a development or QA fixture URL to start that scenario at a particular hour. [Sunrise](https://montante.maxgurewitz.com/qa/?fixture=chimera&hour=6.5) and [sunset](https://montante.maxgurewitz.com/qa/?fixture=chimera&hour=17.8) open the fixture picker with the Chimera preselected.

Tall and short grass both use the sun or moon direction, the density of their neighbours and the height of each bending blade to sample baked light transmission. Each patch of grass is laid out once for the whole year, with its flowers, the extra growth of spring and the shade under it, so a change of season grows nothing anew. The light on the bark of the oaks follows how full their crowns are.

The oaks (`src/crown.ts`) carry about 5,000 sprigs of solid leaves each, on boughs that grow from the trunk the rules know. The sun is followed through every crown, a little in each frame. They sway in the gusts that cross the grass, a third of them blossom in spring, and gusts strip them before the snow comes. Leaves, boughs and trunks between the camera and your fighter draw back, and so do those in front of your ally. [How they came to be](docs/tree-rendering.md).

Under a landing or a slam the shock runs outward through tall and short grass, which bends over several pictures and swings back a little. [grassFall.ts](src/grassFall.ts) holds how fast each kind falls and how far it swings.

Choose **The far land** to look out over horned peaks, waterfalls, a bay with islands, the open sea and a sky full of clouds. The great landscape painters of the 19th century set its tone: the light is stronger than it could be, the mist hangs before the summits, and nothing that people made is in sight. What is far is soft, as the eye sees it, and the air before it has a color of its own. The paintings to go by are in [docs/reference/far-land](docs/reference/far-land). It is on trial there, and no other page has it. **Season** changes the land and its weather: blossom and sun showers with a rainbow in spring, thunderstorms in summer, golden woods in autumn with a sea of fog in the morning and wind at other hours, and snow, squalls, rings around the sun and northern lights in winter (`stories` in `src/vista/drama.ts`, `dress` in `src/vista/vista.ts`). The camera starts up high, low behind the fighter, who can walk about and turn it. **Lower the camera** brings it to where one fights, **Raise the camera** takes it up again, and **Takes** says how many seconds that lasts. **Camera angle** turns the view that there is at the moment, from steeply down at the left to the horizon at the right: a fight, the keeper, a boss, a fast run or the lookout. Each keeps its own angle, and the address keeps them all (`angle-keeper=20`, in degrees). **Usual angle** gives the present view its own back. Against a boss that goes by the distance, and never below 5° (`frameAt` and `turnedTo` in `src/view/cameraman.ts`). Whoever comes is placed outside the picture, so in a flat view of a fight they come from the sides and from behind. A slider sets the time of day, and **Weather** goes to any part of the storm that passes over all of it. With **Enemies** the storm belongs to the wave instead: it breaks 10 seconds after the wave begins, stays until the last of them is dead, and goes out over the bay while it is quiet (`WaveStorm` in `src/vista/drama.ts`). Three other views show the far land as well, here only: a boss that is some way off, the keeper once he has come up, when the view sinks behind the fighter, and a run at the top speed of the feathered moccasins (`turnRound`: the camera stays as far away as usual and only tilts) (`src/view/cameraman.ts`, `src/bossCamera.ts`). **Call** brings a boss, **Call the keeper** the keeper (the same button sends him away again), and **Magic shoes** puts the moccasins on. The keeper and the fastest run are seen at 30°, with the edge of the hill 30 m away. The title and the quiet between the waves are seen at 0°, with the edge at 20 m (`ownAngles` and `ownEnds`). The land is only painted while a view reaches over the edge of the hill, and only the strip above it (`landEnds` in `src/brow.ts`). **Distance to the horizon** is how far the flat top of the hill reaches around you, in metres. The lookout has its own, and the other views share one. Beyond its edge the land drops away, so that trees and grass come into sight from behind it and never appear out of nothing (`src/brow.ts`). **Wind and clouds** is how fast the air goes by. The hour and the season count as well, and the number in brackets is what becomes of it: still at night, strongest in the afternoon, and wildest in autumn (`paceOf` in `src/vista/drama.ts`). With **Enemies** on, ordinary packs come, without bosses, and the camera moves by itself: up whenever it is quiet, and down a second before anybody comes. **Quiet between waves** says how long that lasts. Nobody could draw that much land as it plays, so `tools/bake_vista.cpp` sculpts it once, with rivers and rain to wear it down, and looks around from this hill. For every direction the pictures in `src/vista` hold the color of the land, its slope, how far it is, and from when until when the sun reaches it. The clouds keep how much light comes through them from each side. So the game can light all of it for any hour, with the shadows of whole mountains, for the price of one picture on the sky. The water is worked out as it plays. To hide where the near land ends, the ground falls away like the brow of a hill (`src/brow.ts`), which the usual view never sees. Every other game has such a brow as well, always just outside the picture (`hiddenEdge`), so grass, reeds and trees come into sight from behind it. To bake it again, run the commands at the top of that file. Open [the view](https://montante.maxgurewitz.com/qa/?fixture=vista), [at sunset](https://montante.maxgurewitz.com/qa/?fixture=vista&hour=17.6), or [the waves](https://montante.maxgurewitz.com/qa/?fixture=vista&view=waves). Add `season` (`spring`, `summer`, `autumn` or `winter`) to pick one.

**The far land · full game** is the whole game with all of it: the keeper, packs, bosses, seasons and hours of an ordinary run. Between two waves it stays quiet for 10 seconds, long enough for the camera to go up to the horizon, stay for about 4 seconds and come down again. Before a boss there is none of that: he comes as soon as in the ordinary game. Its title shows the fighter in front of the far land, level with the horizon. W, A, S and D look around there, and so does a drag with the mouse or a finger (`src/titleLook.ts`). The camera comes down from there as the game begins. Once the keeper has gone, it goes from him straight to the horizon. When a wave has weather, the far land has the same, and both clear once the wave is won (`waveSky` in `src/rules/waves.ts`). At all other times the far land has weather of its own, only to look at. None of it comes near, so a boss fight is clear. Run this fixture as often as you like: it is never saved, so it can't replace your ordinary run, and a reload starts over (`trial` in `src/ux/machine.ts`). Open [the full game](https://montante.maxgurewitz.com/qa/?fixture=far-land-game).

Choose **The four seasons** to look at any part of the year without playing up to it. **Season** switches between spring, summer, autumn and winter. **Next season** goes on through the year in its order, so winter comes only after autumn and goes into spring. Each change spreads from where you stand and takes 20 seconds. It crosses the land that the camera shows at a pace that turns about as much of the picture every second. The slider beside the button holds it at any moment. Add `season` to the address to start in one of them. [Open the seasons fixture](https://montante.maxgurewitz.com/qa/?fixture=seasons).

Now and then weather comes over the land (`src/weather/`), about once in a season. Each spring has a 70% chance of a sun shower and each summer 50% of a thunderstorm. An autumn has 40% for morning fog and 60% for a windy spell, with a clear wave between the two. A winter has 40% for a snow squall. It begins 10 to 20 seconds into a wave, stays until the wave is won, and clears before the next one (`stays` in `src/weather/course.ts`). The first wave of a run and every boss fight are clear. The seed decides all of it (`src/forecast.ts`), so both players see the same sky.

Choose **Weather of the seasons** to see each kind at any time. One button starts it, brings its season along, and stops it again:

- **Sun shower** in spring: light rain falls through the sun, drops hang on the flowers, and there is a faint rainbow.
- **Thunderstorm** in summer: the light turns dark and greenish and the air stands still, until a gust flattens the grass and the rain pours down. Lightning shows the whole field for a moment, with thunder a little later. Then steam rises from the warm ground.
- **Morning fog** in autumn: it lies over the ponds, opens around every fighter and curls where somebody has run through.
- **Windy spell** in autumn: gusts carry leaves across the land, and pull at the cape and the hair. They sweep dust, grains and straw from dry, bare soil (`src/weather/dust.ts`), and twice a small whirl of dust picks up leaves and wanders off. The first gust of a thunderstorm raises dust as well, until the rain lays it.
- **Snow squall** in winter: snow blows sideways and ribbons of powder run over the ground. Then the still air glitters.

**Hold** keeps the weather as it is, and **Moment** moves to any second of it. Rain wets the ground, the stones, the leaves and the armour, which dry slowly. Birds and butterflies hide from it, and frogs come out. The squall also hides what is more than a few metres away. None of it touches the rules. Add `weather` (`shower`, `storm`, `fog`, `wind` or `squall`) and `moment` to the address to open one held at a second. [Open the weather fixture](https://montante.maxgurewitz.com/qa/?fixture=weather).

A clear day costs next to nothing: how wet and how windy it is travels in the daylight, which every material reads already. Rain, blown snow and dust are a batch or two each that only the graphics card moves, and fog is worked out at a quarter of the picture's width. `tools/bake_weather.py` makes the sounds.

Small things grow and live all over the land (`src/wild/`). Reeds, cattails, irises and water lilies stand along the ponds, over a wet rim. Mossy stones lie in small groups, and roots, ferns, mushrooms and acorns under the oaks. Butterflies and bees visit the spring flowers, dragonflies the summer ponds, and fireflies come out on summer nights. Birds burst out of the tall grass when you run at it, and frogs jump into the water. In winter small fish swim under the ice and flee from steps near them. All but the fish hide while there is a fight. Feet leave marks on the stones and roots as they do on the soil (`src/wild/treads.ts`). Boots pack down the snow on them, bring mud from bare earth and water from a pond, and press the moss flat. Mud and water wear off within half a minute. Blood lands on the stones and plants too, dries there, and is forgotten once you are about 15 metres away. None of it touches the rules: stones lift the figures on the screen, never in the game itself. They sink into the soil where the keeper comes up or rolls out the cloth, and none lies over a fallen sword at dawn. The fixtures on open ground, without ponds, leave all of it out. Look at it alone in **The four seasons**, without its enemies.

Choose [**Music of the seasons**](https://montante.maxgurewitz.com/qa/?fixture=season-music) to hear four wave themes for each season. The upper buttons turn the land to a season and the lower ones pick its wave; press the lit wave for silence. A theme repeats unless **Play all four** is ticked, which goes on to the next wave. Drag **Position** to jump. The **Music** volume applies. **Enemies** starts wave two over the music. In the game, each wave plays the theme of its season.

Choose [**Music of the bosses**](https://montante.maxgurewitz.com/qa/?fixture=boss-music) to hear the theme that each boss has in the game. **Fight the boss** sends the one whose theme is lit.

In winter, picked under **Season** or opened [directly](https://montante.maxgurewitz.com/qa/?fixture=seasons&season=winter), the ground is under snow. Boots, slides, landings and sword slams sink into it, and what they push along piles up in front of them. The marks stay until you walk about 16 metres away. The seed divides the land into regions 60 to 100 metres across. Light ones have a thin, patchy cover and a few flakes, heavy ones deep snow almost everywhere and dense snowfall, and steady ones lie in between. A slider sets the time of day. **Snow** names the region you are in, and can lay one of the three kinds over all of the land instead. The oaks are bare but for a few withered leaves, and a blow shakes the snow out of them. Blood soaks into the snow and stays there. The ponds are under clear ice, with the water below it. Ice takes scratches and blood, and has sounds of its own. In deep snow the fighter drags their boots and leaves a trail between the prints, the sword throws up a sheet of snow and cuts a thin line, and steps sound different at each depth. Clear **Enemies** to be alone. **Measure** times a picture on your device, whole and without each part of the land.

Run `pnpm bake:lighting` after changing the ground height generators or the geometry and spacing of either grass. It rebuilds the ground horizons and grass lighting in `src/light-bakes/`.

For a bundled mobile QA session, run `pnpm build:qa` and `pnpm preview:qa`. The preview serves the fixture menu at `/qa/` and redirects its root there. The published QA page lies inside the game's folder and takes its models, music and pictures from there, so only the scripts exist twice. To build it like that, run `pnpm build --base=./` and then `SHARES_WITH=dist pnpm exec vite build --mode qa --base=./ --outDir dist/qa`.

### Adding to the encyclopedia

Write an entry for a gift or a boss while it is still in QA. The encyclopedia hides it until the normal game has it: once a gift leaves `pausedGifts` or a boss joins `bossOrder`, its entry appears by itself.

The words are in `src/encyclopedia/entries.ts`. `tools/encyclopedia/scenes.ts` has a scene with the same id, in which a scripted player shows the entry in the real game:

```ts
"jumping-slam": {
  seed: 7, lens: 1.9, foes: [["crocodile", 1.2, 7]],   // species, metres to the right and ahead
  *play(sight) {                               // one step for each tick
    while (sight.foes[0].distance > 5) yield { move: ahead(), aim: ahead() }
    yield { move, leap: true }
    yield { move, aim, attack: true }
  },
  missing: seen => needs(seen, ["slam"], 1),   // a take without it is refused
}
```

The scene never says which key to press. The recorder plays it once with a mouse and keys and once with thumbs, and both have to work.

```sh
node tools/encyclopedia/record.mjs --check              # play every scene both ways, film nothing
node tools/encyclopedia/record.mjs jumping-slam         # film one, needs ffmpeg
```

Recordings go to `public/encyclopedia/`, which Git ignores. On GitHub, `encyclopedia.yml` films them again after each change to the game and then publishes the site once more, so new ones appear a few minutes after the game. It uses Macs, the only GitHub machines with a graphics card. A scene that no longer works on its own land is tried on a few others. If a take fails, the workflow run fails and the last good recording stays.

## Controls

| Action | Touch | Keyboard and mouse |
| --- | --- | --- |
| Move | Left stick | WASD |
| Aim and swing | Push the right stick toward the target | Point at the target and left-click. Arrow keys also aim and strike |
| Leap | Leap button | Space |
| Roll out of a knockdown | Tap Leap near landing | Tap Space near landing |
| Chain a strike | Flick the right stick again | Click again |
| Turn the camera | Drag across the battlefield | Right-drag across the battlefield |
| Pause or resume | Top-right button | Escape |

After a hit throws you, press **Leap** or **Space** within 350 ms before or after landing to roll back to your feet. The roll protects you from damage and knockback for 0.68 seconds. Holding jump through the hit won’t trigger it.

On the ground, each flick or click selects a swing relative to where the character is facing at that instant. Aim less than 35° from straight ahead for a downward swing. From 35° to just under 125° on either side, the swing rises. At 125° or more, the character turns about: with a waist-high spin when two or more enemies are within 5 m, and otherwise with a cut straight down in front of him. Where the enemy is can call for another strike. Someone alone and straight ahead gets a cut from overhead, with a dive behind it if they are a step away, and someone alone further off gets a stab with a lunge. A crowd gets wide cuts. The full order is under **Strikes that fit the moment**. You can adjust your aim during a swing and choose a new attack with the next flick or click.

Choose one reward from the lift keeper at the start of a run and after each boss. The opening canvas always offers the Sanguine amethyst alongside two random items. Gale gloves, the Wheellock pistol and Cinder bombs are held back until the first boss falls. Later visits draw at random from all unclaimed rewards. Wave one begins when his elevator returns underground. Feathered moccasins give you a faster start, and up to an ordinary sprint they turn in about half the space and hardly ever skid. That grip wears off with the speed they add. Their higher top speed takes a longer run-up. The feather cloak gives higher, longer leaps. Press Leap (Space on desktop) again in the air to climb higher, or hold it to glide on descent. Steer the open cloak with the left stick or WASD. Releasing Leap carries you along your last heading. A jumping sword slam hits as hard as two basic strikes, or three after a double jump. A slam from above the ordinary sprint-jump apex sends out a dust ring that knocks nearby beasts back. Its reach scales with the highest point of the jump. The Sanguine amethyst fits into the sword’s hilt. Streams of blood curl back from slain enemies and restore vitality as they reach the fighter. Each Centipede segment that splits or dies also sends healing ichor back to the fighter. Blood from ordinary enemies makes the stone flash bright purple on contact. The stone stays dark when it absorbs boss blood. The Grafted point sleeves over the sword tip and extends the cutting edge so you can strike from farther away.

The **Wheellock pistol** can appear after any boss. Hold the attack stick in a steady direction or hold the left mouse button while pointing away from the fighter for two seconds. You can turn your aim as far as you like while the shot charges, as long as you turn slower than half a circle per second. Only the stick or the mouse turns it: your own steps never do, for the pistol or for the gale gloves. A faster turn starts the charge again. A staggering hit loses it, unless it came from a small enemy such as a monkey, a wolf or a hyena. With nobody near, holding the button draws the pistol without a swing first, and a quick click swings when you let go. How far is near depends on how fast each enemy is (`nobodyNear` in `src/rules/situation.ts`). With somebody near he swings at once, and his hand leaves the sword as soon as the cut is done. The poses are large, to read from the high camera. His arm goes round in a half circle for the whole of the charge, from the front to behind him and down onto the grip, while his body and the sword swing against it. If a blow stops the draw, his arm is flung out. If your aim is unsteady, it swings back to the front. The lock clicks just before he draws. The ring fills inside the stick or beside the desktop controls. Once full, steer the faint line freely and release to fire. You can move at a quarter of normal speed while aiming. The ball pierces enemies for two strikes apiece and staggers survivors like a jumping attack. Trees block the shot. The fighter then takes a second to latch the pistol back onto the harness. Swing or leap meanwhile, and the free hand hurries it home. A swing asked for during the shot follows once the recoil has passed. Keep holding to start preparing the next shot as soon as the pistol is back. Short attacks still swing the sword, and circling quickly with Gale gloves starts Whirlwind instead of drawing the pistol.

Cinder bombs hang in a tied cluster from a ring on the fighter’s left hip. Attack during a backward leap to throw all four at once in a fan before landing. Each bomb keeps its angle and adjusts its distance to reach the nearest group in its path, or a lone enemy if there’s no group. Each blast damages nearby enemies and staggers those farther out. Lighter enemies are pushed farther. While the bombs recharge, a back-leap attack performs the usual sword slam. The ring on Leap fills and flashes when the next volley is ready.

With the Gale gloves equipped, trace a quick circle around the edge of the attack stick in either direction. On desktop, hold left click and circle the fighter. One circle is enough. Keep holding to go on spinning until the fighter tires, or release to wind down early. You can steer while spinning, and the sword reaches farther. With the Grafted point fitted, the blade itself grows longer as the spin gathers speed. It retracts as the spin winds down. Enemy hits still deal damage, and heavy blows interrupt Whirlwind. The fighter stumbles briefly as the spin ends. The attack ring shows when Whirlwind is ready to use again.

Leaping interrupts a grounded windup. A heavy attack or a stumble against an obstacle can also interrupt it. Lighter hits stagger the fighter without stopping the swing. Moving during the follow-through brings the fighter back into stride.

Holding the movement stick out builds from a walk to a 7.5 m/s sprint. Short wind wisps form at the shoulders near top speed. Acceleration tapers toward full speed. Modest turns carve wider arcs as you go faster. A sharp turn sends the runner skidding along the incoming heading. A faster entry carries the slide farther, and the planted boot throws a taller, denser spray of dirt as it scrapes the ground. A forward cleave carries that run into the cut, while a strike across or against your momentum takes a longer plant. A standing swing has its own windup and shorter step. Both hands stay on the hilt as the blade crosses the target and settles on the opposite side. Fast cuts close to the ground lift dust and grit along the path of the blade, even from a standstill.

Enemies telegraph their attacks. Step out of reach during the windup, then close the distance as the blade swings. After a wave, the fairy touches your shoulder and restores up to 12 health, or up to 36 if a boss comes next. Defeating a boss refills your vitality completely. You can keep moving while she heals you. The camera follows the lift keeper while you browse. Choosing a reward returns camera control to you as you walk over to collect it.

Later waves bring larger packs, harder blows and quicker pursuit. A run opens gently: two enemies at a time on wave one, up to nine from wave eleven. The first boss has 70% of its full strength, and each boss after it gains 10% until the fourth. Weaker bosses have less health, hit more softly and pause longer between attacks. Fixtures other than co-op skip this easing. The curves are in `src/waves.ts`. Defeating the first Chimera unlocks Minotaurs, crocodiles and jackal archers for the rest of that run. Defeating the first Centipede unlocks turkey vultures. You can face up to one vulture, one jackal and three monkeys at the same time. Each species has its own limit.

## World and rendering

New runs begin at 7:30 a.m. The sky moves as enemies fall, with the first Chimera fighting through sunset as its health drops. Dusk and night pass over waves six and seven. Dawn breaks on wave eight, and the second boss arrives at 9 a.m. The sun stays above the horizon for roughly three quarters of every ten waves. Low sunlight casts long shadows west at sunrise and east at sunset. Midday brings shorter, sharper shadows, and moonlight gives the terrain and steel a cool cast at night.

The flat landscape extends in every direction. Irregular beds of short grass, brown soil and chipped shale are sampled in world coordinates, so patches reappear when you retrace your steps. Both short and tall grass bend under fighters and monsters and catch blood spray. The sword can cut the tall stands. A small blue-white fairy circles the fighter and banks into turns as it follows.

Each new game or fixture restart gets a fresh world seed. Pausing and advancing waves keep the same layout. To replay a layout, read `document.getElementById("game").dataset.seed` in the browser console and use that number in the URL, for example `/?seed=848` or `/qa/?fixture=chimera&seed=848`. Use `?seed=7189` for the original layout. The seed also decides the season a run begins in and what the keeper first lays out for each fighter.

To find a world that begins the way you want, ask for it. `pnpm seed --item collar --season spring --pond 12` lists seeds with the collar on the first cloth, in spring, with water within 12 metres. `--partner-item` does the same for the second fighter and `--without` keeps a gift away. `pnpm seed 22` tells how one world begins, and `pnpm seed --help` lists the rest. A change to the gifts or to the rules can change what a seed brings.

Characters, architecture, vegetation and airborne blood are built from procedural anisotropic Gaussian primitives. A custom shader projects each ellipsoid into screen space, evaluates the Gaussian footprint and shades it under the moving sun and moon. Sword hits send a directional spray from the point of contact. After dismemberment, blood drips from the low edges of the moving cut surfaces and pools where it lands. The flow tapers as the body settles. The thin films have translucent margins and view-dependent sky and brazier reflections. The cape uses a shoulder-pinned cloth grid with gravity, air resistance, and collision against the body, sword, and ground. Its motion deforms the Gaussian splats and carries blood marks with the fabric. The sky and ground use procedural shaders. On a killing hit, the game records the three-dimensional path of the blade through the posed enemy. Parts crossed by the edge split along the cut plane. Each piece inherits the moving joints’ momentum and an impulse from the blade. Heavier enemies brace briefly before falling. Their impacts disturb water, grass and soil, and only a boss death shakes the camera. The swordsman's joints and armor are fitted to a 1.90 m adult MakeHuman body. Exposed arm surfaces come from the same body mesh, and the face uses a compact adaptation of a credited head scan. The game makes no external asset requests at runtime. [Sources and credits](references/README.md) lists the body, the head scan and the creature studies. The riding cape follows the pictures in [docs/reference](docs/reference).
