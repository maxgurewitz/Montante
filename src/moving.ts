// The game has moved from GitHub's address to one of its own. A browser keeps
// runs and settings for one address alone. So the old page hands them over in
// the link that it sends its visitors on with:
//
//   old address   forward/page.ts   forwardTo()  ──►  new address/#moving=…
//   new address   src/moveIn.ts     moveIn()     ──►  localStorage
//
// Whatever has been played or set here already stays as it is. And everything
// is taken only once, or a run that has ended here would come back with every
// visit by way of an old bookmark.
export const oldHome = "https://maxgurewitz.github.io", newHome = "https://montante.maxgurewitz.com";
const word = "#moving=", done = "montante-moved";
type Shelf = Pick<Storage, "getItem" | "setItem" | "key" | "length">;

const ours = /^(montante|ashen-vigil)-[\w-]+$/;
// Copies of a whole game are long, and another edition can't read them. Every
// run has its checkpoint besides. A recording lies where no other page gets at it.
const stays = /-(now|copy)$|-pending-recording$/;
// These are only of use together. A place in a room belongs to the browser that
// the server knows by its number.
const sets = [
  ["montante-run", "montante-run-now"], ["montante-pair", "montante-pair-now"],
  ["montante-browser", "montante-room", "montante-room-run", "montante-room-copy"],
];

function packUp(shelf: Shelf) {
  const box: Record<string, string> = {};
  for (let i = 0; i < shelf.length; i++) {
    const key = shelf.key(i)!;
    if (ours.test(key) && !stays.test(key) && key !== done) box[key] = shelf.getItem(key)!;
  }
  return Object.keys(box).length ? word + encodeURIComponent(JSON.stringify(box)) : "";
}

// The same page at the new address, with the same question in it, such as a
// room to join. The first folder of the old address was the name of the game.
export function forwardTo(from: URL, shelf: Shelf | undefined): string {
  const page = from.pathname.split("/").slice(2).join("/"), to = new URL(newHome);
  to.pathname = "/" + page;
  to.search = from.search;
  // Only the game itself can unpack.
  to.hash = /^(qa\/)?(index\.html)?$/.test(page) && shelf && packUp(shelf) || from.hash;
  return to.href;
}

// Tells whether the address holds a box, which has to come off it. `from` is
// the page that led here, as nobody else may put things on this shelf.
export function moveIn(hash: string, from: string, shelf: Shelf): boolean {
  if (!hash.startsWith(word)) return false;
  if (!URL.canParse(from) || new URL(from).origin !== oldHome || shelf.getItem(done)) return true;
  let box: unknown;
  try { box = JSON.parse(decodeURIComponent(hash.slice(word.length))); } catch { return true; }
  if (!box || typeof box !== "object") return true;
  const has = (key: string) => shelf.getItem(key) !== null;
  // Look at all of it first, as the first part of a set would keep out the rest.
  const wanted = Object.entries(box).filter(([key, value]) => typeof value === "string" && ours.test(key) && !stays.test(key)
    && !(sets.find(set => set.includes(key)) ?? [key]).some(has));
  for (const [key, value] of wanted) shelf.setItem(key, value);
  shelf.setItem(done, "1");
  return true;
}
