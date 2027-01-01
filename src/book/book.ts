import "./book.css";

// The menus as pages of a book printed about 1620, and its lettering over the
// fight. A page wears it while #game has `data-book`; the rules for that are in
// book.css. What is drawn there is made by tools/book.
const game = document.getElementById("game")!;

function make(tag: string, className: string, html = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.innerHTML = html;
  return node;
}

// The book itself is only there while the game loads. Afterwards the clearing
// has the screen to itself.
const book = make("div", "book shut", `<div class="book-page">
  <p class="book-name">Montante</p>
  <p>or <b>The Art of the</b> <b>Great Sword,</b> <i>proved upon divers Beasts</i></p>
  <p class="book-imprint">Printed for the Keeper,<br>at the Sign of the Oak</p>
  <div class="book-cover"><i></i></div>
</div>`);
book.setAttribute("aria-hidden", "true");
const tools = make("div", "", `<label><input type="checkbox" checked> Book style</label><button type="button">Show the book again</button>`);
tools.id = "book-tools";

const [box, again] = [tools.querySelector("input")!, tools.querySelector("button")!];
const open = () => setTimeout(() => book.classList.remove("shut"), 900);
let worn = false, away = 0;
box.onchange = () => { box.blur(); show(); };
again.onclick = () => {
  again.blur();
  book.classList.add("shut", "shown");
  void import("./foley").then(({ rustle }) => setTimeout(rustle, 900, "open", .5));
  open();
  clearTimeout(away);
  away = window.setTimeout(() => book.classList.remove("shown"), 5000);
};
// The keys belong to the fighter.
tools.onkeydown = e => { if (e.key !== "Escape") e.stopPropagation(); };
const show = () => { game.toggleAttribute("data-book", box.checked); };

// The encyclopedia is made when somebody first opens it. Then it gets a real
// book to be printed in.
async function bind(dialog: HTMLDialogElement) {
  // Nobody needs to see the flat pages first.
  dialog.setAttribute("data-binding", "");
  try {
    const { Folio } = await import("./folio");
    await new Folio(dialog, () => game.hasAttribute("data-book")).ready();
  } catch (error) { console.error(error); }
  finally { dialog.removeAttribute("data-binding"); }
}
const watch = new MutationObserver(() => {
  const dialog = document.querySelector<HTMLDialogElement>("#encyclopedia");
  if (!dialog) return;
  watch.disconnect();
  void bind(dialog);
});

export function wearBook() {
  if (worn) return;
  worn = true;
  game.append(book, tools);
  show();
  open();
  watch.observe(game, { childList: true });
  // What the first look into the encyclopedia needs, once the game has loaded.
  setTimeout(() => { void import("./folio").catch(() => {}); }, 6000);
}
