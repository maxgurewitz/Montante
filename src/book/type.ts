// Sets a page in type. The browser has laid the page out already, so each word
// is inked where it stands there. Red in the picture is black ink, green is red
// ink, and blue is where the copperplate pressed the paper without any.
import band from "./band.webp";
import block from "./block.webp";
import tail from "./tail.webp";

export interface Box { x: number; y: number; w: number; h: number }
export interface Forme {
  // The size of the page in CSS pixels, and how many of the picture's go into one.
  w: number; h: number; scale: number;
  // Two pages side by side, or one.
  spread: boolean;
  film?: Box;
}

const black = "#f00", red = "#0f0", faint = "#e00", bare = "#000", pressed = "#00f";

const inked = async (url: string) => {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d")!;
  canvas.width = image.width;
  canvas.height = image.height;
  ctx.drawImage(image, 0, 0);
  // Its dark is ink, and its light is paper.
  const picture = ctx.getImageData(0, 0, canvas.width, canvas.height), { data } = picture;
  for (let i = 0; i < data.length; i += 4) {
    const dark = 1 - (data[i] + data[i + 1] + data[i + 2]) / 765;
    data[i] = Math.min(255, 1.15 * dark * data[i + 3]);
    data[i + 1] = data[i + 2] = 0;
    data[i + 3] = 255;
  }
  ctx.putImageData(picture, 0, 0);
  return canvas;
};
export const carveBlocks = async () => {
  const [head, letter, end] = await Promise.all([band, block, tail].map(inked));
  return { head, letter, end };
};
export type Blocks = Awaited<ReturnType<typeof carveBlocks>>;

const fontOf = ({ fontStyle, fontWeight, fontSize, fontFamily }: CSSStyleDeclaration) => `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
function inkOf(color: string) {
  const [r, g] = color.match(/[\d.]+/g)!.map(Number);
  return r > 2 * g + 20 ? red : r > 70 ? faint : black;
}

export function setType(dialog: HTMLElement, canvas: HTMLCanvasElement, blocks: Blocks, sharp: number, largest: number): Forme {
  const frame = dialog.getBoundingClientRect(), w = frame.width, h = Math.max(frame.height, dialog.scrollHeight);
  const scale = Math.min(sharp, largest / w, largest / h), ctx = canvas.getContext("2d", { alpha: false })!;
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  ctx.fillStyle = bare;
  ctx.fillRect(0, 0, w, h);
  ctx.textBaseline = "alphabetic";
  const at = (r: DOMRect): Box => ({ x: r.left - frame.left, y: r.top - frame.top + dialog.scrollTop, w: r.width, h: r.height });
  const box = (node: Element) => at(node.getBoundingClientRect());
  const shown = (node: Element, part?: string) => getComputedStyle(node, part).display !== "none";

  // ---- The frame around the picture, and the edge of its plate
  const screen = dialog.querySelector(".screen")!, name = dialog.querySelector("h3")!, pages = dialog.querySelector(".pages")!;
  const film = box(screen), plate = 11;
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = pressed;
  ctx.beginPath();
  ctx.roundRect(film.x - plate, film.y - plate, film.w + 2 * plate, film.h + 2 * plate, 5);
  ctx.fill();
  ctx.strokeStyle = black;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(film.x + .75, film.y + .75, film.w - 1.5, film.h - 1.5);
  ctx.lineWidth = 1;
  ctx.strokeRect(film.x - 3.5, film.y - 3.5, film.w + 7, film.h + 7);

  // ---- The ornaments
  const title = box(name), spread = getComputedStyle(pages).display === "grid";
  if (shown(name, "::before")) ctx.drawImage(blocks.head, title.x, title.y + 4, title.w, title.w * blocks.head.height / blocks.head.width);
  if (shown(pages, "::after")) {
    const tall = 96, wide = tall * blocks.end.width / blocks.end.height, all = box(pages);
    ctx.drawImage(blocks.end, title.x + (title.w - wide) / 2, all.y + all.h - 10 - tall, wide, tall);
  }

  // ---- The lines under the entries and the choices
  for (const button of dialog.querySelectorAll("button")) {
    const style = getComputedStyle(button), b = box(button), line = parseFloat(style.borderBottomWidth);
    if (!b.w) continue;
    ctx.fillStyle = inkOf(style.color);
    if (line && style.borderBottomStyle === "dotted") {
      ctx.fillStyle = faint;
      for (let x = b.x + 1; x < b.x + b.w; x += 3.5) { ctx.beginPath(); ctx.arc(x, b.y + b.h - 1, .95, 0, 7); ctx.fill(); }
    }
    if (style.textDecorationLine.includes("underline")) {
      const range = document.createRange();
      range.selectNodeContents(button);
      const words = at(range.getBoundingClientRect());
      ctx.fillRect(words.x, words.y + words.h + .5, words.w, 1.1);
    }
  }

  // ---- The words
  const walk = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    const parent = node.parentElement!, style = getComputedStyle(parent), text = node.data;
    if (!text.trim() || !parent.getClientRects().length || style.visibility === "hidden") continue;
    const spot = (from: number, to: number) => { range.setStart(node!, from); range.setEnd(node!, to); return range.getClientRects(); };
    const upper = style.textTransform === "uppercase", spaced = parseFloat(style.letterSpacing) || 0;
    let from = 0;
    const first = getComputedStyle(parent, "::first-letter");
    if (first.float === "left" && parent.tagName === "P") {
      // A letter cut white into a block of leaves.
      const [r] = spot(0, 1), b = at(r), [top, right, bottom, left] = [first.paddingTop, first.paddingRight, first.paddingBottom, first.paddingLeft].map(parseFloat);
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(blocks.letter, b.x - left, b.y - top, b.w + left + right, b.h + top + bottom);
      ctx.font = fontOf(first);
      const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ctx.measureText("M"), y = b.y + b.h * up / (up + down);
      ctx.strokeStyle = black;
      ctx.lineWidth = 7;
      ctx.lineJoin = "round";
      ctx.strokeText(text[0], b.x, y);
      ctx.fillStyle = bare;
      ctx.fillText(text[0], b.x, y);
      ctx.globalCompositeOperation = "lighter";
      from = 1;
    }
    ctx.font = fontOf(style);
    // A button under the pointer is red for as long as that lasts.
    ctx.fillStyle = parent.matches(".menu-actions button") ? black : inkOf(style.color);
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ctx.measureText("M");
    const put = (letters: string, r: DOMRect) => {
      const b = at(r);
      ctx.fillText(upper ? letters.toUpperCase() : letters, b.x, b.y + b.h * up / (up + down));
    };
    for (const word of text.slice(from).matchAll(/\S+/g)) {
      const start = from + word.index, end = start + word[0].length, lines = spot(start, end);
      if (!lines.length) continue;
      if (lines.length === 1 && !spaced) { put(word[0], lines[0]); continue; }
      // It is broken over two lines, or its letters stand apart.
      let piece = "", first: DOMRect | undefined;
      for (let i = start; i < end; i++) {
        // The first letter of a line also has an empty place at the end of the one before.
        const r = [...spot(i, i + 1)].filter(({ width }) => width).pop();
        if (!r) continue;
        if (first && (spaced || Math.abs(r.top - first.top) > r.height / 2)) {
          put(spaced || /[-–—]$/.test(piece) ? piece : piece + "-", first);
          piece = "";
          first = undefined;
        }
        first ??= r;
        piece += text[i];
      }
      if (first) put(piece, first);
    }
  }
  return { w, h, scale, spread, film };
}
