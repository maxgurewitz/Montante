# Online co-op: building notes

For whoever builds [the design](online-design.md). Nothing in the design is built yet.

## Where things stand

| | |
| --- | --- |
| Live on `main` | Commit `d33396f`. The server (Bun, `server/*.ts`) runs every game. All 462 unit tests pass, and the browser and two-browser checks pass. |
| Work branch | `claude/nice-faraday-vpiofk`. Same code as `main`, plus these two documents. |
| Built from the new design | Nothing. |
| First step | Confirm that Chrome here can connect to a small Rust QUIC server (see "Tools"). If it can't, stop and say so before building anything else. |

## Ground rules for this work

- Nothing goes to `main` until the whole design is built and tested. Pushing `main` publishes the site. Save work to the branch.
- Build the whole design, then test. No partial milestones.
- Get the data right first: messages, the room record, the additions to the game state. No shortcuts there.
- If something forces a change to the design, stop and ask before making it.
- Sword contact must not be degraded. Single player must never need the server.
- The owner's main cost concern is the server's memory per game. Measure it and report the real figure.

## Tools in this environment

| Tool | State |
| --- | --- |
| Rust | `cargo 1.100.1`. Whether crates download here is untested. `crates.io` is on the network allowlist. |
| Go | `go1.27.5`, the fallback if the Rust QUIC crates won't build. `proxy.golang.org` is on the allowlist. |
| Bun | `/root/.bun/bin/bun` 1.4.5. HTTP/3 is experimental and no built-in WebTransport server was found, which is why the server moves to Rust. |
| Chrome | Headless Chromium at `/opt/pw-browsers/chromium`, with Playwright preinstalled. It supports WebTransport. |
| Safari, phones | Not available. The owner has to test those. |

Rust crates to try, in this order: `wtransport` (easiest: it can make a self-signed certificate and give its fingerprint, but calls itself not fully production-ready), then `web-transport-quinn` (used by the Media over QUIC project). Both sit on `quinn`.

Connecting from a page to a local server with a self-signed certificate:

```ts
new WebTransport("https://127.0.0.1:8787/play", {
  serverCertificateHashes: [{ algorithm: "sha-256", value: fingerprintBytes }],
})
// The certificate must be ECDSA P-256 and valid for at most 14 days.
// http://localhost counts as a secure page, so the site itself can stay on HTTP.
```

## What exists today, and what becomes of it

| File | Today | In the new design |
| --- | --- | --- |
| `server/room.ts` (`Match`) | Orders inputs and runs the rules | The ordering moves to Rust. The rules calls go. |
| `server/lobby.ts` (`Lobby`) | Codes, seats, presence, checkpoint files | Moves to Rust, without files. |
| `server/main.ts` | Bun HTTP and WebSocket | Replaced by the Rust binary. |
| `src/wire.ts` | Message and input layout | Rewritten for the new messages. Mirrored in Rust. |
| `src/roomLink.ts` | WebSocket, reconnects, tickets in storage | WebTransport. Keeps the ticket scheme (`montante-room`, `montante-room-tab`). |
| `src/session.ts` (`SharedSession`) | Verified and predicted games, replay, pacing | Kept. See "Session" below. |
| `src/party.ts` | Waiting room, join, rejoin | Kept, plus storage of copies and saves. |
| `src/rules/*` | The game | Three small additions, below. |
| `tests/coop-room.test.mjs` | Two sessions and a `Match`, in one process | Same tests against a small stand-in room written for the tests. |
| `tests/lobby.test.mjs` | The TypeScript lobby | Becomes Rust unit tests. |
| `tools/qa/online-*.mjs` | Two Chrome windows and the Bun server | Same, with the Rust server. |
| `tools/qa/server-load.mjs` | Pretend players over WebSocket | A Rust load generator. Node has no WebTransport client. |

## Behaviour to carry over from `Match` and `Lobby`

These are easy to lose in a rewrite:

