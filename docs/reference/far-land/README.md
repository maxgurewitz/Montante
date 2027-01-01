# Pictures for the far land

The style that the far land (`?fixture=vista`) should have. Take the land, the
light and the weather from them, not the people or buildings.

| Picture | What to take from it |
| --- | --- |
| `friedrich-watzmann.jpg` (C. D. Friedrich, *The Watzmann*, 1824–25) | One pale, leaning, uneven summit. Darker, greener hills before it, each layer clearly apart from the next. |
| `painter-in-the-mountains.jpg` (painter not known to us) | Peaks with one long and one steep side. Cloud that swallows a mountain's shoulder. One sunlit patch among shadow. |
| `bierstadt-in-the-mountains.jpg` (A. Bierstadt, *In the Mountains*, 1867) | Sheer walls beside still water, thin tall falls, a gap in the clouds that pours light into the valley. |
| `bierstadt-storm-in-the-rocky-mountains.jpg` (A. Bierstadt, *A Storm in the Rocky Mountains, Mt. Rosalie*, 1866) | Nearly black storm cloud against blazing light, golden cliffs, a summit high above the clouds. |

And for the sea:

| Picture | What to take from it |
| --- | --- |
| `sea-rose-cliffs-in-mist.jpg` (signed Guy Rose) | Green-blue water that the light shines through under each crest, long lines of white breakers, layered cliffs that fade into bright mist. |
| `sea-cave-in-a-storm.jpg` (painter not known to us) | Heavy dark green swell, spray thrown high off the rocks, slanting light through rain. |
| `sea-harbor-by-moonlight.jpg` (painter not known to us) | A broken road of moonlight, a dark bar of cloud across the moon, warm brown night. |
| `sea-ships-between-headlands.jpg` (painter not known to us) | Calm olive water, a sunlit golden headland, great soft banks of warm gray cloud. |

And for color, trees and hills:

| Picture | What to take from it |
| --- | --- |
| `cole-schroon-mountain-after-a-storm.jpg` (T. Cole, *View of Schroon Mountain, After a Storm*, 1838) | A storm that parts around a dark summit, mauve and salmon clouds, slanting rain with the sun in it, one far ridge in gold. Also a guide for autumn. |
| `church-heart-of-the-andes.jpg` (F. E. Church, *Heart of the Andes*, 1859, a detail) | A huge white dome far behind brown and violet ridges, each paler than the one before it. |
| `wood-with-a-stream.jpg` (painter not known to us) | Dark trees that frame a bright gap with water in it. |
| `ford-below-the-hills.jpg` (painter not known to us) | Violet hills under soft white cloud, and trees with airy, separate clumps of leaves. |

## How the weather works

One clock moves everything: `src/vista/drama.ts` turns seconds into one moment of a storm that goes round in 264 seconds (calm, gathering, storm, clearing).

```ts
const now = dramaAt(clock)            // wind, cover, rain, swell, lightning, the shaft of light …
farLand.update(now)                   // sea, sky, woods, snow, mist
meadow.weather = onMeadow(dramaAt(clock - 1.6))   // the same gust, a little later

// While the view is up, and never otherwise:
each frame: paint half of the far land into a small picture; show the last whole one, turned to the camera
if (most frames come late) picture.size *= .86
```

- The sea has waves with a real height. The ray of each pixel goes on until it meets one. `coast.webp` says how far the shore is, so that they turn to it, stand up and break.
- `skyline.webp` says where the snow is that the wind tears off.
- The test page tells how many pictures a second there are in the fight, in the raised view and in between.
