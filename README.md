# Ashen Vigil

A dark-fantasy survival game with a pulled-back, oblique third-person camera built with TypeScript, Three.js and pnpm. An armored swordsman fights horned beasts among the ruins of an abbey under an eclipse.

[Swordsman fit study](docs/swordsman-fit.png) · [Landscape gameplay](docs/landscape-gameplay.png)

The front and side fit views show the body with the arms relaxed and the sword and cloak hidden. The third view shows the normal shoulder carry.

## Play locally

Use Node.js 22.12 or later and pnpm 10.

```sh
pnpm install
pnpm dev
```

Open the URL printed by Vite. On a phone connected to the same Wi-Fi, use the network URL and turn the phone to landscape. WebGL 2 is required. To type-check and bundle the game, run `pnpm build`. Use `pnpm preview` to serve the bundle.

## QA fixtures

On the development start screen, choose **Chimera boss** under **QA fixture** and enter battle to start at wave five with full health. From pause, **Main menu** keeps the run suspended in the current tab. **Resume game** continues it. **New game** starts the selected scenario after confirming replacement of an active run. **Normal game** starts at wave one.

For a bundled mobile QA session, run `pnpm build` followed by `pnpm build:qa`, serve `dist`, and open `/qa/`. The production entry page omits the picker.

## Controls

| Action | Touch | Keyboard and mouse |
| --- | --- | --- |
| Move | Left stick | WASD |
| Aim and swing | Push the right stick toward the target | Arrow keys |
| Cancel a windup | Slide the right stick back to center before the cut | Shift |
| Strike again | Flick again once the sword is ready | Press an arrow or Space again once ready |
| Turn the camera | Drag across the battlefield | Drag across the battlefield |
| Pause or resume | Top-right button | Escape |

Holding the movement stick out builds from a walk to a 7.5 m/s sprint. Short wind wisps form at the shoulders near top speed. A sharp change of direction at speed sends the runner into a low skid before the boots regain traction. Boot push-offs throw dirt backward with each stride, and the outside foot sprays grit outward when it plants for a sharp turn. A forward cleave carries that run into the cut, while a strike across or against your momentum takes a longer plant. A standing swing has its own windup and shorter step. Aim more than 60 degrees away from your facing to spin into the strike. Both hands stay on the hilt as the blade crosses the target and settles on the opposite side. Fast cuts close to the ground lift dust and grit along the path of the blade, even from a standstill.

Enemies telegraph their attacks. Step out of reach during the windup, then close the distance as the blade swings. Clearing a wave restores 12 health. Later waves bring larger packs, quicker pursuit, and tougher beasts.

## World and rendering

The abbey is the starting landmark. Walk in any direction to explore the seeded landscape. Nearby terrain streams as you travel, and returning to a location reproduces its scenery. Set the terrain seed with a URL such as `/?seed=848`.

Characters, architecture, vegetation and airborne blood are built from procedural anisotropic Gaussian primitives. A custom shader projects each ellipsoid into screen space, evaluates the Gaussian footprint and shades it under the eclipse. Sword hits send a directional spray from the point of contact. After dismemberment, blood drips from the low edges of the moving cut surfaces and pools where it lands. The flow tapers as the body settles. The thin films have translucent margins and view-dependent sky and brazier reflections. The cape uses a shoulder-pinned cloth grid with gravity, air resistance, and collision against the body, sword, and ground. Its motion deforms the Gaussian splats and carries blood marks with the fabric. The sky and ground use procedural shaders. On a killing hit, the game records the three-dimensional path of the blade through the posed enemy. Parts crossed by the edge split along the cut plane, and the surviving joints carry each piece into the ragdoll. The swordsman's joints and armor are fitted to a 1.90 m adult MakeHuman body. Exposed arm surfaces come from the same body mesh, and the face uses a compact adaptation of a credited head scan. The game makes no external asset requests at runtime. The [visual references](references/README.md) include two publisher samples of Berserk's interior artwork and five covers.
