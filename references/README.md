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
