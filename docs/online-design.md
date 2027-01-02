# Online co-op: design

Status: built. It replaces a server that ran every game itself. [Section 18](#18-numbers) has the measurements, and [section 19](#19-where-the-build-differs-from-the-plan) lists where the build differs from what was planned. The server has since moved to a private repository, and a second transport was added ([section 6](#6-the-connection)).

Sections marked **(detail)** are choices I made while writing this down. They're collected again in [section 16](#16-details-we-havent-discussed).

## 1. The idea

The browsers run the game. The server introduces the players and decides whose input counts on each tick. It never runs the game and stores none of its data.

```
 browser A ── inputs ──▶ ┌──────────────────────┐ ◀── inputs ── browser B
 runs the game           │ server               │           runs the game
 ◀── what counted ────── │ orders inputs        │ ────── what counted ──▶
                         │ no rules, no game    │
                         │ data, no disk        │
                         └──────────────────────┘
```

Both browsers apply the same inputs in the same order to the same rules, so they hold the same game. Each one also plays a little ahead of the server's decisions so that your own fighter responds at once, and corrects itself when a guess turns out wrong.

## 2. Goals

| Goal | How this design meets it |
| --- | --- |
| The server is cheap per game, above all in memory | It holds a room record and two connections. The target was 10 kB per game. It takes 30 kB, almost all of it inside the QUIC library (section 18). |
| Your own fighter responds at once | Each browser plays ahead and rolls back (as before). |
| Poor mobile networks are handled well | QUIC packets that don't wait for each other, each repeating the last few ticks. The WebSocket transport gives this up. |
| A partner can drop out and come back | Their fighter is made safe. They get the game back from the most current copy that exists. |
| A run survives a reload | The saved run and a recent backup copy live in the browser's storage. |
| Sword contact is not degraded | The rules are untouched. Blades still meet the exact meshes. |
| Single player needs no server | Unchanged. |

Not goals for now: falling back from one transport to the other during play, direct browser-to-browser connections, preventing cheating, more than two players.

## 3. Who holds what

| Data | Where the truth is | Notes |
| --- | --- | --- |
| Which input counts on which tick | Server | Decided once and never revised. Includes joining, dropping out and coming back. |
| The game state | Each browser, worked out from those inputs | Identical in both. A slower browser is behind, never different. |
| A backup copy of the game | Each browser's own storage | Written every few seconds and when the page is hidden. |
| The saved run (checkpoint) | Both browsers' storage | Written when a wave ends. |
| Room code, seats, whose browser has which, who is connected | Server, in memory | Forgotten ten minutes after the last player leaves. A link opens the room again. |
| Which browser this is | Each browser's own storage | A random number, another one for every server. |

The server's only knowledge of a game is two numbers: which tick it has reached, and how many ticks the run has been played in total.

## 4. A tick, end to end

A tick is one step of the rules, 1/60 of a second.

```ts
// Browser, every tick (src/session.ts)
input = read(sticks, buttons)                  // camera included 10 times a second
send(input for tick t, plus the last few again)
advance(predicted, [mine, guess(partner)])     // shown at once
draw(predicted)

on(decided ticks from the server) {            // may arrive late, twice or out of order
  for (tick of decided, in order, each once) advance(verified, tick.inputs)
  if (a guess was wrong) { predicted.copy(verified); replay my newer inputs }
}

// Server, every tick, for every room that has someone connected (Rust)
for (seat of [0, 1])
  counted[seat] = arrivedInTime(seat, t) ?? fillIn(seat)      // section 5
remember(counted) until both browsers have confirmed it
send(each browser, the newest decided ticks)
t += 1
```

`verified` is the game as the server's decisions say it is. `predicted` is `verified` plus the player's own inputs that haven't been decided yet. Only `predicted` is drawn. Kill counts, wave changes and saves come from `verified`, so they never have to be taken back.

## 5. Deciding which input counts

Every input is labelled with the tick it is meant for. Each browser runs a few ticks ahead of the server so that its inputs arrive just in time. The server tells it how early or late its last input was, and the browser speeds up or slows down slightly to stay about two ticks early.

| Situation at tick `t` | What counts | Who is told what |
| --- | --- | --- |
| The input for `t` has arrived | That input | The sender: "as you sent". The partner: the input itself. |
| It hasn't, and the player was heard from within half a second | Their last movement again, with no one-off actions | Both: "last movement again" |
| Nothing for half a second (30 ticks) | Standing still | Both: "stopped" |
| Nothing for three seconds (180 ticks) | The fighter is marked away: translucent and safe | An `away` action in the input stream |
| A swing, leap or other one-off action arrives late | It counts on the next tick, if it is under a quarter of a second late (15 ticks) | Part of that tick's input |
| A gift pick arrives late | It always counts | Part of that tick's input |

Decisions are final. The player on the slow connection pays for it: their browser guesses further ahead and corrects more. The other player never waits.

"Stopped" and "away after three seconds" are new. Today a silent fighter keeps repeating their last movement for up to 15 seconds.

Nothing needs merging. An input says "on tick `t` I held the stick this way and pressed this", which is always valid to apply. When both players act on the same thing in the same tick, the rules decide, the same way on both machines.

## 6. The connection

One connection per player, from browser to server. There are two transports, and each server speaks one of them:

| | `webtransport` | `websocket` |
| --- | --- | --- |
| Runs over | QUIC, on UDP | TCP |
| Meant for | The best play on poor networks | Cheap hosts, few of which pass UDP |
| After a lost packet | Later ones still arrive | Later ones wait for it |
| Set on the server | `TRANSPORT` at start-up | The same |
| Set in the page | `VITE_ROOMS_TRANSPORT` when it is built, or `&transport=` in a link | The same |

Everything above the connection is the same for both (`src/roomTransport.ts`). Two kinds of traffic share it. Over WebTransport they are:

| | Used for | Behaviour |
| --- | --- | --- |
| Packets (QUIC datagrams) | Inputs up, decided ticks down, 60 times a second | Independent. A lost packet delays nothing else. |
| The reliable channel (one QUIC stream) | Joining, room news, game copies, hashes | Arrives complete and in order. |

A WebSocket has a single channel, so the first byte of each message says which of the two the rest is. Nothing gets lost on the way, but it can pile up. So a packet that couldn't leave at once is dropped by whoever sends it, on either side, and the next one makes up for it as if it had been lost.

### Packets, browser to server

```ts
{ confirmed: tick,            // "I have every decided tick below this"
  first: tick, inputs: Input[] }   // the newest input and the two before it
```

An input that carries a one-off action is repeated in every packet until the server has decided its tick, up to 12 inputs per packet **(detail)**. So a swing survives a burst of lost packets.

### Packets, server to browser

```ts
{ first: tick, ticks: Decided[],   // the newest decided tick and the one before it
  early: ticks }                    // how early this browser's last input was

Decided = [forSeat0, forSeat1]     // each: "as you sent" | "again" | "stopped" | an Input
```

The server also resends any tick a browser hasn't confirmed once it is older than that browser's measured round trip plus two ticks, oldest first, up to 12 ticks per packet **(detail)**. Without losses, a packet holds two ticks.

The server keeps decided ticks only until both connected browsers have confirmed them. That is normally a handful. If a browser falls more than 64 ticks behind, it is treated as having lost the game and takes a copy (section 8).

### An input

```ts
Input = { x, z, jump, sight?,      // stick, leap, pistol bearing
          view?: View,             // camera, 10 times a second (section 9)
          acts: Act[] }            // swing, leap, gift pick, ...
```

About 10 bytes without the camera and 46 with it, against 51 for every input before.

## 7. The server

Written in Rust, in a private repository of its own.

```ts
// One record per room, in one array. No objects are created per tick.
Room = {
  code,                        // five letters
  seed,                        // which run this is
  tick, progress,              // where the game is, and how much has been played
  seats: [Seat, Seat],
  decided: bytes,              // ticks not yet confirmed by both browsers
}
Seat = {
  presence: open | here | away | gone,
  browser,                     // the number of the browser that has this place
  connection,
  early: bytes,                // inputs that arrived ahead of their tick
  late: Act[], word: Act[],    // late actions, and the room's own (away, back, join)
  newest, confirmed, heardAt,  // ticks
  roundTrip,
}
```

What it does:

- **Lobby.** Invite codes, "Find a partner", seats, rooms whose run hasn't begun, who is connected.
- **Ordering.** Section 5, on one 60 Hz clock for all rooms. A room with nobody connected doesn't tick.
- **Passing a copy along.** On a rejoin it asks one browser for its game and streams it to the other. It never reads or keeps it.
- **Comparing hashes.** Each browser reports a hash of its verified game every 60 ticks.
- **Local play.** It serves the built site over HTTP and its certificate's fingerprint at `/rooms.json`, so one address is all there is to open.
- **Links to it.** Told its `PUBLIC_ADDRESS`, it prints a link to the published QA page that holds its address and that fingerprint. Only a QA page takes a server from a link, and it says which one. Each server knows a browser by another number, so none can go to another in its name.

It has no disk. Nothing is lost when it restarts except the rooms' tick counters, which the browsers bring back (section 8).

### Whose seat it is **(detail)**

A browser draws a random number of 16 bytes for each server, once, and says it in every hello. The server keeps it beside the seat, and never tells the partner.

```ts
on(hello) {
  room = rooms[hello.code]
  if (room has a seat of hello.browser)  give that one, whatever they ask for
  else if (they are looking for a partner)  give a seat beside whoever else is looking, or in a new room
  else if (room has a free seat and no run)  give that one
  else if (room)                         "taken"
  else if (they typed the code)          "unknown"
  else                                   open the room again under this code
}
```

Whoever comes back to a forgotten room brings their copy of the run along (section 8). So the server needs no secret of its own, and a restart costs nobody their seat.

The server's settings are listed in its own repository.

## 8. Joining, rejoining and restarts

A browser that needs the game takes the most current copy that exists.

| Where a copy can be | How current |
| --- | --- |
| A connected partner's browser | Fully current |
| This browser's memory (the page never reloaded) | Current up to the drop |
| This browser's storage | A few seconds old |
| The checkpoint in this browser's storage | The start of the wave |

The browser tells the server what it holds when it says hello: which run, and how far along.

```ts
// Server
on(hello from a player who joins or returns) {
  if (nobody else is connected) {
    start(them, "yours")                   // the game is wherever their copy is
    room.tick = theirs.tick; room.progress = theirs.progress
  } else if (same run && theirs.progress > room.progress) {
    start(them, "yours")                   // they are further along, or the only one who still has it
    copy = ask(them); start(the other, copy)
    // both are the fighters that they were in that run
  } else {
    copy = ask(the connected player); start(them, copy)
  }
}

// Browser, when told "yours"
game = memory ?? storedCopyIfNewerThanCheckpoint ?? build(checkpoint) ?? build(seed)
```

"Progress" is the number of ticks the run has been played. It is kept in the game state and in the checkpoint, so it survives both **(detail)**.

| Case | What happens |
| --- | --- |
| You reload while your partner fights on | You take their copy. |
| Your connection drops for a moment | The same. Your fighter is safe in between. |
| You're alone and reload | You continue from your stored copy and lose the few seconds since it was written. |
| Both of you drop, then one returns | The first back continues from their own copy. The second takes the first one's. |
| You left at wave 3, your partner played on to wave 8 and left, you return first | You resume wave 3. When your partner returns their save is further along, so the room switches to theirs. |
| You have lost your copy, and your partner is away | You wait in the clearing. When your partner returns with the run, you are both back in it. |
| The same, but both of you had fallen in that run | It's over. Whoever returns joins the other in the clearing. |
| The server restarts mid-fight | Both browsers still have the game in memory. The first to reconnect sets the room's tick, and the other takes its copy if it is behind. |
| A new device, or storage was cleared, and nobody else is connected | You have nothing to continue from. The run is gone unless your partner still has it. |
| A friend joins before the run has begun | They take the host's copy. The server adds a `join` action to the input stream. |
| Both say that they are ready | `ready` is a player's input like any other, and the rules begin the run once both are in their places. The server lets through only the actions it knows, so `ready` travels as a `take` of a gift that doesn't exist. The server learns from the next report that something has been played, and lets nobody else in. |
| You leave a run while your partner fights on | Your browser hangs up, and the server keeps your seat. To your partner it looks like a dropped connection. |
| You leave before the run has begun, or after you both fell | You give up the seat. Before a run, whoever stays keeps the code and waits in a new game. |
| Your connection drops before the run has begun | The server keeps your seat for a minute. After that the invite still works: it opens the room again. |
| You follow a link to a room where you have a seat | You get your own seat, whatever you asked for. |
| Both fall | Fourteen seconds later the rules themselves lay a new clearing, on new ground, with both players in it. Both browsers work it out alike, so the server isn't asked. A player whose line has dropped has a place there too. |

The server can't see the game. With every hash, a browser also reports which run it is in and how far along, which is how the server keeps `seed` and `progress` current **(detail)**. The server's tick is only a count of its decisions. The game's own clock restarts with a new run or a resumed checkpoint, and each browser remembers the difference.

Asking for a copy: the browser replies on the reliable channel with its verified game and that game's tick, compressed, about 10 kB. The receiver loads it and then asks for decided ticks from there by confirming up to that tick. The server holds on to decided ticks from the moment it asks until the receiver has caught up.

## 9. Camera data

The rules look at each player's camera in nine places, for example to bring enemies and bosses in from outside every player's view, to keep a lift in view, and to steer archers toward the clear side of the screen. So the camera is part of the input, and both browsers must feed the rules the same camera.

| Use | What the camera decides | Where |
| --- | --- | --- |
| Enemies arriving | They appear outside every player's view. | `rules/enemies.ts`, spawn |
| Bosses arriving | They walk in from just outside every view, down a visible lane. | `rules/entrance.ts` |
| Ranged enemies | They come onto the screen before they throw or shoot. | `rules/enemies.ts`, `inView` |
| Every other enemy | It begins an attack only inside the picture, and comes closer until it is. | `rules/hunting.ts`, `inPicture` |
| Jackal archers | They work around toward the clearer side of the screen. | `rules/enemies.ts`, `archerLane` |
| The gift lift | It rises in view and faces the camera. | `rules/gifts.ts` |
| A partner walking in | They enter from just out of sight. | `rules/presence.ts`, `walkIn` |
| The AI companion | It waits beside the player as seen on screen. | `rules/companion.ts`, `rules/companionGifts.ts` |
| Wheellock practice | Targets line up ahead of the camera. | `rules/enemies.ts`, `spawnPistolRanks` |

None of these touch sword contact, movement or damage.

Today the full camera rides in every input: 36 of its 51 bytes. Repeating inputs in packets would multiply that. The change:

- **Sent 10 times a second.** The last camera a player sent is kept in the game state, one row per fighter, and the rules read it from there.
- **Sent relative to the fighter (detail).** The rules rebuild the camera from the fighter's current position plus the stored offset. A running fighter carries their camera along, so what the rules see is at most a sixth of a second of camera *drift* out of date, not a sixth of a second of running.

Single player sends the camera every tick, through the same code.

Until a browser's first camera arrives, the rules assume a view as wide as any screen. An enemy could in principle still be placed a little inside a view that has just widened, so the scripted fights compare every arrival against the real camera of both players.

## 10. Backup copies and saved runs in the browser

```ts
// Every 5 seconds of confirmed play, and when the page is hidden
storage["montante-room-copy"] = { room, seat, run, progress, tick, bytes }   // about 105 kB as text

// When the verified game ends a wave
storage["montante-room-run"] = { room, seat, checkpoint }                    // a few hundred bytes
```

The copy is this version's exact bytes. A copy from an older version of the game is ignored and the checkpoint is used, as single player does today.

## 11. When the browsers disagree

Both browsers send a hash of their verified game every 60 ticks. The server compares hashes for the same tick. If they differ, player two takes player one's copy.

There is no referee: the server can't tell which copy was right. In every test so far the two JavaScript engines we have run (Chrome's, and the one Safari uses, by way of Bun) agreed on every check. Firefox is untested.

