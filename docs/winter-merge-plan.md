# Winter in the normal game

Winter is part of every ordinary run. This says how it fits in, and what is still to be done. The `winter` fixture stays as a place to look at it with sliders.

**The rules know nothing of it.** Winter is seen and heard. It never changes damage, speed or what an enemy does.

## The year

Each season lasts five waves and ends when its boss falls. The season is worked out from what every game has anyway, so nothing more is saved or sent, a reopened run has the right season, and two players online see the same one.

```ts
const wintry = (first(seed) + floor((wave - 1 + bossFallen) / 5)) % 4 === 3;
```

A run is equally likely to begin in any season. So a quarter of all runs begin in winter, and a quarter of all waves are fought in it. Spring, summer and autumn look alike for now.

## Who changes the season

| When | What happens |
| --- | --- |
| A boss falls | It spreads from the body for 20 seconds. The sky races through one whole day and ends at the hour it began. Clouds fly past |
| **Play again?** leads to another season | The new land fades in still in the old season. Then the other one spreads out from the sword, in the 10 to 12 seconds until the run begins |
| **Play again?** leads to the same season | Blood fades overnight, and in winter fresh snow lies on the new land |
| A saved run, a room online, the title | The season is simply there |

With reduced motion the sky keeps its pace.

```ts
followSeason() { if (season.wintry !== inWinter()) stage.turnSeason(whereTheBossFell); }  // every frame
stage.plant(land)      // the snow is one object for all lands; it only settles anew
stage.rehearseWinter() // while loading, in every run, since any run can come to it
```

## Things on the ground

Snow is up to 17 cm deep, and hides what lies on the soil.

| What | Now |
| --- | --- |
| Reward cloth and gifts | The keeper sweeps a place clear as the cloth unrolls |
| The fallen sword | It lies in a trench down to the soil |
| Roof of the lift | Carries the snow that lay there |
| Pools of acid | Eat a hole and lie in it |
| Shadows of shots, ring of a slam | Lie on top of the snow |

## Still to be done

- **Speed.** It has not been measured on a phone or any real graphics card. The fixture's **Measure** button times a picture. Suspects are the `discard` in the snow's shader, the texture reads for each of its vertices, and the edge-shade plane.
- `Stage.adapt` takes a phone in Low Power Mode, which caps the page at 30 frames a second, for a slow one and lowers the resolution for nothing. This is so in every season.
- Look closely at what winter has hardly met: the centipede, bombs and their marks, every gift, the partner's boots, broken weapons and small parts of bodies on the ground, noon light, phones.
- Marks never fill in. After many waves in one place the snow may end up trodden flat and red. Snowfall could slowly heal them.
- A colder, quieter wind.
- Looks of their own for spring, summer and autumn.
