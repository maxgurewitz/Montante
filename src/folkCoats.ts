import type { Vector3 } from "three";
import { apeFolk, folkBuild, headSize, hyenaFolk, ramFolk, ringOf, spotted, wolfFolk } from "./beastfolk";
import type { Coat, Growth } from "./beastHair";
import { crocForm } from "./bestiary";
import { step as smooth } from "./carve";

// The hair of the animals that were drawn anew. Most of their skin is bare, and
// the hair is where it is on the animal: a crest, a mane, a beard, a whole coat.
const { abs, exp, max, min, sign, sin } = Math;
const bell = (x: number, w: number) => exp(-((x / w) ** 2));
const none = (g: Growth | undefined, least = .02) => g && g.many > least ? g : undefined;

const sand = [0x6a5236, 0x846a46, 0x9c8258, 0xb3996c], spot = [0x140e0b, 0x1f1610, 0x2c1f16], crest = [0x2c1c11, 0x4a2f1b, 0x644326, 0x86623a];
const black = [0x0d0d10, 0x17171b, 0x232328, 0x35353a, 0x55545a];
const ash = [0x363231, 0x4b4643, 0x625b55, 0x7d746a, 0x988d7f], pale = [0x5a5049, 0x756a5f, 0x938677, 0xaa9d8c], wool = [0x4a4037, 0x63574a, 0x80725f, 0x9d8e78, 0xb5a78f];
// Brown hairs and black ones beside one another, and those of a beard among them.
const brindle = [0x15110f, 0x543b2a, 0x1c1613, 0x66492f, 0x241a15, 0x463022, 0x191412, 0x73563c], soot = [0x100d0d, 0x36271d, 0x17120f, 0x4a3526, 0x120f0e, 0x211915];
const grey = [0x564635, 0x77634b, 0x98866b, 0xbcab8e], dirt = [0x352b24, 0x54473b, 0x776a5b, 0x9a8d7d];
const rust = [0x381d10, 0x4b2a18, 0x5f3a23, 0x755034], white = [0x9c9280, 0xb3aa98, 0xc8bfae], olive = [0x3e382a, 0x57503d, 0x726950, 0x8a8068], cream = [0x8a7760, 0xa69279, 0xbfac92], tawny = [0x46321e, 0x5f492e, 0x7a6344, 0x92805f];

