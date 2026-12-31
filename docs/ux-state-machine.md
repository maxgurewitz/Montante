# The state machine around the game

Everything that surrounds a run is one state machine: the title, the menus, the settings, the encyclopedia, the scene picker, the clearing where two players meet, invites, lost connections, saved runs and the way back into them. The game runs on it, and [tla-ts](https://github.com/aidenybai/tla-ts) checks the same files. There is no second copy to keep in step.

What happens inside a run (enemies, gifts, revival, bosses) isn't part of it. That is in [data-layout.md](data-layout.md).

```sh
pnpm verify            # every check, about 14 minutes on four cores
pnpm verify alone      # one of: alone, invited, phone, hosting, places
```

## How it fits together

```mermaid
flowchart LR
  player[Player, page, run, room] -- "something happened" --> desk
  desk[desk.ts] -- "state + happening" --> machine[machine.ts]
  machine -- "next state, memory, deeds" --> desk
  desk -- "deeds" --> doers[main.ts, party.ts]
  desk -- "state" --> look[look.ts + words.ts]
  look --> views[menus.ts, coopView.ts, encyclopedia]
  desk <-- "memory" --> shelf[shelf.ts]
  checks[tests/ux with tla-ts] -. "calls the same functions" .-> machine
  checks -. "presses the same buttons" .-> look
```

| File | What it does |
| --- | --- |
| `src/ux/machine.ts` | The machine. One function, `step`, says what follows from everything that can happen. It never looks at the page, the clock or the network. |
| `src/ux/kept.ts` | What the browser remembers: runs, and places in rooms. |
| `src/ux/look.ts` | Which screen a state is, and every button on it with what that button tells the machine. |
| `src/ux/words.ts` | The text of every screen and button. |
| `src/ux/desk.ts` | Runs the machine. The rest of the game tells it what happened, and it has the results carried out. |
| `src/ux/shelf.ts` | Reads and writes the memory in the browser's storage. |
| `tests/ux/world.ts` | Everything the machine doesn't control: the server, a partner, bad lines, reloads. It also holds the promises. |
| `tests/ux/*.tla.ts` | What can happen in each check, and what must always be true. |

In simplified form:

```ts
type Ux = {
  boot: "loading" | "ready";
  scene?: string;                       // undefined is the ordinary game, "co-op" the run for two
  place:                                // exactly one of
    | { at: "title"; run?: Run }        // `run` is what Continue would go on with
    | { at: "clearing"; sheet: Sheet }  // choose, code, invited, companion, room, over
    | { at: "fight"; menu: "closed" | "open" | "leaving" }
    | { at: "fallen"; over: boolean };
  dialog?: "settings" | "scenes" | "replace" | "encyclopedia";
  room?: { code; token; line; mate; mine; theirs; begun; ... };  // only while calling or in a room
  invite?; entry?; hidden; sound;
};

function step(ux: Ux, now: Happening, kept: Kept): { ux: Ux; kept: Kept; does: Deed[] };

class Desk {
  tell(now: Happening) {                // from a button, the page, the run or the room
    const next = step(this.ux, now, shelf.read());
    shelf.write(next.kept);
    putInAddress(next.ux);              // so that a reload leads to the same thing
    for (const deed of next.does) page.does(deed);   // "lay the land", "call the room", "chime"
    page.shows(next.ux);                // look(ux) and its words
  }
}
```

No other code decides which screen comes next. A view draws what `look` returns, and a press sends the happening that `look` put on that button. The checks press buttons through the same `look`, so they can't press something that a player couldn't.

## Where the player can be

```mermaid
stateDiagram-v2
  [*] --> title: page loaded
  [*] --> clearing: page loaded with an invite, or in a room a moment ago
  title --> fight: New game, Continue
  title --> clearing: New game, for two
  clearing --> title: Back from the first question
  clearing --> fight: both are ready, or the companion arrives, or a kept run
  fight --> fight: menu, Leave?, Escape
  fight --> title: Main menu
  fight --> clearing: Leave a run for two
  fight --> fallen: everybody is down
  fallen --> fight: Play again, wake in the grass
  fallen --> title: Main menu
  fallen --> clearing: Choose someone else
```

### In the clearing

```mermaid
stateDiagram-v2
  choose: Who fights beside you?
  code: Enter the code
  invited: You're invited
  companion: The companion walks in
  over: It came to nothing, and why
  state room {
    calling --> slow: no answer for four seconds
    calling --> waiting: the room answers
    slow --> waiting
    waiting --> here: somebody comes
    here --> ready: one, then both
    here --> away: their line drops
    away --> here
    here --> left
    left --> here: the next one comes
  }
  [*] --> choose
  [*] --> invited: a link
  choose --> room: Invite, Find, Go back to your run
  choose --> code
  choose --> companion
  code --> room
  code --> code: no such code
  invited --> room: Join them
  room --> choose: Back
  room --> over: refused
  over --> room: Try again, Make a new invite
  over --> choose
  room --> fight
  companion --> fight
  fight: the run
```

Settings, the encyclopedia, the scene picker and "Replace current game?" lie over a menu. While one is open, nothing under it can be pressed. Back and Escape close it, and go no further.

## What is promised

Each of these is checked in every state that can be reached, in any order of events.

**In every state**

- There is something to press, unless the player is fighting or a fall is still being shown.
- The title is at most eight presses away, whatever the server does.
- No dialog lies over a running fight.
- Nobody is hit while they don't look at the page. A run alone stops. Online, the page hangs up, and the room protects the fighter.
- Only a run for two ever has a room. Playing alone never calls a server.
- A place in a run for two is remembered until the player gives it up or the room is gone, and the clearing offers the way back.
- The screen tells the truth. "Your friend is here" appears only if they are, "This invite has run out" only for somebody else's invite, and so on for every sheet.
- The advice works. After "Reload this page", a reload leads to the same invite or run, and "Try again" asks for the same thing.

**In every step**

- No saved run is lost unless the player confirms it or the run ends in a fall.
- When somebody walks in, it chimes.
- Back never goes further than closing the dialog.
- Nobody is kept out of a room by a place that they hold there themselves.

## The checks

| Check | World | States |
| --- | --- | --- |
| `alone` | One player or the AI companion, no server. Every dialog, scene and saved run, spoiled saves, deep links into the encyclopedia. | 2,458 |
| `invited` | A friend's invite on a computer. | to be counted again |
| `phone` | The same on a phone, which stops hidden pages. | to be counted again |
| `hosting` | Rooms that the player opens or finds, one after another. | to be counted again |
| `places` | A friend's room and one of the player's own at once, for places here and runs there. | 104,901 |

Between any two steps the server can answer, refuse, be full, be newer than the page or forget a room. The line can drop, a partner can come, go, get ready or fall silent, the player can press anything, reload, close the tab, come back by an old link, or open the same place in another tab.

The checker goes through all of these orders, not a sample of them. If a promise breaks, it prints the shortest list of steps that leads there, by the names in the `.tla.ts` files.

## What it found

The first version of the machine was the game's old behavior, moved over as it was. These faults were in the live game or its last build. Each was found by a check, or by reading the old code while writing the promises, and each is fixed.

| | What went wrong | Now | Found by |
| --- | --- | --- | --- |
| 1 | Play a scenario or open the co-op page while an ordinary run is saved, then pick the ordinary game: the saved run was gone, and nobody had asked. The same happened with **New game** over a checkpoint. | It asks "Replace current game?" first. | `alone` |
| 2 | The host's line dropped and came back. The guest, waiting in another tab, heard no chime. | It chimes for both. | `invited` |
| 3 | Type a friend's code and be told to reload for a newer edition: after the reload, the code was forgotten. A link or a place in a run was lost in the same way. | A reload leads back to the invite or the place. | `invited` |
| 4 | The line drops, the player presses Back, then follows the same invite again: "This place is taken". The room was still keeping the place for the player themselves. | They return to their own place. | `invited` |
| 5 | Follow the link of a room where one still has a place, for example from a run that one stepped out of by closing the tab: "This place is taken". | The same. | reading |
| 6 | Hold places in two runs, go back to the older one and step out again: the newer one was forgotten. | Both are kept, the latest first. | `places` |
| 7 | Close the tab during a run, then invite or find somebody else: the way back to that run was gone. | It is kept. | reading |
| 8 | Come by a friend's invite, lose that place, and invite somebody oneself: the friend's place was forgotten while the room still kept it. | A clearing of one's own no longer replaces it. | `places` |
| 9 | Press **Fight with the AI instead** while looking for a partner, with a run with the companion saved: it was overwritten without a word. | The choices come up first, with **Go on with the AI**. | reading |
| 10 | Go back to a run while the server is full: the place was given up, and **Try again** started something new. | **Try again** asks for the same place. | reading |
| 11 | A guest whose kept place had run out was told "Your invite has run out", as if they had sent one. | The page walks in again by the same code. If that fails, it says whose invite it was. | reading |
| 12 | Open settings after both have fallen, and the partner starts the next run: the dialog stayed over the fight. | A run that begins closes it. | reading |
| 13 | Open the same place in two tabs: each threw the other off the line, over and over. | The latest tab has it. The other one shows the choices. | reading |
| 14 | A link to an entry of the encyclopedia did nothing while a run was waiting on the title. | It opens. | reading |

"Reading" means that writing the promise down was enough to see that the old code broke it. The four online checks were still a single one at the time. The table names the one that covers the fault today.

## What it doesn't show

- **The code that carries out the deeds.** `main.ts`, `party.ts` and the views do what the machine asks, and tell it what happens. That they do so correctly is up to the tests and the browser checks in `tools/qa`.
- **The server.** `world.ts` describes what it can answer. It was written from the server's code, but nothing compares the two.
- **Two of the player's own rooms at once, or three places at once.** The browser remembers one place in a clearing and two runs. Whoever is in more than that loses the way back to the oldest.
- **Times.** "After four seconds" or "for ten minutes" is just something that may happen, early, late or never.
- **Values that change no screen**: the volume sliders, the recording panel and the study tools.
- **Words.** Which text belongs to which state is checked by the promise about the truth, and what it says is up to the reader.

## Changing it

1. A new screen is a new case in `Sheet`, `Place` or `Dialog`. TypeScript then points at every `switch` that has to deal with it.
2. Its buttons go into `look.ts` and its text into `words.ts`.
3. If the outside world can do something new, add it to `world.ts` and to the `.tla.ts` files as an exported function.
4. Run `pnpm verify`.

tla-ts turns the machine into a form that it can go through quickly, and a few habits keep it that way: import by name, keep no shared objects at the top of a file, return new objects instead of changing old ones, and use `switch` rather than a lookup table. With anything else it still works, but takes far longer.