- **Only the room may say** `begin`, `away`, `back` (and now `join`, `again`). Strip them from anything a browser sends. `sound()` in `src/wire.ts` holds the other range checks.
- **Late actions.** A gift pick (`take`) always counts. Other actions count if under 15 ticks late. At most 12 are held.
- **Inputs from too far ahead** (more than 120 ticks) are ignored.
- **A browser that has just started** needs both seats' inputs spelled out once, because it has no "last input" to repeat.
- **Codes** have five letters and no vowels.
- **The waiting room.** If one of two leaves before the run begins, whoever stays becomes the host in seat 0, on a fresh one-player game.
- **Leaving for good during a run** marks the fighter away with `leaving`, which skips the minute's grace.
- **Timings.** A place is held for 60 seconds (in the rules, `graceSeconds`). An empty room is forgotten after 10 minutes.
- **A room with nobody connected does not tick.**

## What the server can no longer see

The server used to read the game. Each of these needs the new route:

| It used to | Now |
| --- | --- |
| Read the game's clock to number ticks | Its tick is a plain count of decisions. A browser maps it to the game's clock, which restarts with a new run or a resumed checkpoint. |
| Check the run was lost before "Play again" | `again` is an action. The rules accept it only when the run is lost. |
| Call `enlist()` when a friend joins | `join` is an action. |
| Hear the `checkpoint` cue and write a file | Each browser stores it. |
| Send its own game to a rejoining player | It asks a browser for one. |
| Know the run and how far along it is | Each browser reports the run's seed and ticks played with every hash. |

## Additions to the rules

Keep these minimal. Nothing about fighting changes.

1. **The camera in the game state.** One row per fighter: where the eye and the look-at point are relative to the fighter, plus field of view, aspect and yaw. An input may carry a camera. When it does, the row is updated. `viewOf(seat)` reads the row and adds the fighter's position. Keep the `looked(seat)` bookkeeping in `src/rules/input.ts`: it lets the session skip a replay when the partner's camera changed but no rule looked at it.
2. **Two actions:** `join` (calls `enlist()`), and `again` with a seed (accepted only when the run is lost, and reported with a cue so the session can rebuild both of its games).
3. **Ticks played:** a counter in `Run`, carried by `Checkpoint`. It is what "further along wins" compares.

"Last movement again" is `repeat(last)` as today. "Stopped" is new: no movement, no leap, no actions.

Inputs are rounded to 32-bit precision before the sender's own rules use them (`settle()`), so both machines compute with the same bits. Do the same for the camera offset.

## Session

`SharedSession` assumes today that decided ticks arrive once and in order, and treats a gap as having lost the game. With packets that is no longer true:

- Hold decided ticks by number. Apply them in order, each once. Report "I have everything below N" in every packet sent.
- Send the newest input with the two before it. Keep sending an input that carries an action until its tick is decided.
- Three ways to start: build from a seed, continue from what this browser holds, or load a copy.
- On `give`, reply with the verified game, its tick, the run's seed and ticks played. Compress it in the browser. The server never unpacks it.
- Store the verified game every 5 seconds of confirmed play and when the page is hidden.
- Keep what is there: guessing at most 40 ticks ahead, pacing to arrive about two ticks early, spacing out replays on slow devices, holding a trembling stick steady.

## Server memory

The target is under 10 kB of resident memory per game.

- One fixed-size record per room in one array. Fixed arrays for the last input and early inputs. A byte queue for decided ticks that both browsers have not yet confirmed. No allocation per tick.
- Expect each QUIC connection's own state to be the largest part. Lower `quinn`'s stream and datagram buffer limits, which default to sizes meant for file transfer.
- The load generator should print memory per game, CPU per game and traffic per player, with all rooms fighting.

## Numbers measured so far

| | Value |
| --- | --- |
| One game's data | 80,832 bytes: 9,333 numbers of 8 bytes, plus bookkeeping. 7–10 kB compressed. |
| Largest parts of it | Two fighters 25.8 kB (half is the knocked-down body), the Chimera 12.6 kB, 12 enemies 11 kB. |
| Packing or loading a copy | Under a millisecond. |
| One tick of the rules in Node | About 0.57 ms per fighting room. |
| A replay in Chrome here | Typically 3–7 ms. With the centipede at 120 ms delay, about 15 ms and 55 ms at worst. |
| An input today | 51 bytes, of which 36 are camera. |
| Bun server today | About 150 MB fixed, 4 MB and 4% of a core per fighting game. |

## Still open after the build

- The owner's test on real phones, on Safari and over mobile data.
- A host that passes UDP and allows a real certificate.
- A fallback connection for browsers and networks without QUIC.
- Replay cost on phones.