## 12. Changes in the browser

| File | Change |
| --- | --- |
| `src/wire.ts` | The new messages and packets. |
| `src/roomLink.ts`, `src/roomTransport.ts` | The connection. Reconnects by itself. |
| `src/session.ts` | Takes decided ticks late, twice or out of order. Repeats inputs. Starts from a seed, a checkpoint or a copy. Hands out its verified game on request. |
| `src/party.ts` | Says what it holds when joining. Stores backup copies and checkpoints. Hides online play when the browser doesn't speak the transport. |
| `src/rules/input.ts`, `schema.ts` | The camera becomes optional in an input and is kept in the game state. A `join` action. A count of ticks played. |
| `src/checkpoint.ts` | Carries the count of ticks played. |

The rules for fighting, enemies, bosses, gifts and sword contact are not touched.

## 13. What goes

- `server/*.ts`, the server build and its Bun dependency.
- The server's copy of every game, its skeleton warm-up and the 20-room limit.
- Checkpoint files on the server.
- The old WebSocket connection and its messages.

## 14. Accepted limits and risks

| | |
| --- | --- |
| Who can't play over WebTransport | iPhones on Safari older than 26.4, and the roughly 3–5% of networks that block QUIC. They see a message saying so. |
| Cheating | A modified browser can cheat in its own game, including against a stranger from "Find a partner". |
| Lost runs | If both players lose their browser storage, the run is gone. The server has no copy. |
| Young libraries | The Rust layer that browsers connect through is new. I'll confirm Chrome can connect before building the rest. |
| Hosting | For WebTransport, the host must pass UDP to the server and allow a real certificate. Any host that takes WebSockets will do for the other. |
| Memory per connection | Over WebTransport, QUIC keeps its state inside the server process, about 14 kB per player. That is nearly all of a game's memory. |
| What I can't test here | Safari, and real mobile networks. |

