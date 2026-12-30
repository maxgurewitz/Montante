# Bringing winter into the normal game

What has to happen before the `winter` fixture becomes part of ordinary runs. Written after a review of the code at `7c1b6da`, and after playing an ordinary run with snow forced on (a first gift, a death, **Play again?**, a reload, the start of the chimera fight). Nothing here is built yet.

**The rules stay as they are.** Winter is seen and heard. It never changes damage, speed or what an enemy does.

How sure each finding is: **seen** in that run, **read** in the code but not seen, or **open**, still to be measured.

## In short

| # | Work | Blocks the merge? | Size |
| --- | --- | --- | --- |
| 1 | Speed on a real device | Yes | Unknown until measured |
| 2 | Things on the ground that the snow hides | Yes | Medium |
| 3 | The season belongs to the run | Yes | Small |
| 4 | The snow's materials last from run to run | Yes | Medium |
| 5 | The season turns in the restart scene | Yes | Large |
| 6 | Loading | Yes | Small, after 4 |
| 7 | Winter with bosses, gifts, a partner and phones | Yes | Medium, mostly looking |
| 8 | Winter ambience | No | Small |
| 9 | Release | Yes | Small |

## 1. Speed on a real device (open)

The picture loses resolution in the fixture on the owner's device. A software renderer cannot say why: there winter is no dearer than the same place without it.

- Get the numbers of the fixture's **Measure** button and the name of the device.
- Fix what they point to. Suspects: `discard` in the snow's shader, which can switch off early depth rejection; five or more texture reads per snow vertex; the edge-shade plane, which walks towards the sun for every pixel.
- Low Power Mode on a phone caps the page at 30 frames a second. `Stage.adapt` takes that for a slow graphics card and lowers the resolution for nothing. This also affects normal games.
- **Done when** winter keeps the same resolution as a normal game on that device, in heavy snow, in a fight.

## 2. Things on the ground that the snow hides

Settled snow is up to about 17 cm deep. Much was made to lie a few millimetres above the soil, so it ends up underneath.

| What | Found | Remedy |
| --- | --- | --- |
| The reward cloth and most of each gift. "Click a gift on the cloth" points at bare snow | seen | The keeper clears a patch: a flat bed of pressed snow under the cloth, as the grass already gives way (`canvasClearing`) |
| The fallen sword, from death until it is lifted | seen | Lay it in a trench of its own shape with the hilt proud of the snow |
| The turf on the lift's roof is bare earth and grass | seen | Snow on it, that slides off as it rises |
| Pools of vulture acid (6 mm) | read | Melt a hole: stamp the map, and draw the pool at its bottom |
| The shadow that shows where a thrown rock is (14 mm). Players read it | read | Raise it to the snow's surface |
| Thin parts of bodies, broken weapons, bombs and arrows on the ground, chips of wood | read | Go through them one by one. Sinking in is right for heavy things, disappearing is not |
| Ring of a slam (52 mm) | read | Raise it with the snow |

One helper should serve them all, so that nothing guesses a height again:

```ts
// How high things rest here: the snow, less what has been pressed out of it.
stage.surfaceAt(x, z) = groundY + (snow?.depthAt(x, z) ?? 0)
```

The rules must not see it: flight and contact keep using `groundY`.

## 3. The season belongs to the run

Now `Fixture.winter` decides. An ordinary run should work it out from its seed, so nothing new is saved or sent, a reopened run has the right season, and two players online see the same one.

```ts
const wintry = (seed: number) => hash(seed) % 3 === 0;       // about one run in three
country() = { seed, ..., winter: scene().winter ?? (scene().campaign && wintry(seed)) };
nextWorldSeed(...)   // on a player's very first run: draw again until it is not wintry
```

- `Stage.plant` returns before `season.reset` when it keeps a clearing (**read**). Reopening a run that began with a restart would then show the season of whatever land was on screen before. Set the season explicitly there.
- The title shows the land of the coming run, so it can be wintry. That is good, but the first visit must not be.
- Runs saved before the update may turn wintry when continued. Harmless, since only looks change.
- Online there is no restart scene. Both simply arrive in the next land and season.
- **To decide:** one in three at random, or strictly alternating. Alternating would need the number of the run to be saved and sent as well.

## 4. The snow's materials last from run to run (read)

Every new land throws `Snow` away and builds another: four painted textures, the marks, all meshes and shaders. In the restart scene that would fall into a moving picture, and might build shaders again.

