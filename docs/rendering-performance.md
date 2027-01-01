# Rendering performance

How we find and remove stutter in the renderer, mostly on a machine without a graphics card. For whoever works on it next.

## What a frame has to pay for

A smooth frame on a phone has 16.7 ms at 60 Hz. Four kinds of work go over that, and each needs its own remedy.

| Work | When it hurts | Remedy |
| --- | --- | --- |
| **Preparing pipelines.** The driver finishes a shader for one combination of program, vertex layout, blending and target format. | Once, the first time something appears. | Draw it while loading. |
| **Making and uploading buffers and materials.** | When several things appear in the same frame. | Make them while loading and use them again. |
| **Submitting draws.** Uniforms, sorting and state changes, on the CPU. | Every frame, with every object. | Fewer draws. |
| **Shading pixels.** | Every frame, wherever layers overlap. | Smaller or fewer layers, simpler shaders, lower resolution. |

The first two make single long frames. The last two make everything slow. So start by asking which of them you are looking at: a hitch on the first kill, or a crawl while bodies cover the ground?

Two things make this renderer unusual:

- Characters are made of **Gaussian splats**: many overlapping quads, one large shader, and depth written by the fragment shader. That rules out most early depth rejection, so overlap is expensive.
- That shader is compiled in **many variants** through `defines` (species, wounds, cut sections, blood). Any of them can turn up for the first time in the middle of a fight.

## Resolution that follows the frame rate

`src/view/sharpness.ts` gives up pixels when frames come late. Not every browser tells how long the graphics card took, so late frames may just as well come from the processor or from a phone that saves its battery. Each change therefore has to prove itself, and a blurred picture has to be at least 15% faster to be kept:

```ts
every(2 seconds) {
  if (onTrial && slower) { undo(); wait *= 2; }
  else if (slow && !pixelsAreNotToBlame && !atLowest) lower();
  else if (wentDown && !clearlyFasterThanBefore) restore();   // if it holds: pixelsAreNotToBlame, for some minutes
  else if (fast || rested(wait)) raiseOnTrial();
}
```

## The frame of a kill

Where the blade goes through is only known when it lands, but most of the work can be done before. While loading, `src/skinCells.ts` sorts the samples of every part into cells, and picks a third of each cell to stand for the rest. The cut is made on the blade's own plane:

```ts
for (const cell of part.cells) {
  if (besideTheBlade(cell)) sides[side].add(cell.sum);      // nothing to look at
  else for (const sample of cell.few) outline.add(sample);  // ends up as two dozen corners
}
```

Loading draws every half that a cut can leave, made by the same `CorpseStore.half` that a kill uses. A half is not drawn like the living part: its shape, its shader and the eyes on it can all differ, and one that was missed froze the first cut for a quarter of a second.

The steel is bloody at once. The drops that fly back at the fighter land one frame later, one blow at a time.

## Measuring without a graphics card

Frame times from a software renderer say nothing about a phone. What does carry over is the work that is asked of the driver, and to some extent the time the CPU spends asking.

`tools/qa/game.mjs` runs the real game in headless Chromium on a clock that the script controls. Around that, two tools watch the WebGL functions from before the page loads:

| Command | What it reports |
| --- | --- |
| `node tools/qa/render-profile.mjs [wave] [seconds]` | Plays from a wave. Lists every first draw and linked program after loading, the longest frames, and where the CPU time went. |
| `node tools/qa/render-kills.mjs [enemies] [blows]` | Cuts down several enemies in one frame, again and again. Reports the time, new buffers and uploads, and what building the bodies spends its time on. |

Both finish in about a minute and leave out the drawing itself. The idea, which lives in `tools/qa/render-support.mjs`:

```ts
// Before any game code runs
for (const draw of ["drawElements", "drawElementsInstanced", ...])
  replace(WebGL2RenderingContext.prototype, draw, (original, args) => {
    const pipeline = [program, vertexLayout, blending, colorMask, targetFormats];
    if (!seen.has(pipeline)) { seen.add(pipeline); frame.firstDraws.push(name(program)); }
    frame.draws++;
    if (rasterize) original(...args);   // off for long runs
  });
// Likewise: linkProgram, createBuffer, bufferData, createVertexArray

for (const frame of play(wave)) report(frame.cpuTime, frame.firstDraws, frame.links, frame.buffers);
```