export const folkCoats: Record<number, Coat> = {
  // A spotted hyena: shaggy and sandy, with dark blots over its back, flanks and
  // limbs, a pale ruff from its cheeks to its chest, and a crest down its back.
  [hyenaFolk]: {
    dyes: sand,
    hairs: { head: 10500, jaw: 700, spine: 13800, hip: 3000, tail: 900, arm: 2300, forearm: 1300, thigh: 2700, shin: 1200 },
    grow({ kind, last }, p, n) {
      const out = .35 * sign(p.x), stiff = { lift: 1.2, droop: .2, wide: 1.25, clump: .45 }, shag = { lift: .42, droop: .45, clump: .6, wide: 1.25 };
      if (kind === "tail") return last ? { many: 1, lie: [0, -.4, 1], long: .19, lift: .5, droop: .8, clump: .6, dye: spot } : { many: 1, lie: [0, -.2, 1], long: .075, ...shag };
      if (kind === "head") {
        const k = headSize(hyenaFolk), x = p.x / k, y = p.y / k, z = p.z / k, ax = abs(x), up = bell(x, .045) * smooth(z, -.15, -.11) * smooth(n.y + n.z, .3, .7);
        if (ringOf(hyenaFolk, x, y, z) > .3) return undefined;
        // Down on the back of the ears, and a pale fringe along their edge.
        if (y > .425 || ax > .125 && y > .31) return none({ many: n.z > -.2 ? 1 : .35 * (1 - bell(ax - .155, .022)), lie: [out, 1, .3], long: n.z > -.2 ? .028 : .035, lift: .3, droop: .1, dye: n.z > -.2 ? undefined : cream });
        // The muzzle is bare, and so are the lids.
        const mask = Math.hypot((ax - .060) / .040, (y - .246) / .034), bare = max(smooth(-z, .185, .215), z < -.10 ? 1 - smooth(mask, .9, 1.15) : 0);
        if (bare > .5 || y < .15 && z < -.14) return undefined;
        if (up > .3) return { many: 1, lie: [.2 * out, .5, .6], long: .12 * up ** .5 * (.45 + .55 * smooth(z, -.14, -.02)), ...stiff, dye: crest };
        if (z > .03 && y < .33) { const dark = spotted({ x, y, z }, 1) > .4; return none({ many: 1, lie: [.7 * out, -1, .45], long: dark ? .062 : .078, ...shag, dye: dark ? spot : n.z < -.2 ? cream : undefined }); }
        const cheek = smooth(z, -.17, -.06) * (1 - smooth(y, .25, .31)), nape = smooth(z, -.04, .05);
        return { many: 1 - bare, lie: y > .27 ? [1.2 * out, .3, 1] : [1.5 * out, -.8, .8], long: .024 + .055 * max(cheek, nape) + .02 * smooth(z, -.15, -.09), ...shag, dye: cheek > .5 && nape < .7 ? cream : undefined };
      }
      if (kind === "jaw") return none({ many: smooth(p.z, -.26, -.16) * smooth(-n.y + .8 * abs(n.x), .2, .7), lie: [.5 * out, -1, .7], long: .07, ...shag, dye: cream });
      if (kind === "spine" || kind === "hip") {
        const ridge = bell(p.x, .055) * smooth(n.z, .2, .6), trunk = kind === "spine";
        if (ridge > .35) return { many: 1, lie: [.3 * out, -.35, .5], long: (trunk ? .13 + .05 * smooth(p.y, .4, .9) : .10) * ridge ** .5, ...stiff, dye: crest };
        // The ribs show through where the coat is thin, low on the chest.
        const ruff = trunk ? smooth(p.y, .74, .90) : 0, front = smooth(-n.z, .1, .7), low = trunk ? front * (1 - ruff) * smooth(p.y, .08, .2) : 0;
        // Close over the bow of the back, so that the meat of it shows.
        const hump = trunk ? smooth(p.z, .24, .36) * smooth(p.y, .50, .62) : 0;
        const dark = spotted(p, trunk ? smooth(p.z, -.13, -.04) : 1) > .4;
        return none({ many: 1 - .72 * low, lie: [.8 * out, -1, .15], long: (dark ? .060 : .066) + .055 * ruff * (1 - .65 * hump) - .025 * low - .016 * hump, ...shag, lift: .42 - .1 * hump, dye: dark ? spot : ruff * front > .25 ? cream : undefined });
      }
      const low = kind === "forearm" || kind === "shin", { fore, shin } = folkBuild[hyenaFolk], length = kind === "forearm" ? fore : shin, end = low ? smooth(-p.y, .45 * length, .85 * length) : 0;
      const dark = spotted(p, low ? .7 : 1) > .4 || end > .6;
      return none({ many: low ? 1 - smooth(-p.y, .84 * length, .95 * length) : 1, lie: [.1 * out, -1, .25], long: (low ? .042 : .056) * (1 - .45 * end), ...shag, dye: dark ? spot : undefined });
    },
  },
  // The wolf: a sleek close coat that shows the muscle under it, black over the
  // back and ashen below, and a heavy mane from its cheeks to its shoulders.
  [wolfFolk]: {
    dyes: ash,
    hairs: { head: 8200, jaw: 900, spine: 9000, hip: 3800, tail: 1500, arm: 2400, forearm: 1800, thigh: 2900, shin: 1100 },
    grow({ kind, index }, p, n) {
      const out = .35 * sign(p.x), mane = { lift: .55, droop: .6, clump: .65, wide: 1.2 }, sleek = { lift: .22, droop: .25, clump: .5, wide: 1.45 };
      if (kind === "tail") return { many: 1, lie: [.6 * out, .05, 1], long: [.13, .19, .22, .21, .17][index], lift: .75, droop: .35, clump: .5, wide: 1.2, dye: n.y > .1 || index === 4 ? black : ash };
      if (kind === "head") {
        const k = headSize(wolfFolk), x = p.x / k, y = p.y / k, z = p.z / k, ax = abs(x);
        if (ringOf(wolfFolk, x, y, z) > .3) return undefined;
        if (y > .435 || ax > .118 && y > .325) return none({ many: n.z > -.2 ? 1 : .4 * (1 - bell(ax - .135, .02)), lie: [out, 1, .2], long: .03, lift: .3, droop: .1, dye: n.z > -.2 ? black : pale });
        const mask = Math.hypot((ax - .068) / .040, (y - .243) / .030), lids = z < -.10 ? 1 - smooth(mask, .85, 1.1) : 0, nose = smooth(-z, .345, .375);
        if (lids > .5 || nose > .5 || y < .15 && z < -.17 ) return undefined;
        // Close down over the brow and the cheekbones, so that the face shows.
        if (ax < .100 && y > .185 && y < .325 && z < -.08) return { many: .9, lie: [1.2 * out, .5, .8], long: .013, ...sleek, lift: .1, dye: ax > .03 && y < .25 ? pale : ash };
        // Short down on the muzzle, longer towards the cheeks and the nape.
        const cheek = smooth(z, -.17, -.05) * (1 - smooth(y, .25, .31)), back = smooth(z, -.03, .06), up = bell(x, .06) * smooth(z, -.14, -.08) * smooth(n.y + n.z, .3, .7), muzzle = smooth(-z, .17, .22);
        if (z > .03 && y < .33 || back > .6) return { many: 1, lie: [.8 * out, -1, .5], long: .13 + .05 * bell(x, .08), ...mane, dye: n.z < -.1 ? pale : black };
        return none({ many: 1 - max(lids, nose), lie: muzzle > .5 ? [.6 * out, -.2, 1] : [1.5 * out, y > .27 ? .2 : -.8, .9], long: .018 + .022 * (1 - muzzle) + .08 * max(cheek, .6 * back) + .05 * up, ...(cheek > .3 || back > .3 ? mane : sleek), dye: muzzle > .4 ? ax > .045 ? ash : black : ax > .05 && y < .215 && cheek < .6 ? pale : cheek > .5 ? ash : black });
      }
      if (kind === "jaw") return none({ many: smooth(-n.y + .7 * abs(n.x), .1, .5) * smooth(p.z, -.34, -.26), lie: [.5 * out, -1, .5], long: .02 + .09 * smooth(p.z, -.24, -.04), ...mane, dye: pale });
      if (kind === "spine") {
        const ruff = smooth(p.y, .70, .92), front = smooth(-n.z, .1, .6), ridge = bell(p.x, .075) * smooth(n.z, .1, .5);
        return { many: 1, lie: [(.6 + .6 * ruff) * out, -1, .15], long: .064 + .11 * ruff * (1 - .35 * front) + .075 * ridge, ...(ruff > .3 || ridge > .3 ? mane : { ...sleek, wide: 1.9 }), dye: ridge > .3 || n.z > .35 && p.y > .55 ? black : front > .55 && abs(p.x) < .13 ? pale : ash };
      }
      if (kind === "hip") { const ridge = bell(p.x, .09) * smooth(n.z, .1, .5); return { many: 1, lie: [.4 * out, -1, .15], long: .095 + .04 * ridge, ...(ridge > .3 ? mane : { ...sleek, wide: 1.9 }), dye: ridge > .3 || n.z < .2 ? black : ash }; }
      const { fore, shin } = folkBuild[wolfFolk], behind = smooth(n.z, .1, .7), end = kind === "forearm" ? smooth(-p.y, fore - .10, fore) : kind === "shin" ? smooth(-p.y, shin - .07, shin) : 0;
      // Short in front, so that the muscle shows; long down the back of the thighs,
      // over the hocks and behind the forearms, where a wolf carries its feathers.
      const long = kind === "thigh" ? .13 * behind * bell(-p.y / folkBuild[wolfFolk].thigh - .42, .50) : kind === "shin" ? .075 * behind * bell(-p.y / shin - .25, .45) : kind === "forearm" ? .085 * behind * bell(-p.y / fore - .45, .42) : .055 * behind + .075 * smooth(p.y, -.16, .02);
      return none({ many: 1 - end, lie: [.1 * out, -1, .25 + .5 * behind], long: .052 + long, ...(long > .045 ? mane : { ...sleek, wide: 1.9 }), dye: end > .1 || behind < .35 && long < .05 ? black : behind > .6 && kind !== "arm" && long > .05 ? pale : ash });
    },
  },
  // The ram: matted wool from the nape to the knees, worn away over the ribs and
  // the belly, a close-haired face and a long beard.
  [ramFolk]: {
    dyes: brindle,
    hairs: { head: 9000, jaw: 1100, spine: 9400, hip: 3700, tail: 600, arm: 2600, forearm: 1800, thigh: 3800, shin: 1300, foot: 300 },
    grow({ kind }, p, n) {
      const out = .35 * sign(p.x), hang = { lift: .4, droop: 1.3, clump: .85, wide: 1.25 }, fleece = { lift: .6, droop: .7, clump: .9, wide: 1.35 }, down = { lift: .2, droop: .2, clump: .3, wide: 1.4 };
      if (kind === "tail") return { many: 1, lie: [0, -.5, 1], long: .13, ...hang };
      if (kind === "jaw") {
        const chin = smooth(-p.z, .15, .20) * smooth(-n.y + .4 * abs(n.x), .1, .6);
        return chin > .4 ? { many: 1, lie: [0, -1, .30], long: .32, ...hang, lift: .05, droop: 3, clump: 1, dye: soot } : none({ many: smooth(-n.y + abs(n.x), .1, .5), lie: [.3 * out, -1, .8], long: .03, ...down, dye: soot });
      }
      if (kind === "head") {
        const k = headSize(ramFolk), x = p.x / k, y = p.y / k, z = p.z / k, ax = abs(x);
        if (ringOf(ramFolk, x, y, z) > .3) return undefined;
        if (y > .40 && z < .10) return undefined;
        if (ax > .120 && y > .19) return none({ many: .8, lie: [out, -.6, .2], long: .03, ...down });
        const mask = Math.hypot((ax - .084) / .038, (y - .255) / .030), lids = z < -.06 ? 1 - smooth(mask, .85, 1.1) : 0, nose = smooth(-z, .275, .30);
        if (lids > .5 || nose > .5 ) return undefined;
        if (ax < .100 && y > .155 && y < .375 && z < -.06) return { many: .9, lie: [out, -.3, 1], long: .013, ...down, lift: .1, dye: wool };
        const back = smooth(z, -.02, .05), poll = bell(x, .05) * smooth(y, .33, .36) * smooth(-z, 0, .05);
        if (back > .4) return { many: 1, lie: [.8 * out, -1, .5], long: .13, ...fleece };
        if (poll > .4) return { many: 1, lie: [.6 * out, -.3, -1], long: .08, ...fleece };
        const cheek = smooth(z, -.12, -.04) * (1 - smooth(y, .19, .24));
        return { many: 1, lie: [.7 * out, -.6, 1], long: .026 + .06 * cheek, ...(cheek > .4 ? hang : down), dye: cheek > .2 || ax < .032 && z < -.12 ? brindle : wool };
      }
      if (kind === "spine") {
        const cape = smooth(p.y, .55, .85), front = smooth(-n.z, -.1, .5), throat = front * smooth(p.y, .86, .98), bald = front * (1 - throat), side = (1 - cape) * smooth(abs(n.x), .5, .9);
        return none({ many: 1 - .90 * bald - .45 * side * (1 - bald), lie: [.8 * out, -1, .15], long: bald > .5 ? .035 : .085 + .07 * max(cape, throat), ...(bald > .5 ? down : fleece), dye: throat > .4 ? soot : undefined });
      }
      if (kind === "hip") return none({ many: 1 - .8 * smooth(p.y, .12, .21) * smooth(-n.z, 0, .5), lie: [.3 * out, -1, .1], long: .095, ...hang, lift: .4 });
      if (kind === "thigh") return none({ many: 1, lie: [.15 * out, -1, .1], long: .066 + .035 * smooth(-p.y, .42, .62), ...hang, lift: .35 });
      if (kind === "shin") return none({ many: 1, lie: [.2 * out, -1, .1], long: .035 + .08 * max(smooth(p.y, -.14, 0), smooth(-p.y, .44, .56)), ...hang });
      if (kind === "foot") return none({ many: smooth(p.y, -.16, -.06), lie: [.4 * out, -1, -.1], long: .09, ...hang });
      const { fore } = folkBuild[ramFolk];
      if (kind === "arm") return { many: 1, lie: [.1 * out, -1, .2], long: .045 + .07 * smooth(p.y, -.30, -.02), ...fleece };
      return none({ many: 1 - smooth(-p.y, fore - .10, fore), lie: [0, -1, .3], long: .05, lift: .4, droop: .7, clump: .6, wide: 1.4 });
    },
  },
  // The toque macaque: a rust cap that comes down to a point between the brows,
  // white over the eyes and beside the mouth, a grizzled ruff, a mantle over the
  // shoulders and a cream front.
  [apeFolk]: {
    dyes: tawny,
    hairs: { head: 10700, jaw: 1300, spine: 9200, hip: 3000, tail: 820, arm: 2600, forearm: 1700, thigh: 2300, shin: 1300 },
    grow({ kind, index, last }, p, n) {
      const out = .35 * sign(p.x), soft = { lift: .55, droop: .35, wide: 1.15, clump: .5 };
      // Short fur that lies close all along the tail: dark above, pale below, and longer at the tip.
      // None grows where one link ends inside the next.
      if (kind === "tail") return abs(n.z) > .5 && !(last && n.z > 0) ? undefined : { many: 1 - .09 * index, lie: [.12 * out, -.05, 1], long: last ? .075 : .058 - .003 * index, lift: .26, droop: .2, wide: 1.9, clump: .25,
        dye: n.y > .15 ? index > 4 ? [0x2c221b, 0x40332a, 0x57483a] : [0x4c3a2b, 0x67503b, 0x82684c] : n.y < -.45 ? [0x9c8a70, 0xb3a288, 0xc9baa0] : [0x6b5641, 0x857058, 0x9d876b] };
      if (kind === "head") {
        const k = headSize(apeFolk), x = p.x / k, y = p.y / k, z = p.z / k, ax = abs(x);
        if (ringOf(apeFolk, x, y, z) > .3) return undefined;
        if (ax > .142 && y > .15 && y < .26 && z > -.05 && z < .04) return none({ many: .3, lie: [out, .5, .5], long: .03, ...soft });
        if (z > .06 && y < .24) return { many: 1, lie: [.7 * out, -1, .6], long: .11, ...soft, dye: n.z < 0 ? olive : rust };
        const back = smooth(z, -.10, -.02), cap = y - (.268 + .45 * min(ax, .10) - .05 * smooth(z, -.12, .05));
        // The bare face is a mask around the eyes, the nose and the mouth.
        const face = Math.hypot(ax / .092, (y - .165) / (y > .165 ? .092 : .125)), bare = z < -.06 ? 1 - smooth(face, .97, 1.05) : 0;
        if (bare > .5) return undefined;
        if (cap > 0) return { many: 1, lie: [.7 * out, .1 + .3 * bell(x, .05), 1], long: .045 + .02 * smooth(y, .28, .36), ...soft, lift: .6, dye: rust };
        const flash = cap > -.04 && z < -.09 && ax > .012 && ax < .112, tuft = y < .145 && z < -.085, hollow = bell(y - .145, .018) * bell(ax - .106, .022) * smooth(-z, .03, .07);
        if (hollow > .55) return { many: 1, lie: [out, -.5, 1], long: .025, lift: .4, droop: .2, dye: [0x2c2219, 0x44372a] };
        return { many: 1, lie: flash ? [1.6 * out, .1, .9] : [1.6 * out, -.75, .75 + .3 * back], long: flash ? .05 : tuft ? .055 : .095, ...soft, lift: .7, dye: flash || tuft ? white : olive };
      }
      if (kind === "jaw") return none({ many: max(smooth(-n.y, .45, .85), smooth(abs(p.x), .060, .084)) > .5 ? 1 : 0, lie: [1.1 * out, -1, .25], long: .036, ...soft, lift: 1.1, droop: .15, dye: white });
      const front = smooth(-n.z, .15, .55);
      if (kind === "spine") { const mantle = smooth(p.y, .34, .52) * (1 - .4 * front); return { many: 1, lie: [.8 * out, -1, .15], long: .06 + .07 * mantle, ...soft, dye: front > .5 ? cream : p.y > .1 && n.z > -.1 ? rust : tawny }; }
      if (kind === "hip") return { many: 1, lie: [.4 * out, -1, .15], long: .07, ...soft, dye: front > .5 ? cream : rust };
      const { fore, shin } = folkBuild[apeFolk], low = kind === "forearm" ? 1 - smooth(-p.y, fore - .10, fore - .04) : kind === "shin" ? 1 - smooth(-p.y, shin - .05, shin) : 1;
      const cap = (kind === "arm" && p.y > -.14 || kind === "thigh" && p.y > -.16) && n.z > -.3;
      return none({ many: low, lie: [.1 * out, -1, .3], long: cap ? .075 : .058, ...soft, dye: cap ? rust : sin(p.y * 70) > .3 ? olive : undefined });
    },
  },
  // A few strands are left on the crocodile.
  [crocForm]: {
    dyes: [0x3b352b, 0x575043, 0x787060],
    hairs: { head: 120 },
    grow({ kind }, p, n) {
      if (kind !== "head" || p.y < .240 || p.z < -.100 || n.y < .3) return undefined;
      return { many: 1, lie: [.7 * sign(p.x), -.1, p.z > -.02 ? 1 : -.7], long: .10, lift: .18, droop: 1.6, clump: .5, wide: .8 };
    },
  },
};