- One `Snow` for the whole session, that takes a new seed: `snow.settle(seed, ponds)`.
- It must exist, hidden, in a run without winter, or the season cannot turn. Skip its updates and its painting there.
- **Done when** `tools/qa/render-profile.mjs` lists no new program or buffer over several restarts.

## 5. The season turns in the restart scene

The scene already has a racing sky and a change of land, so there will be no second racing sky in the fixture. It stays about 14 seconds long.

| Time | Today | When the season changes |
| --- | --- | --- |
| 0–1.5 s | The sky starts to race, blood fades | The same |
| 1.5–4 s, by the hour of death | The old land dissolves into the new, except around the sword | The same. The new land appears still in the **old** season |
| to 6.4 s, first light | Night passes | Winter runs out **from the sword** by moonlight, or melts away |
| 6.4–12 s | The fighter walks back | Near the sword all is done, so there are real footprints. The change still runs to the horizon |
| 12–14 s | The sword is lifted, the run begins | It comes up out of the snow. The change is complete |

```ts
class Dawn {
  plant(landing) { stage.plant({ ...next, winter: before }, site);  if (after !== before) turnAt = shot.elapsed + dissolveTime; }
  update(dt)     { if (elapsed >= turnAt) stage.turnSeason(landing, { seconds: end - turnAt, near: .5 }); }
}
```

- **Pace.** The change takes 17 s now, but nearly all that is on screen is over in 6. Fit it into about 10, with half of that for the land in view, and let each place take longer. `turnArrival` and `seasonAge` hold the same formula twice and must change together. The parts of trees, grass, ponds and snow each have their own seconds to match.
- **It is very dark.** At 3.3 s hardly anything can be seen (**seen**). Give the moon more light while the season turns, or most of the change is lost.
- **Winter to winter.** This works already, footprints included (**seen**), but blood and old tracks vanish when the land is swapped. Let fresh snow cover them first.
- **Winter to no winter.** The snow over the sword melts first. Blood that lay on it fades with it.
- The patch around the sword is kept, but its snow depth comes from the new seed. Keep the old depth there, or the sword jumps.
- Keep it calm for people who ask for reduced motion.
- **Sound:** freezing, melting and snow sliding off the trees are there. They have to sit under the score.
- Build and review it in the fixture first: die there, then **Play again?**. The fixture has no such scene today because it is no campaign.

## 6. Loading (open)

- Winter links 13 more programs than a normal game (282, was 269). Prepare them in every run, since any restart can bring winter. Measure what that adds, above all on a phone.
- The 265 KB of snow sounds load when a land can have snow. Fetch them before the first restart that needs them.
- Check graphics memory. The two maps around the player alone take about 12 MB. Phones close pages that use too much.

## 7. Look at everything winter has never met

The fixture has only met ordinary waves. The start of the chimera fight looked and ran well. Still to be seen:

- Both bosses to the end, their deaths and remains, the centipede's crawl and its trail.
- Every gift: bombs and their scorch marks, gloves, the whirlwind, the armbands' steam, the feather cloak, the wheellock.
- The AI partner and online play: a second pair of boots leaving marks, a revival, a dropped line.
- The loss of an oak in winter, the keeper leaving, the fairy's light on snow at night.
- Every hour of the day: can enemies, arrows and health still be read against bright snow at noon?
- A phone, upright and on its side.
- Many waves without moving far: the marks never fill in, so the clearing may end up trodden flat and red. If so, let snowfall slowly heal old marks.

## 8. Winter ambience (may come later)

Steps, slides, ice and falling snow have sounds of their own. The wind is the summer wind. A quieter, colder one would do most of the work.

## 9. Release

1. All of the above reviewed in the fixture, now a wintry campaign rather than an open field.
2. Tests: the season of a seed, a run reopened in winter, a restart in each of the four directions, the surface helper. A run without winter stays the same picture to the pixel.
3. The full checks: tests, both builds, the bake check, `render-profile.mjs`, a full run and an online run with `tools/qa`.
4. Put the share of wintry runs in one constant. Zero switches winter off again without undoing anything.
5. Update `README.md`. Keep the fixture for the sliders and **Measure**, and make sure that its controls stay out of the published game.

## Order

1 first, because its answer may change how the snow is drawn. Then 2, 3 and 4, which do not depend on each other. Then 5, which needs them. Then 6 and 7, and 9 last.
