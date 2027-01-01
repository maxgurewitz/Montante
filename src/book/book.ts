import "./book.css";

// The menus as pages of a book printed about 1620, and its lettering over the
// fight. A page wears it while #game has `data-book`; the rules for that are in
// book.css. What is drawn there is made by tools/book.
const game = document.getElementById("game")!, menu = game.querySelector<HTMLElement>(".menu")!;

function make(tag: string, className: string, html = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.innerHTML = html;
  return node;
}

// What a title page says besides the title. Nobody needs it to play.
const rest = [
  make("p", "book-claim", "or <b>The Art of the</b> <b>Great Sword,</b> <i>proved upon divers Beasts</i>"),
  make("p", "book-imprint", "Printed for the Keeper,<br>at the Sign of the Oak"),
];
const cover = make("div", "book-cover", "<i></i>");
const tools = make("div", "", `<label><input type="checkbox" checked> Book style</label><button type="button">Open the cover again</button>`);
tools.id = "book-tools";
for (const node of [...rest, cover]) node.setAttribute("aria-hidden", "true");

const [box, again] = [tools.querySelector("input")!, tools.querySelector("button")!];
let worn = false;
box.onchange = () => { box.blur(); show(); };
again.onclick = () => {
  again.blur();
  cover.classList.add("shut");
  setTimeout(() => cover.classList.remove("shut"), 700);
};
// The keys belong to the fighter.
tools.onkeydown = e => { if (e.key !== "Escape") e.stopPropagation(); };
const show = () => { game.toggleAttribute("data-book", box.checked); };

export function wearBook() {
  if (worn) return;
  worn = true;
  menu.querySelector("h1")!.after(rest[0]);
  menu.append(rest[1], cover);
  game.append(tools);
  show();
}
