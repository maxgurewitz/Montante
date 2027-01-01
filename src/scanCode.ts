import { encode } from "uqr";

// A camera only finds it with an empty margin of this many squares around it.
const margin = 4;

// Draws an address into an <svg> with one <path>, as a code for somebody else's
// camera. One unit is one square. What it stands on is up to the page, as long
// as that is the lighter of the two: not every camera reads them the other way.
export function drawScanCode(picture: SVGSVGElement, address: string) {
  // It is shown by a screen, where nothing wears off. So it needs few spares,
  // and has larger squares instead.
  const { data, size } = encode(address, { ecc: "L", border: margin });
  let squares = "";
  for (const [y, row] of data.entries()) {
    for (let x = 0; x < size; x++) {
      const from = x;
      while (row[x]) x++;
      if (x > from) squares += `M${from} ${y}h${x - from}v1h${from - x}z`;
    }
  }
  picture.setAttribute("viewBox", `0 0 ${size} ${size}`);
  picture.querySelector("path")!.setAttribute("d", squares);
}