Other tools, and what each can tell you:

| Tool | Good for | Not good for |
| --- | --- | --- |
| Counting WebGL calls | Late pipelines, uploads, number of draws. Exact and repeatable. | What a draw costs. |
| Chromium's CPU profiler (`Profiler` over CDP) | Which function fills a long frame. Read *inclusive* time under one root such as `DeathFX`. | Anything on the GPU. |
| Arm's offline compiler (`malioc`) | Comparing two versions of a shader. | An iPhone. It models Mali chips. |
| Projecting the splat quads | Overlap per object. | Exact pixel counts, since quads include transparent corners. |

For a problem that depends on many things happening at once, build that moment instead of waiting for it in play. That is what `render-kills.mjs` does, with the same random numbers every time, so that two versions can be compared. It uses the game's own classes, so it has to follow when `DeathFX` or `Remains` change.

## What we found and changed

All times are CPU time on a development machine, not a phone. They come from the first versions of the tools. Expect other times on another machine or in another run, but the same counts.

### Shaders were linked, but never drawn

Wounds, blood and severed bodies were compiled while loading, but first drawn in the fight. Worse, the pass that was meant to draw enemies early used a scene without lights. Three.js puts the number of lights into the program key, so it prepared programs that the game never used.

Now everything is drawn once behind the loading screen, in the real scene or under copies of its lights:

```ts
async function prepareShaders() {
  link(everyVariant);
  rehearse(variants, onRealGeometry, underSceneLights);  // hidden and empty things are shown for one draw
  rehearse(shadowMask); rehearse(pondReflections); rehearse(bladeWakes);
  rehearse(scene);                                       // with the keeper's lift in it
  for (const enemy of previews) killUnseen(enemy);       // warms the code and the shadows too
  stainFighterAndWash();                                 // blood that flies back is slow the first time
}
```

| First draws after the loading screen | Before | After |
| --- | --- | --- |
| New game, wave 1 | 47 | 0 |
| Wave 6 | 34 | 0 |

See `src/view/warmup.ts`, `src/rehearsal.ts` and `src/impactPrograms.ts`.

The number of lights in the scene must never change. Three.js puts it into the key of every program, even of those that use no lights, so the lamp of the keeper's lift once made 73 exact copies. Its spotlight now stays in the scene all the time, dark while the lift is away.

The rehearsal must not hold the page still, or the browser says that it has stopped responding. So `src/pace.ts` draws a few objects at a time and waits for the card with a fence instead of reading a pixel back. With drawing in software, the longest freeze while loading went from 10.3 seconds to 0.35.

### Every body was built from scratch

A death made new cut skin, wound faces, broken bones, organs, blood and a skeleton. The broken bones alone took about 40% of the time, since each was modelled again splat by splat.

`src/corpseStore.ts` now keeps all of these. It is filled and drawn once while loading, and a body gives its parts back when it is gone.

```ts
class CorpseStore {
  skin(source) { const skin = shelf[shaderKey(source)].pop() ?? clone(source); return refill(skin, source); }
  giveSkin(skin) { shelf[shaderKey(skin)].push(skin); }  // never disposed, so its program stays warm
}
```

| Four kills in one frame (median) | Before | After |
| --- | --- | --- |
| CPU time of that frame | 23 ms | 11 ms |
| New GPU buffers | about 255 | 0 |

### The fighter's hidden layers were lit

A fighter is made of about 86,000 splats at the usual distance, and most of them lie behind others. Each writes its own depth, so the card lit them all. `src/solidFront.ts` now draws the depth of the solid ones first:

```ts
front.draw(bodies);        // depth only, into a target of its own
// then in the shader of the picture, before any light
if (frontKnown && depth > frontAt(pixel) + 0.001) discard;
```

Only splats that are at least 99.5% solid count as cover, so soft edges still blend. Each splat also works out in the vertex shader which of the eight blood marks reach it, and its pixels look at no others.

On an M1 Max, in eight moments of wave 23, the depth pass saved 1.1 to 6.6 ms a picture, 3.5 on average. What the fighter costs went from about 5.8 to 2.3 ms. Compare them in turn, many times over: the card changes its clock, and single measurements differ by more than that.

