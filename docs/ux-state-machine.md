# The state machine around the game

Everything that surrounds a run is one state machine: the title, the menus, the settings, the encyclopedia, the scene picker, the clearing where two players meet, invites, lost connections, saved runs and the way back into them. The game runs on it, and [tla-ts](https://github.com/aidenybai/tla-ts) checks the same files. There is no second copy to keep in step.

What happens inside a run (enemies, gifts, revival, bosses) isn't part of it. That is in [data-layout.md](data-layout.md).

```sh
pnpm verify            # every check, about six minutes on four cores
pnpm verify game       # one of: studies, game, land, computer, phone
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
| `src/ux/kept.ts` | What the browser remembers: a run alone, one with the AI companion, and the last place beside somebody else. |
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
  place: Place;
  dialog?: Settings | Scenes | Encyclopedia | { is: "replace"; plan: Plan };  // the plan would cost a run
  invite?; entry?; hidden; sound;
};
type Place =
  | { at: "title"; stopped: boolean }   // never in "co-op". A whole run alone may stand behind it
  | { at: "clearing"; sheet: Sheet }
  | { at: "fight"; menu: "closed" | "open"; night: boolean }             // alone, or with the AI companion
  | { at: "fight"; menu: "closed" | "open" | "leaving"; room: Room }     // beside somebody else
  | { at: "fallen"; over: boolean; night: boolean } | { at: "fallen"; over: boolean; room: Room };
type Sheet =
  | { at: "choose" } | { at: "code"; unknown: boolean } | { at: "invited" } | { at: "companion" }
  | { at: "calling"; call: Call }       // the page can't hear the room, or not yet
  | { at: "refused"; call: Call; why: "full" | "busy" | "version" }
  | { at: "room"; room: Room; mate: Mate };
type Call =
  | { want: "invite" } | { want: "link"; code; sent? } | { want: "code"; code } | { want: "find"; code? };
type Mate =
  | { is: "nobody"; left: boolean; sent? } | { is: "here"; mine: boolean; theirs: boolean } | { is: "away"; mine: boolean };

type Kept = { solo?: Run; pair?: Run; seat?: { code; who; begun } };     // what the browser remembers

function step(ux: Ux, now: Happening, kept: Kept): { ux: Ux; kept: Kept; does: Deed[] };

class Desk {
  tell(now: Happening) {                // from a button, the page, the run or the room
    const next = step(this.ux, now, shelf.read());
    shelf.write(next.kept);
    putInAddress(next.ux);              // so that a reload leads to the same thing
    for (const deed of next.does) page.does(deed);   // "lay the land", "call the room", "chime"
    page.shows(next.ux, next.kept);     // look(ux, kept) and its words
  }
}
```

The types leave out what can't be. There is no "refused, but connected", and nobody is ready while they are alone. Whatever the browser remembers is only in `Kept`. A screen that needs it, such as **Go back to your run**, looks there.

No other code decides which screen comes next. A view draws what `look` returns, and a press sends the happening that `look` put on that button. The checks press buttons through the same `look`, so they can't press something that a player couldn't.

## Where the player can be

```mermaid
stateDiagram-v2
  [*] --> title: page loaded
  [*] --> clearing: page loaded with an invite, or in co-op a moment ago
  [*] --> fight: page loaded in a run with the AI companion, stopped
  title --> fight: New game, Continue
  title --> clearing: Co-op
  clearing --> title: Back from the first question
  clearing --> fight: both are ready, or the companion arrives, or a kept run
  fight --> fight: menu, Leave?, Escape
  fight --> title: Main menu
  fight --> clearing: Leave a run for two
  fight --> fallen: everybody is down
  fallen --> fight: Play again, wake in the grass
  fallen --> title: Main menu
  fallen --> clearing: two who fell together, by themselves
```

### In the clearing

```mermaid
stateDiagram-v2
  choose: Who fights beside you?
  code: Enter the code
  invited: You're invited
  companion: The companion walks in
  calling: Walking to the clearing
  refused: Taken, full or outdated
  state room {
    nobody --> here: somebody comes
    here --> away: their line drops
    away --> here
    here --> nobody: they leave
    here --> ready: one, then both
  }
  [*] --> choose
  [*] --> invited: a link
  [*] --> calling: a room where one was a moment ago
  choose --> calling: Invite, Find, Go back to your run
  choose --> code
  choose --> companion
  code --> calling
  calling --> code: no such code
  invited --> calling: Join them
  calling --> room: the room answers
  room --> calling: the line drops
  calling --> companion: Fight with the AI instead
  calling --> refused
  refused --> calling: Try again, Invite them instead
  refused --> choose
  calling --> choose: Back
  room --> choose: Back
  calling --> fight: the run goes on
  room --> fight
  companion --> fight
  fight: the run
```

"Calling" is one situation, whether the server sleeps, the line is bad or the page has just asked. The page goes on calling by itself, and the AI companion is offered from the first moment.

### Who gets which place

The browser draws a secret number, one for every server, and says it with every call. The server knows by it whether somebody has a place already. So a link means the same for a friend who comes for the first time, for one who reloads and for one who returns a week later. An invite never runs out: if the server has forgotten the room, it opens it again. The number is no account. It stays in this browser, the partner never sees it, and two tabs of one browser count as one player.

The browser remembers one run beside somebody else. Starting one with another person asks first, as it gives up the way back.

Settings, the encyclopedia, the scene picker and the question whether to give up a run lie over a menu. While one is open, nothing under it can be pressed. Back and Escape close it, and go no further.

## What is promised

Each of these is checked in every state that can be reached, in any order of events.

**In every state**

- There is something to press, unless the player is fighting or a fall is still being shown.
- The title is at most eight presses away, whatever the server does.
- The title belongs to the ordinary game, and **Co-op** is on it.
- No dialog lies over a running fight.
- Nobody is hit while they don't look at the page. A run alone stops. Online, the page hangs up, and the room protects the fighter.
- Only a run for two ever has a room. Playing alone never calls a server.
- Whoever left a run for two finds the way back in the clearing, and it leads there, until the run is over or they give it up.
- The screen tells the truth. "Your friend is here" appears only if they are, "This place is taken" only for somebody who has none there, and so on for every sheet.
- The advice works. After "Reload this page", a reload leads to the same invite or run, and "Try again" asks for the same thing.

**In every step**

- No run is lost unless the player confirms it or it ends in a fall. That goes for the run alone, the one with the AI companion and the one beside somebody else.
- When somebody walks in, it chimes. It also chimes for whoever arrives and finds the other one there.
- Back never goes further than closing the dialog.

## The checks

| Check | The page | States |
| --- | --- | --- |
| `studies` | A test page without a server: every dialog, scene and saved run, spoiled saves, deep links into the encyclopedia. | 7,206 |
| `game` | The page that everybody plays on, where **New game** starts at once. Here it knows no server, so **Co-op** offers the AI companion. | 2,400 |
| `land` | A test page whose address asks for certain land. | 5,024 |
| `computer` | The page that everybody plays on, online on a computer, where a hidden page goes on calling its room. A friend's room and the player's own, one after the other or at once. | 49,123 |
| `phone` | The same on a phone, which stops hidden pages. | 44,707 |

Between any two steps the server can answer, refuse, be full, be newer than the page or forget a room. The line can drop, a partner can come, go, get ready or fall silent, the player can press anything, reload, close the tab, come back by an old link, or open the same place in another tab.

The checker goes through all of these orders, not a sample of them. If a promise breaks, it prints the shortest list of steps that leads there, by the names in the `.tla.ts` files.

## What it found

The first version of the machine was the game's old behavior, moved over as it was. These faults were in the live game or its last build. Each was found by a check, or by reading the old code while writing the promises.

Afterwards the design itself became simpler: one number for the browser instead of a ticket for each place, one remembered run instead of several, one way of calling, and the clearing after every fall together. The last column says which faults that has made impossible. The others are fixed.

| | What went wrong | Now | Found by |
| --- | --- | --- | --- |
| 1 | Play a scenario or open the co-op page while an ordinary run is saved, then pick the ordinary game: the saved run was gone, and nobody had asked. The same happened with **New game** over a checkpoint. | It asks "Replace current game?" first. | check |
| 2 | The host's line dropped and came back. The guest, waiting in another tab, heard no chime. | It chimes for both. | check |
| 3 | Type a friend's code and be told to reload for a newer edition: after the reload, a link or a place in a run was lost. | A reload leads back to the invite or the place. A code that was typed has to be typed again. | check |
| 4 | The line drops, the player presses Back, then follows the same invite again: "This place is taken". The room was still keeping the place for the player themselves. | Can't happen. | check |
| 5 | Follow the link of a room where one still has a place, for example after closing the tab during a run: "This place is taken". | Can't happen. | reading |
| 6 | Hold places in two runs, go back to the older one and step out again: the newer one was forgotten. | Can't happen: there is one, and giving it up is a question. | check |
| 7 | Close the tab during a run, then invite or find somebody else: the way back to that run was gone. | It asks "Give up your run?" first. | reading |
| 8 | Come by a friend's invite, lose that place, and invite somebody oneself: the friend's place was forgotten while the room still kept it. | Can't happen: the invite leads back to it. | check |
| 9 | Press **Fight with the AI instead** while looking for a partner, with a run with the companion saved: it was overwritten without a word. | It asks "Start a new run?" first. | reading |
| 10 | Go back to a run while the server is full: the place was given up, and **Try again** started something new. | **Try again** asks for the same place. | reading |
| 11 | A guest whose kept place had run out was told "Your invite has run out", as if they had sent one. | Can't happen: invites don't run out. | reading |
| 12 | Open settings after both have fallen, and the partner starts the next run: the dialog stayed over the fight. | A run that begins closes it. | reading |
| 13 | Open the same place in two tabs: each threw the other off the line, over and over. | The latest tab has it. The other one shows the choices. | reading |
| 14 | A link to an entry of the encyclopedia did nothing while a run was waiting on the title. | It opens. | reading |
| 15 | Type a wrong code and reload before the server has answered: the page called the wrong code "an invite". | A typed code gets into the address only once the server knows such a room. | check |

"Reading" means that writing the promise down was enough to see that the old code broke it. Number 15 was in the simpler design, and never went live.

## What it doesn't show

- **The code that carries out the deeds.** `main.ts`, `party.ts` and the views do what the machine asks, and tell it what happens. That they do so correctly is up to the tests and the browser checks in `tools/qa`.
- **The server.** `world.ts` describes what it can answer. It was written from the server's code, but nothing compares the two.
- **Three rooms at once.** There is one name for a friend's room and one for the player's own.
- **Times.** "After ten minutes" is just something that may happen, early, late or never.
- **Values that change no screen**: the volume sliders, the recording panel and the study tools.
- **Words.** Which text belongs to which state is checked by the promise about the truth, and what it says is up to the reader.

## Changing it

1. A new screen is a new case in `Sheet`, `Place` or `Dialog`. TypeScript then points at every `switch` that has to deal with it.
2. Its buttons go into `look.ts` and its text into `words.ts`.
3. If the outside world can do something new, add it to `world.ts` and to the `.tla.ts` files as an exported function.
4. Run `pnpm verify`.

tla-ts turns the machine into a form that it can go through quickly, and a few habits keep it that way: import by name, keep no shared objects at the top of a file, return new objects instead of changing old ones, and use `switch` rather than a lookup table. With anything else it still works, but takes far longer.