## 15. How it will be checked

| Check | How |
| --- | --- |
| The two message implementations agree | One file of example messages, read by both the TypeScript and the Rust tests. |
| Ordering, late and silent inputs, resending, seats, lobby | Rust unit tests with a clock the test controls. |
| Rollback and rejoining in the browser | The existing session tests, against a small stand-in for the room. |
| The whole thing | Two Chrome windows and the real server: lobby, a run through both bosses, falling, reloading, dropping, both leaving, a server restart. |
| Poor networks | The same runs with the server dropping and delaying a share of packets. |
| Enemies never appear on screen | Every spawn in the scripted fights compared against the real camera. |
| **Memory per game** | A load generator in Rust fills rooms with pretend players. Results in section 18. |
| CPU and traffic per game | The same run. |

Nothing goes to `main` until all of this passes. Work is saved to the branch `claude/nice-faraday-vpiofk` until then.

Order of work, data first:

1. Messages, packets, the room record and the additions to the game state.
2. Rules: camera in the state, `join`, ticks played.
3. Session, connection, storage and the waiting room in the browser.
4. The Rust server and the load generator.
5. Remove the old server.
6. Tests, measurements, README.

## 16. Details we haven't discussed

1. **Browsers that the server knows again** by a number of their own (section 7).
2. **"Further along wins"** when a returning player's save is ahead of the live game, and the tick count that makes that comparison possible (section 8).
3. **How packets repeat and resend**: two earlier inputs, actions until decided, resend after a round trip plus two ticks, give up at 64 ticks behind (section 6).
4. **The camera sent relative to the fighter** (section 9).
5. **Backup copy every 5 seconds** in `localStorage`, about 105 kB (section 10).
6. **A self-signed certificate for local play**, with its fingerprint served to the page (section 7).
7. **Player two takes player one's copy** on a mismatch, with no attempt to find out who was right (section 11).
8. **The clearing after a fall together**, laid by the rules, and the server's tick as a plain count of decisions (section 8).
9. **"Stopped"** means no movement, no leap and no one-off actions (section 5).