### So were those of beasts and bodies

The same pass now covers every beast whose skin is made of splats, alive, wounded or cut apart. Hair, feathers, eyes, the rim of a splat and whatever a wound has opened don't count as cover. The lion is left out: its soft mane is drawn along with its skin, and would show the meadow through it.

Three smaller things go with it. A splat that lies wholly in the other half of a cut part is dropped in the vertex shader. Each splat knows which of the six wounds reach it. Skin that has withered away is discarded before it is lit. Each of these is hard to tell from noise by itself.

| M1 Max, whole picture | Before | After |
| --- | --- | --- |
| Six bodies and four wounded: jackals | 25 ms | 18 ms |
| The same with bulls | 22 ms | 14 ms |
| The same with vultures | 17 ms | 13 ms |
| The elder centipede, close by | 84 ms | 30 ms |
| Six moments of wave 23, average | 17.6 ms | 15.7 ms |

It costs the CPU about 1 ms a picture in wave 23, and 52 more programs while loading.

`CorpseStore.skin` refills the uniforms of a used skin. It must leave alone those that everybody shares: it once emptied the depth of this pass, and every beast vanished.

### What it costs

Loading in the software renderer went from about 29 to 54 seconds, nearly all of it from drawing the shaders. A real graphics chip is far quicker at this, but nobody has timed it on a phone. The store also holds its parts in memory for the whole session.

## Rules for new effects

- **Anything that can appear in a fight has to be drawn while loading.** Add it to `prepareShaders`. A new `define`, vertex layout, blend mode or target format is a new pipeline, even with the same shader.
- **Rehearse under the lights of the real scene.** A light that comes or goes changes the programs of everything.
- **Draw it with real geometry and all of its textures.** An empty draw range or an instance count of zero draws nothing, and so prepares nothing.
- **Don't create buffers or materials during a fight.** Take them from a pool, and fill the existing uniform objects instead of replacing `material.uniforms`. Three.js and the shadows hold on to them.
- **Reset whatever you reuse**, including `onBeforeRender`. `tests/corpse-store.test.mjs` compares a body made of used parts with a new one.
- **Keep the brushwork's scale in mind when sharing a model.** The splat shader derives detail from a splat's local radii, so model it near its real size and scale it only a little.

## Checking a change

1. Run `render-profile.mjs` for a new game and for later waves. It should find no first draws and no linked programs after loading.
2. Run `render-kills.mjs` on the old and the new code, one after the other. Running both at once inflates the times.
3. Look at the very first occurrence separately. A warm-up run hides exactly the hitch you are after.
4. Render the same moment on both versions with the same world and random numbers, and compare the pictures.
5. Look for WebGL errors with drawing turned on, run `pnpm test` and `pnpm build`, and time the loading screen.
6. Play it on a phone.

## Traps

- **Key pipelines by the target's formats, not its framebuffer.** Resizing makes a new framebuffer. Our first profiler counted those as new pipelines and gave wrong numbers.
- **Linked doesn't mean ready.** We believe that iPhones finish a pipeline at its first draw, because Metal needs the layout and target formats for it. No phone has confirmed it here.
- **Undrawn spares go to the top of the pile.** If the rehearsal takes more from a pool than was drawn, the first fight gets the parts that weren't.
- **Conservative depth won't help.** `malioc` rejects it for the Mali chip we tried.

## Still open

- **Splats of the beastfolk.** Their skin was one closed surface of 160,000 to 310,000 triangles an animal, near or far. Since it is drawn as splats, an animal takes 33,000 to 81,000 triangles up close and 9,000 to 27,000 from nine metres on. Splats cover pixels more than once, though. In a software renderer that was quicker at the usual distance and slower close up, and nobody has timed it on a graphics chip.
- **Settled bodies.** Physics runs for a fixed four seconds, even if a body lies still sooner.
- **Many skeletons at once.** Bodies that fall together also turn to bones together.
- **Not covered by the rehearsal:** putting on the feather cloak at the lift. The partner's lift and the closing scenes haven't been checked.
- **A phone.** None of this has been profiled on one. Safari's Web Inspector on a connected Mac can record its frames.
