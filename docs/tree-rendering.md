# Better trees: research and proposal

How games draw trees with thousands of leaves cheaply, and what Montante should do about its oaks. The proposal is on trial in the fixture **New oaks** (`src/crown.ts`). The game itself still has the old ones.

Researched December 2026.

## How far to trust this

- **Block quotes are word for word.** They come from pages we could open and read.
- **Everything else from the web was read as search excerpts.** The research environment blocks most sites, so those facts are paraphrased and carry a label. Open the link before relying on a detail.
- **No timing here comes from a phone.** Counts of our own trees are exact where it says so. Costs are reasoned from the code.
- Labels: **[read]** the page itself, **[excerpt]** a search excerpt, **[community]** a forum, blog or guide, **[ours]** our code or our own inference.

## The short version

1. **Our problem is not the usual one.** Most research is about forests: thousands of trees, most of them far away. Our camera looks down from about 15 metres and usually shows one to three oaks. Tricks for distant trees would gain us little.
2. **Our leaves are expensive per pixel.** Each one goes through the large shader made for characters, which stops the graphics chip from skipping hidden leaves.
3. **They also look flat.** Every leaf is lit by its own tilt, so the crown reads as confetti rather than as a round, leafy mass. And the trees ignore the wind that moves the grass.
4. **One change addresses both.** Give leaves their own small, solid shape and simple shader, and light them as parts of the crown.
5. **We already have the hard part.** The baked light in the oaks stores, for every leaf, how much light arrives and from which side.

## 1. What an oak costs today [ours]

![A summer oak in the game today: golden leaves of even brightness, with little light and shade across the crown](reference/oak-today.webp)

| | |
| --- | --- |
| Pieces per oak | 21,714 to 22,045 (exact, for the three models) |
| Of which leaves | at most 12,870 |
| Triangles per oak | about 44,000, two for each piece |
| Oaks kept ready | 9, of which the camera usually sees 1 to 3 |
| Size of a leaf on a 720-pixel-high picture | about 10 by 5 pixels |
| Layers of leaf boxes over the crown | about 6 to 8 (estimate) |

The triangles are not the problem. The pixels are. For every pixel of every leaf box, `src/splats.ts`:

- intersects the view ray with an ellipsoid, although the leaf is flat;
- computes a depth of its own (`gl_FragDepth`);
- throws pixels away (`discard`) outside the ellipsoid, outside the leaf picture and around the fighter;
- blends the rest, and works through light meant for fur, steel and wounds.

The guide for Vulkan, the graphics interface used on most Android phones, warns against exactly this. **Summary:** phones save work by finding out early which pixels are hidden, and two shader features prevent it. **Why it matters here:** our leaves use both, so a leaf at the back of the crown is probably paid for in full even when others cover it.

> Avoid using `discard` or writing to `gl_FragDepth` in your shaders unless absolutely necessary, as these operations can force the GPU to disable "early" depth testing and wait for the fragment shader to finish before it can determine visibility.

