# How the rules hold and change a game

The rules are data-oriented. A game is columns of numbers, and a tick is a list
of systems: functions that go down some columns and write others. Nothing in a
component has behaviour.

## Three kinds of data

| Kind | Where it is | Saved and sent? | Examples |
| --- | --- | --- | --- |
| State | Component columns, in one live block (`src/rules/schema.ts`) | Yes | `Health.left[e]`, `Runner.stride[f]`, `Mind.timer[chimera]` |
| Worked out each tick | Tables of its own | No | `Joints`, `Stepping`, `Hunt`, `Hits` |
| Never changes | Flat arrays, one copy | No | species, `Skeleton`, `Skin` |

If a rule has to remember something from one tick to the next, it needs a
column in a component. Any other table is filled and read within one tick.

## Columns

```ts
Health.left[e] -= damage             // a number
Runner.brushing[f] = 1               // yes is 1, no is 0
Lunging.kind.of(e) === "lash"        // one of a few names, kept as a number
Reeling.interruptedSpit[e] = NaN     // a measurement that may be missing
Position.x[e] += Velocity.x[e] * dt  // a vector is three columns
Position.at(e).distanceTo(there)     // the same cells, seen as a three.js vector
Legs.planted.at(chimera * 4 + leg)   // four of them for each entity
push(DrawnBlood.kills, f, { at: now }) // a list has a count, and room for a few
putRow(Gait.plant, f, { foot, load }); readRow(Gait.plant, f)
```

- `X.has(e)` says whether an entity has a component. Read a column only for an
  entity that has it.
- What an entity is doing is which components it has. A jackal that draws its
  bow has `Attacking` and `Bow`. One that was thrown back has `Reeling`.
- `new Selection(Enemy, Health, without(Attacking, Reeling))` asks for everybody
  who fits. The answer is in the order of their numbers, and stays as it is
  while some of them come and go.
- Anything that belongs to a part of a component is passed as its columns and
  its row: `advanceArc(Leaping.arc, f, dt, hold)`.
- `Position.at(e)` is a window, not a copy. `clone()` it to keep it. It throws if the column has no such row.

## A game is one block of memory

All columns lie in one live block. A `Game` is a copy of that block. Entering a
game copies it in. Rolling back, saving and sending all copy the same bytes, so
nothing has to list what a game consists of.

## A tick

`play` in `src/rules/advance.ts` is the whole order of the rules:

```ts
function play(dt) {
  clearHits()
  followInputs(); turnBack()                                              // Input → Runner, Shoved
  settleSwords(); tumble(); runFighters(); swingSwords()                  // Input → Position, Sword
  keepTogether(); observe(); poseFighters()                               // → Joints
  stepAcid(); stepShots(); stepCentipede(); stepChimera(); stepEnemies()  // move, pose → HeroHits
  sweepBlades(); finishCuts(); stepRounds(); stepBombs(); stepSlamWaves(); stepHounds() // → Hits, Shoves
  hurtFighters(); woundEnemies(); woundCentipede(); woundChimera()        // rows → Health, Reeling, …
  stepRefill(); stepRevival(); settleGifts(); advanceWave()               // what a fight leaves behind
}

function stepEnemies(dt) {
  chooseTargets(); sizeUp()      // who, with what, and is this the moment?
  grantAttackSlots()             // who may: at most two for each fighter
  steer(); advanceAttacks()      // → Velocity
  slideBack(); moveEnemies()     // Velocity → Position
  poseEnemies()                  // → Joints
  releaseAttacks()               // Joints → HeroHits, arrows, stones, acid
}
```

A system that finds a contact writes a row in `src/rules/hits.ts` and hurts
nobody. Once everyone has moved, the four systems that read those rows work out
what they did. So nobody is struck halfway through a tick, two that strike each
other in the same tick both land their blows, and it makes no difference who was
looked at first.

A deadly cut waits. `woundDeeply` keeps the deepest contact in `Wounded` while
the blade goes through, and `finishCuts` writes the row once it is out.

The bosses go through the same tick. The legs of the Chimera are rows of
`Legs`, its heads and the rings of the centipede are entities linked to their
body by `PartOf`, and their wounds come from the same table of hits.

## Skeletons

A `Skeleton` is fixed: the joints of one kind of creature, parents first, with
the skin that each wears. A creature in a game owns a run of rows in `Joints`.

```ts
world[row] = world[row of the parent] * local[row]
```

Posing writes the local part, through a `Joint`: the cells of one row under the
names that three.js uses. `placeJoints` then fills in the world part in one
pass. Contact reads it, and the screen copies the pose onto its own models
(`readPose`, `layPose`). The rules have no models.

Two things to know when you write a pose:

- The rows are shared. Every kind of enemy that stands in a slot uses the same
  run, and so does every game. Read nothing from them before you have posed.
- A joint remembers its angles, because one turn can be told in several ways. A
  pose that comes from a column has to `rotation.forget()` them first. To hand on
  a turn past 90°, copy the angles and not the quaternion.

An enemy that nobody can reach walks without a pose. Ask `isPosed(e)` first.

## Contact

Contact is between the swept blade and the skin itself. For each joint in reach,
the blade is brought into the space of that joint once. Then the points of its
skin are read in order, straight from a flat array that never changes
(`src/skin.ts`).