## 17. Where the ideas come from

| Piece | Source |
| --- | --- |
| Only inputs travel, each machine runs the game with prediction and rollback | [GGPO](https://github.com/pond3r/ggpo), [Photon Quantum](https://doc.photonengine.com/quantum/v3/quantum-intro) |
| A server that orders inputs and fills in late ones without running the game | Quantum's default, [Croquet's relay](https://croquet.io/croquet/croquet/tutorial-2_1_model_view_reflector.html) |
| The server compares hashes | [Quantum](https://doc.photonengine.com/quantum/current/getting-started/faq) |
| A rejoining player takes the game from a partner, or reuses their own | [Quantum's buddy and local snapshots](https://doc.photonengine.com/quantum/current/manual/game-session/reconnecting) |
| Load a copy, then replay what came after | [Croquet's snapshots](https://docs.multisynq.io/tutorials/snapshots) |

Mine, without a reference: the copy kept in browser storage across a reload, "further along wins", stopping a silent fighter, and the camera sent as an offset.

## 18. Numbers

Measured here, with 480 games of pretend players who walk, strike and look around without a pause:

| | Before | Now |
| --- | --- | --- |
| Memory per game | About 4 MB | 30 kB |
| Memory for the server itself | About 150 MB | 4.4 MB |
| Processor per game | 4% of a core | 0.1% of a core |
| Games that one core carries | About 20 | About 1,000 |
| Data down to each player, before QUIC adds its own | 3.3 kB/s | 1.6 kB/s |
| Data up from each player, before QUIC adds its own | About 3 kB/s | 3.7 kB/s |

So a full core's worth of games takes about 30 MB. The processor is the limit now, and not memory.

What a settled connection holds, 13.3 kB in all:

| | Bytes |
| --- | --- |
| The QUIC library's record of the connection | 6,200 |
| Packets that wait for an acknowledgement | 1,200 |
| Streams, their buffers and their limits | 2,700 |
| Connection numbers, so that a phone can change networks | 1,300 |
| Other queues in the library | 1,400 |
| Keys and secrets | 500 |

A room's own record, with its queues, is about 1 kB. Two bare library records already exceed the target of 10 kB per game, so reaching it would take another QUIC library or our own version of this one.

Over WebSockets the server encrypts nothing itself. With 50 games, it took 5.2% of a core against 7.7% for QUIC, and 40 kB for each game against 36 kB. (Fewer games share the fixed costs here than above.)

One game's data is 80,832 bytes, or 7–10 kB compressed. It crosses the server when somebody joins or returns, and is never kept there.

## 19. Where the build differs from the plan

None of these change what players see or who holds what.

| Plan | Build | Why |
| --- | --- | --- |
| A signed token for every seat | The browser's own number | One rule covers new players, reloads and returns. With tokens, a player whose browser had lost one met their own seat as "taken". |
| The server keeps each player's last input | It only says "again" | Both browsers know the last one. |
| Nothing about two versions of the page | Each browser says which edition of the rules it has, and two different ones can't share a room | They would work out different games. |
| Inputs are tied to a tick | Also to a count of how often that browser was told to start | Packets from before a fresh start can still arrive. |
| Round trips measured by QUIC | By the ticks a browser says it has heard | It includes the browser's own delay. |
| More than 64 ticks behind means lost | Counted from when the browser began to play, and only while it answers | A copy takes a while to arrive on a slow line. |
| Undecided ticks are said again once they are older than a round trip | The same, once per round trip each. What a browser missed before it began is said at once. | Otherwise every packet repeats the same few, and a slow line never catches up. |
| The TLS library's own session and keys | The handshake is dropped once it is done, and each key is kept as its 32 bytes | Together with handing freed memory back to the system, it saves about 7 kB per player. |

The code map, and what is still open, are in [online-build-notes.md](online-build-notes.md).
