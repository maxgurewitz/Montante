# Berserk visual references

These images are local modeling references for the swordsman and beasts. The production build generates its characters and animations from TypeScript.

## Anatomical base for the body

The swordsman's skeleton and armor fit use the CC0 MakeHuman HM08 body with its young adult male target, normalized to a standing height of 1.90 m. The fitting process uses the joint vertex groups and skin weights accompanying that mesh. The upper arms are sampled from the morphed skin surface. [Body mesh](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/3dobjs/base.obj), [adult male target](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/targets/macrodetails/caucasian-male-young.target), [skeleton and weights](https://github.com/makehumancommunity/makehuman/tree/master/makehuman/data/rigs).

## Anatomical base for the face

*Infinite, 3D Head Scan* by Lee Perry-Smith (Infinite-Realities, based on work at Triplegangers) is used under [Creative Commons Attribution 3.0 Unported](https://creativecommons.org/licenses/by/3.0/). The derived `src/face.b64` reshapes the jaw and skull, regrades the skin, changes the eye and scar, and stores positions, normals and colors as quantized Gaussian surface samples. Hair, clothing, armor and weapons are generated separately. Original scan and color texture are distributed in [the Three.js r180 example assets](https://github.com/mrdoob/three.js/tree/r180/examples/models/gltf/LeePerrySmith). The upstream [license notice](https://github.com/mrdoob/three.js/blob/r180/examples/models/gltf/LeePerrySmith/LeePerrySmith_License.txt) credits [Triplegangers](https://triplegangers.com/) and [Infinite-Realities](https://www.ir-ltd.net/).

To regenerate the compact face, run `python3 tools/bake_face.py LeePerrySmith.glb Map-COL.jpg src/face.b64` with those two source assets, NumPy and Pillow installed.

## Rendering reference

`quad-splat-rendering.jpg` is the supplied screenshot of Tommaso Checchi's quad Gaussian splat demonstration. The rendering cues are clustered highlights on metal, soft transitions between illuminated fragments, and a readable silhouette at a low pixel count.

## Interior artwork

- `berserk-interior-guide.jpg` is page 8 of Dark Horse's 2013 reader's guide. The inset panels show Guts lowering his center of gravity, his cape spreading behind a turn, and a lean, long-limbed reptilian opponent with a plated belly. [Dark Horse Manga Reader's Guide, page 8](https://images.darkhorse.com/common/salestools/catalogs/DHManga_Readers_Guide_2013.pdf#page=8)
- `berserk-interior-spread.jpg` reproduces printed pages 12–13 of the earlier guide. The right-hand interior page shows Guts's layered shoulder armor, a bright diagonal blade crossing his face, and a heavy beast whose hunched back runs into a curling tail. [Dark Horse Manga Guide, PDF page 7](https://images.darkhorse.com/common/salestools/catalogs/DH_Manga_Guide.pdf#page=7)

## Cover artwork

The JPEG filenames correspond to the volume numbers. The publisher's distributor supplies the cover images. The black-and-white interior art and covers are by Kentaro Miura.

| Volume | Visual reference |
| --- | --- |
| [1](https://www.penguinrandomhouse.com/books/244496/berserk-volume-1-by-kentaro-miura/) | Guts's forearm mechanism, bare upper arms, high scarf, and layered pauldrons |
| [5](https://www.penguinrandomhouse.com/books/244361/berserk-volume-5-by-kentaro-miura/) | Earlier armor, broad sword profile and shoulder-led guard |
| [22](https://www.penguinrandomhouse.com/books/244927/berserk-volume-22-by-kentaro-miura/) | Rear view of layered armor, cloak and sword |
| [32](https://www.penguinrandomhouse.com/books/245473/berserk-volume-32-by-kentaro-miura/paperback/) | Zodd's prominent horn, shorn opposite horn and deep-set eyes |
| [34](https://www.penguinrandomhouse.com/books/245413/berserk-volume-34-by-kentaro-miura/) | Zodd's feline muzzle, pointed ears and mane |

## Creature reconstructions

The five gameplay bodies use original front, left-profile and back studies of the head, trunk, forelimb and hind limb. Each WebP in `src/creatures` contains those twelve registered views. Run `python3 tools/bake_creatures.py` with Pillow and NumPy installed to regenerate the quantized splat surfaces from the checked-in atlases. The game binds them to the articulated body and simulates the longer areas of coat independently for each actor.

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
<summary>Image generation prompt</summary>

A transparent 3-column, 4-row anatomical texture atlas of one towering Egyptian jackal archer. Front, left-facing profile, rear in each row. Isolate the head, torso, single arm, and single leg in that row order. Align the twelve complete pieces in evenly spaced cells with clear transparent gutters. Weathered charcoal jackal fur, tall erect pointed ears, long narrow black muzzle, amber eyes, broad tarnished gold and lapis collar, pale pleated linen kilt, bronze wrist and ankle cuffs, long sinewy arms with clawed humanoid hands, digitigrade legs and jackal paws. Realistic dark-fantasy creature study in neutral diffuse light. Torso runs from neck to hips without limbs. Arm and leg hang vertically. No text, weapons, floor, blood, scenery or extra figures.

</details>