— [Vulkan Guide, Tile Based Rendering Best Practices](https://docs.vulkan.org/guide/latest/tile_based_rendering_best_practices.html) [read]

Also, a leaf of 10 by 5 pixels is too small to show its veins. We pay for detail that nobody can see.

## 2. What the best games and engines do

### Solid leaves instead of see-through cards

For decades a leaf was a picture on a transparent card. The newest engines model it as real, solid geometry.

- **Unreal Engine 5.7, Nanite Foliage.** Repeated branches are stored once as parts, bones move them in the wind, and distant leaves turn into pixel-sized voxels. Epic still calls it experimental. [excerpt: [Epic](https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-foliage)]
- **Fortnite** is said to model every leaf and draw it with an opaque material. [community: [Hacker News](https://news.ycombinator.com/item?id=39422457)]
- Guides put see-through materials between 20% dearer and twice as dear as solid ones. The figures disagree, and none is Epic's own. [community: [StraySpark](https://www.strayspark.studio/blog/nanite-foliage-ue5-complete-guide)]

**For us:** the voxels need hardware features that browsers lack. The lesson about solid leaves carries over completely, and phones benefit most.

### Lighting the crown as one soft mass

This is where most of the beauty comes from, and it costs next to nothing. Each leaf borrows the direction of the *crown's* surface, not its own. One side of the tree is then sunny, the other shaded, and the leaves become texture on a round form.

- Artists copy these directions from a sphere or a simple hull. The look is compared with Breath of the Wild. How Nintendo did it is not confirmed. [community: [Polycount](https://polycount.com/discussion/209623/smooth-foliage-like-in-breath-of-the-wild-europa-by-helder-pinto-mini-tutorial)]
- The same thread recommends darkening the inside and underside of the crown.
- **Crysis** already stored that darkness in the model beforehand and approximated light shining through leaves. [excerpt: [GPU Gems 3, chapter 16](https://developer.nvidia.com/gpugems/GPUGems3/gpugems3_ch16.html)]

**For us:** the best return of anything here. Our bake already holds the darkness and the direction.

### Fewer, larger leaves

Pixar described this in 2007: remove leaves at random and enlarge the rest, so that the crown stays equally full. [excerpt: cited in [this review](https://hal-lirmm.ccsd.cnrs.fr/lirmm-01925641/document)] The three.js tree generator EZ-Tree does it too. **Summary:** all its versions of a tree share one skeleton, and the simpler ones have fewer, bigger leaves. **Why it matters here:** it shows the trick working in three.js, and it would give us a lighter tree for slow phones.

> All levels are meshed from the same skeleton, so the tree's silhouette stays consistent across switches — distant levels just use fewer ring segments and fewer (but larger) leaves.

— [EZ-Tree](https://github.com/dgreenheck/ez-tree) [read]

Its own example keeps every second leaf and enlarges it by 1.4, which leaves the total area nearly the same.

### Wind in layers

Crysis bent the whole plant and added a fine flutter on top, using cheap waves worked out for each corner of the model. [excerpt: [GPU Gems 3, chapter 16](https://developer.nvidia.com/gpugems/GPUGems3/gpugems3_ch16.html)]

**For us:** the grass already has gusts (`gustAt` in `src/meadowRender.ts`). The oaks only move when struck.

### Impressive, but not for us

| Technique | What it does | Why not here |
| --- | --- | --- |
| **Flat pictures of distant trees** (octahedral impostors) | A three.js demo shows 200,000 trees. [community: [forum](https://discourse.threejs.org/t/a-forest-of-octahedral-impostors/85735)] | Our trees are close, break, and change with the seasons. |
| **Trees grown by the graphics chip every frame** (AMD, 2025) | A forest in 3.13 ms, from kilobytes of code instead of 34.8 GiB. [excerpt: [paper](https://gpuopen.com/download/Real-Time_GPU_Tree_Generation.pdf)] | Measured on a large desktop card. Needs work graphs, which browsers don't have. |
| **Trees from photographs as Gaussian splats** | Lifelike, and [moving them in wind](https://arxiv.org/abs/2609.17810) is being studied. [excerpt] | Many soft layers, which is our present cost problem, only larger. |

## 3. The options

| | Looks | Speed | Work and risk |
| --- | --- | --- | --- |
| **A. New light only.** Keep the leaves, light them as a crown. | Much better | About the same | Small |
| **B. Solid leaves with the new light.** | Best | Much cheaper per pixel, by our reasoning | Medium: breaking, seasons and falling leaves have to follow |
| **C. Clump cards.** A few hundred cards, each a picture of a spray. | Soft and painterly, but repetitive up close | Good, though cards still need `discard` | Medium, plus new art |
| **D. Pictures of whole trees.** | Poor at our distance | Best for forests | Large, and wrong for this camera |

**We recommend B, reached through A.** The light from A is reused in B, so nothing is wasted, and we can judge the look before the larger step.

## 4. The proposal

### Step 1: light the crown as a mass

```ts
// Worked out once for each leaf, not for each pixel
function lightLeaf(leaf, sun, sky) {
  const crownSide = normalize(leaf.bake.direction);        // already baked
  const facing = normalize(mix(leaf.ownTilt, crownSide, 0.7));

  const direct  = wrap(dot(facing, sun)) * leaf.bake.sunVisible;
  const through = max(0, dot(-leaf.ownTilt, sun)) * leaf.bake.sunVisible;  // glow

  return leaf.color * (warmSun * direct + coolSky * leaf.bake.sky)
       + yellowed(leaf.color) * through;
}
```

What you would see: a bright, warm sunny side, a cool shaded side, a dark inside that gives depth, and leaves that glow where the sun shines through. The remaining 30% of each leaf's own tilt keeps some sparkle.

### Step 2: solid leaves

```ts
const sprig = mesh(threeSmallLeaves, { triangles: 12 });    // a real outline, no picture
const leaves = instanced(sprig, oak.sprigs);                // about 4,300 instead of 12,900

const material = {
  opaque: true,                         // no blending
  vertex:   [pose, season, wind, lightLeaf],
  pixel:    color => fog(color),        // no discard, no depth of its own
};
```

- About 52,000 triangles per oak for the leaves, against 26,000 now. With so few oaks in view that is a good trade for much cheaper pixels.
- **The see-through hole around the fighter** now throws pixels away. Instead, sprigs in front of the fighter shrink to nothing.
- **A felled tree** is now cut by discarding pixels. Instead, each sprig belongs to the stump or to the crown.
- **Falling leaves** use the same leaf shape, so that nothing changes when one comes loose.
- Trunk and branches keep their present shader. They look good, and there is little overlap in them.

### Step 3: shape and movement

- **Clumps.** Gather the sprays into some 25 to 40 rounded clumps with gaps between them, as an oak grows. Shift the colour slightly from clump to clump.
- **Wind.** Use the gusts of the grass, so that one gust visibly crosses the meadow and then the tree:

```ts
function sway(leaf, time) {
  const gust = gustAt(tree.position, time);                 // the grass uses this too
  return gust * leaf.height ** 2 * 0.03                     // the tree leans
       + gust * leaf.reach * wave(time + leaf.branch)       // branches swing
       + leaf.ownTilt * flutter(time, leaf.id) * 0.01;      // leaves tremble
}
```

- **Slow phones** get every second sprig, enlarged by 1.4.

### A question of taste

Our oaks are golden in summer too, over green grass. Should they turn green in summer, so that autumn feels like a change? With the new leaves that would be only a colour.

### What must not change

- **The rules.** Trunk position, thickness, cutting and falling stay as they are, so new shapes may only touch twigs and leaves. The branches draw from the same random numbers, so this needs a test.
- **The seasons:** blossom in spring, thinning in autumn, a few withered leaves and snow in winter, and the way one season turns into the next.
- **No red leaves.** That colour belongs to blood.

### Risks

| Risk | Answer |
| --- | --- |
| **Hard, flickering edges.** Leaves now have soft rims, and the game draws without edge smoothing. | The main visual risk. Judge it in motion in step 2. Leaves can keep a minimum width on screen, or the leaf pass can get edge smoothing. |
| **Too tidy.** Overdone crown light makes trees look like balls of wool. | A slider for the 0.7 in the fixture. |
| **The bake is coarse.** It stores only 16 steps per value. | Smooth it over each clump, or bake it finer. That adds some kilobytes. |
| **Less gain than hoped.** Trees may not be what slows a phone. | Measure before step 2, and stop after step 1 if so. |

## 5. What the trial does

All three steps are in the fixture, with a switch between old and new oaks. Where it went beyond or away from the proposal:

- **The branches are new as well.** 28 clumps are set out over a wide dome, and a bough grows to each from the unchanged trunk.
- **The sun is followed through the crown** instead of baked. A coarse grid knows how thick the foliage is, and one oak at a time is lit anew when the sun has moved.
- **Two leaf shapes.** Lobed ones within 11 metres of the camera, simpler ones beyond. A crown farther off has fewer, larger leaves.
- **Oaks are green in summer**, gold to amber in autumn, and a third of them blossom in spring. Leaves and petals drift down and lie under the tree.
- **Winter comes with the wind.** Gusts strip a crown clump by clump. A quarter of the leaves fly, each rocking or tumbling in its own way, and lie on the ground until the snow covers them. The others curl up unseen on the twig, since all of them in the air looked like a curtain. The frost comes last.
- **Cost in a software renderer:** the oaks took 51 ms of a summer picture instead of 151, and 59 instead of 62 in winter. No phone has been measured.

Still to do before it could replace the old oaks: draw it while loading, as `rendering-performance.md` asks, and measure it on a phone.

## 6. Order of work

1. **Fixture.** One oak up close, one at game distance, all four seasons, day and night, with a switch between old and new.
2. **Measure on a phone.** With and without leaves, to learn what they really cost.
3. **Step 1** in the fixture. You judge the look.
4. **Step 2**, compared by pictures and by time on the phone.
5. **Step 3**, then merge everything and remove the fixture.

The aim: clearly nicer at first glance, leaves at half their present cost or less, and no change to play.

## Sources

- [Vulkan Guide: Tile Based Rendering Best Practices](https://docs.vulkan.org/guide/latest/tile_based_rendering_best_practices.html) (read in its [source](https://github.com/KhronosGroup/Vulkan-Guide/blob/main/chapters/tile_based_rendering_best_practices.adoc))
- [EZ-Tree](https://github.com/dgreenheck/ez-tree)
- [Epic: Nanite Foliage](https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-foliage)
- [Hacker News on Fortnite's trees](https://news.ycombinator.com/item?id=39422457)
- [StraySpark: Nanite Foliage guide](https://www.strayspark.studio/blog/nanite-foliage-ue5-complete-guide)
- [GPU Gems 3, chapter 16: vegetation in Crysis](https://developer.nvidia.com/gpugems/GPUGems3/gpugems3_ch16.html)
- [Polycount: smooth foliage](https://polycount.com/discussion/209623/smooth-foliage-like-in-breath-of-the-wild-europa-by-helder-pinto-mini-tutorial)
- [Review citing Cook et al. 2007 on removing and enlarging leaves](https://hal-lirmm.ccsd.cnrs.fr/lirmm-01925641/document)
- [A forest of octahedral impostors](https://discourse.threejs.org/t/a-forest-of-octahedral-impostors/85735)
- [Real-Time GPU Tree Generation](https://gpuopen.com/download/Real-Time_GPU_Tree_Generation.pdf)
- [Wind on Trees](https://arxiv.org/abs/2609.17810)
