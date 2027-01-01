# Sources and credits

[art-credits.txt](art-credits.txt) lists the makers of every recording, scan, texture and voice in the game, with their licenses. The game itself doesn’t publish it.

Where the shapes and surfaces of the characters come from. The production build generates its characters and animations from TypeScript.

## Anatomical base for the body

The swordsman's skeleton and armor fit use the CC0 MakeHuman HM08 body with its young adult male target, normalized to a standing height of 1.90 m. The fitting process uses the joint vertex groups and skin weights accompanying that mesh. The gloves use the same hand topology, with the thumb and finger joints posed around the sword grip before baking the leather seams and contact shadows. [Body mesh](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/3dobjs/base.obj), [adult male target](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/targets/macrodetails/caucasian-male-young.target), [skeleton and weights](https://github.com/makehumancommunity/makehuman/tree/master/makehuman/data/rigs).

## Anatomical base for the face

*Infinite, 3D Head Scan* by Lee Perry-Smith (Infinite-Realities, based on work at Triplegangers) is used under [Creative Commons Attribution 3.0 Unported](https://creativecommons.org/licenses/by/3.0/). The derived `src/face.b64`, from which the keeper's face is made, reshapes the jaw and skull, regrades the skin, changes the eye and scar, and stores positions, normals and colors as quantized Gaussian surface samples. Hair, clothing, armor and weapons are generated separately. Original scan and color texture are distributed in [the Three.js r180 example assets](https://github.com/mrdoob/three.js/tree/r180/examples/models/gltf/LeePerrySmith). The upstream [license notice](https://github.com/mrdoob/three.js/blob/r180/examples/models/gltf/LeePerrySmith/LeePerrySmith_License.txt) credits [Triplegangers](https://triplegangers.com/) and [Infinite-Realities](https://www.ir-ltd.net/).

To regenerate the compact face, run `python3 tools/bake_face.py LeePerrySmith.glb Map-COL.jpg src/face.b64` with those two source assets, NumPy and Pillow installed. The fighter's finer face, `src/heroFace.bin`, comes from the same two files: it reshapes the face, opens the eyes, and adds brows, lashes and a beard. Run `python3 tools/bake_hero_face.py LeePerrySmith.glb Map-COL.jpg src/heroFace.bin`.

## Creature reconstructions

Every animal has an original study of its head, trunk, forelimb and hind limb from the front, the left and behind. Each WebP in `src/creatures` contains those twelve registered views. The bull's body is made from its study. The other four below, and the monkey, have a sculpted body (`src/beastfolk.ts`), and wear the color and markings of theirs (`src/folkStudy.ts`). Run `python3 tools/bake_creatures.py` with Pillow and NumPy installed to read the shapes out of the checked-in atlases again. The game simulates the longer areas of coat independently for each actor.

| Creature | Combat and silhouette reference |
| --- | --- |
| Bull | [Taurus Demon, Dark Souls](https://www.youtube.com/watch?v=VA6KzJ2A9LU) |
| Crocodile | [Sulyvahn’s Beast, Dark Souls III](https://www.youtube.com/watch?v=0GeCvTRR1WY) |
| Goat | [Capra Demon, Dark Souls](https://www.youtube.com/watch?v=LN74ocuBark) |
| Wolf | [Scourge Beast, Bloodborne](https://www.youtube.com/watch?v=ztv-XGEDDLE) |
| Hyena | [Beastman of Farum Azula, Elden Ring](https://www.youtube.com/watch?v=d5xQFZ684c4) |

## Lift keeper

Kamajī's forward-set head, broad whiskers and folded sleeves informed the keeper's silhouette. The boiler-room sequence also informed the handoff between the two working hands while the lower pair carries the body. [Studio Ghibli film still](https://www.ghibli.jp/gallery/chihiro013.jpg) · [Boiler-room shot sequence, page 12](https://normandieimages.fr/images/lyceensaucinema/20202021/DossierEnseignantLeVoyagedeChihirodeHayaoMiyazaki.pdf#page=14)

## Chimera faces

The lion, ram and serpent share the heavy brow, exposed sclera and tired lower lids seen in Neville Page’s Tuunbaq design for *The Terror*. Each skull has its own modeled orbital structure and eye movement. [Designer interview and concept gallery](https://dramaticopeningshot.com/interviews/press-interviews/the-terror-concept-designer-neville-page-on-bringing-the-tuunbaq-to-terrifying-life/)

The built-in image generator supplied the skin detail for the revised [chimera study](../src/chimera-study.webp). The face regions were registered against the existing front and profile studies before baking the splat geometry.

<details>
<summary>Image generation prompt</summary>

Precise object edit for a registered 3D game albedo atlas. Edit target is the supplied 3-column by 4-row orthographic creature texture sheet. Keep the 3:4 composition, individual square cells, scale, gaze level, front and left-profile angles, and occupied silhouette of every cell. No lettering, borders, or labels. Change ONLY the facial structure and surface in the front and profile cells of the lion (row 1), ram (row 2) and serpent (row 3). These animals have unsettlingly human faces inspired by the intelligent, exhausted stare of the Tuunbaq in The Terror. Develop realistic gaunt human orbital rims, creased drooping upper lids, a raised furrowed human brow, a fleshy bridge and broad nasal wings, sunken cheeks and folded skin around the mouth, subtly asymmetric. The eyes should be a little too large, wet human eyes, ivory sclera and round brown pupils, with pale thin bloodshot lids. Keep each original pair of eyes in the same location on the sheet. The lion's mane frames a grief-stricken human-browed feline face with leonine muzzle and long fangs; the ram's bony nose and tired human eyelids are under its two great spiral horns, the chin still bearded; the viper's narrow human nasal ridge, tired fleshy periorbital creases and human eyes emerge from its reptilian scales above its fanged open jaw. Coherent per-animal skin and fur colors, weathered tactile dark fantasy naturalism. Heavy realistic anatomy and high-detail natural pigment in soft neutral light. Keep jaws open on the lion and serpent exactly like the source. Preserve rear-view cells and the entire fourth row (headless torso). Front and profile must still match exactly. Transparent outside the figures.

</details>

## Jackal greatbow archer

The built-in image generator supplied the [jackal atlas](../src/creatures/jackal.webp). Its front, profile and rear silhouettes were baked into [articulated splat geometry](../src/creatures/jackal.json). The greatbow, string and arrows are procedural.

<details>
<summary>Art direction</summary>

A bare-furred Egyptian jackal with an obsidian coat, cool graphite guard hairs, amber eyes, upright blade-shaped ears and a long tapered muzzle. The front, left profile and rear views register the skull, rib cage, arms and digitigrade legs. The model carries its greatbow in the left hand. Its ears, hocks and paws articulate separately.

</details>

## Choir

Choir samples derived from VocalSet (Wilkins, Seetharaman, Wahl, Pardo 2018), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), https://doi.org/10.5281/zenodo.1442513, by way of [epic-choir](https://github.com/thepok/epic-choir) by thepok. [The score notes](../tools/score/README.md#voices) say how they were changed. Only the music fixtures play them.
