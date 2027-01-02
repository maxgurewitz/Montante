import "./book.css";
import type { Folio } from "./folio";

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

const title = `<p class="book-name">Montante</p>
  <p>or <b>The Art of the</b> <b>Great Sword,</b> <i>proved upon divers Beasts</i></p>
  <p class="book-imprint">Printed for the Keeper,<br>at the Sign of the Oak</p>`;
// The book itself is only there while the game loads. Afterwards the clearing
// has the screen to itself.
const book = make("div", "book shut", `<div class="book-page">
  ${title}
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

// ---- The pages that are printed in a real book (folio.ts): the menu over a
// fight, the dialogs, and the encyclopedia, which is made when it is first opened.
const menu = game.querySelector<HTMLElement>(".menu")!, overlay = document.getElementById("overlay")!;
const dialogs = ["replace-run", "scenario-dialog", "settings"].map(id => document.getElementById(id)!);
function compose() {
  for (const page of [menu, ...dialogs]) {
    page.prepend(make("div", "book-head"));
    page.append(make("div", "book-end", "<i></i><span>Finis.</span>"));
    if (page === menu || page.id === "replace-run") page.prepend(make("div", "book-front", `<div>${title}</div>`));
    for (const part of page.querySelectorAll(":scope > :is(.book-head,.book-end,.book-front)")) part.setAttribute("aria-hidden", "true");
    page.toggleAttribute("data-page", page !== menu);
  }
  const aside = make("span", "book-aside", "for the Ease of the Reader");
  aside.setAttribute("aria-hidden", "true");
  document.getElementById("settings-title")!.append(aside);
}
// Before a game there is only lettering over the clearing, and a run for two has
// its own sheet of paper.
const overFight = () => !overlay.hidden && !game.matches("[data-boot],[data-company],[data-mode='ready'],[data-mode='menu']");
const openPage = () => !game.hasAttribute("data-book") ? undefined
  : game.querySelector<HTMLElement>("dialog[open]:is([data-page],#encyclopedia)") ?? (overFight() ? menu : undefined);

let folio: Folio | undefined, binding: Promise<void> | undefined;
async function bind() {
  try {
    const { Folio } = await import("./folio"), made = new Folio(openPage);
    await made.ready();
    folio = made;
  } catch (error) { console.error(error); }
  finally { game.removeAttribute("data-binding"); }
}
function look() {
  menu.toggleAttribute("data-page", overFight());
  const encyclopedia = document.getElementById("encyclopedia");
  if (encyclopedia) watch.observe(encyclopedia, { attributes: true, attributeFilter: ["open"] });
  if (folio) folio.stir();
  else if (openPage() && !binding) {
    // Nobody needs to see the flat pages first.
    game.setAttribute("data-binding", "");
    binding = bind();
  }
}
const watch = new MutationObserver(look);

export function wearBook() {
  if (worn) return;
  worn = true;
  game.append(book, tools);
  show();
  open();
  compose();
  watch.observe(game, { childList: true, attributes: true, attributeFilter: ["data-book", "data-boot", "data-mode", "data-company"] });
  watch.observe(overlay, { attributes: true, attributeFilter: ["hidden"] });
  for (const dialog of dialogs) watch.observe(dialog, { attributes: true, attributeFilter: ["open"] });
  // What the first look into the book needs, once the game has loaded.
  setTimeout(() => { void import("./folio").catch(() => {}); }, 6000);
}
