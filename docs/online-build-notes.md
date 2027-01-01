# Online co-op: building notes

For whoever works on [the design](online-design.md) next.

## Code map

| File | What it does |
| --- | --- |
| `src/wire.ts` | Every message and packet. The server has the same in Rust. `tests/wire-examples.json` holds examples that both are tested against. The server's repository keeps a copy, which has to change along with this one. |
| `src/session.ts` (`SharedSession`) | The verified and the predicted game, replay, pacing, copies. |
| `src/roomTransport.ts` | The two ways to reach a room, and which server a link names. |
| `src/roomLink.ts` | The line to a room, which calls back by itself. |
| `src/roomStore.ts` | The copy and the checkpoint in the browser's storage. |
| `src/party.ts` | Calls the room, plays its game, and says what a browser holds. It tells the state machine what it hears. |
| `src/ux` | What the player sees of all that, and what is remembered of a room. [The state machine around the game](ux-state-machine.md) explains it. |
| `tests/room.support.mjs` | A small stand-in for the room, to test the browser's half without a server. |

## Traps

- **Only the room may say** `join`, `away` and `back`. The server drops them from anything a browser sends.
- **The room's tick isn't the game's clock.** It counts decisions. The clock starts over with a new run or a resumed checkpoint.
- **A copy has to include the newcomer.** Someone who joins enters the game with the next tick, so `give` names the first tick after which a copy is any use.
- **A dead server says no goodbye.** A browser notices after a few seconds of silence. A check that restarts the server has to wait for that.
- **An undone kill looks like an arrival.** When a guess is taken back, an enemy returns to where it was. That isn't somebody appearing on screen.
- **Inputs are rounded** to 32 bits before the sender's own rules use them (`settle()`), so both machines compute with the same bits.
- **The room's limits have to be as wide as the controls.** It refuses inputs that make no sense. A press is repeated until it counts, so one that is wrongly refused comes back in every packet. The checks fail if the room refuses anything at all.
- **No news isn't lateness.** The room says how early the newest input was, and that figure falls while nothing arrives. Only an input that has just arrived says anything about the clock.
- **A frozen page isn't a silent line.** Timers fire before the waiting packets are read, so silence is counted in looks and not in seconds.
- **Changing any rule changes the edition**, a hash of the source. Two editions can't share a room, and a stored copy from another edition is ignored in favour of the checkpoint.

## Checks

| | |
| --- | --- |
| `pnpm test` | The rules, the session, the messages and the browser's half of a WebSocket. |
| `tools/qa/online-*.mjs` | Two real browsers and the real server on a scripted clock, over either transport. The README lists them. `QA_LAG` and `QA_LOSS` make the line worse. |

## Still open

- Real phones, Safari and mobile data. None of them can be tried in the environment this was built in. Firefox is untested as well.
- How the WebSocket transport feels on a poor mobile network. TCP holds everything back after a loss, and the checks here only imitate delays and losses above it.
- A cheap host that passes UDP, for the better transport.
- The cost of a replay on phones.
