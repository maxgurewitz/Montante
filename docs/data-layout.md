# How the rules hold and change a game

The rules are data-oriented. A game is columns of numbers, and a tick is a list
of functions that go down those columns. Nothing in a component has behaviour.

## Three kinds of data

| Kind | Where it is | Saved and sent? | Examples |
| --- | --- | --- | --- |
| State | Component columns, in one live block of memory | Yes | `Health.left[e]`, `Runner.stride[f]`, `Mind.timer[chimera]` |
| Worked out each tick | Scratch tables | No | joints, blade sweeps, hits |
| Never changes | Flat arrays, one copy | No | species, skeleton shapes, skin points |

If a rule has to remember something from one tick to the next, it needs a
column. A scratch table is filled and read within one tick.

## Columns

```ts
Health.left[e] -= damage            // a number
Runner.brushing[f] = 1              // yes is 1, no is 0
Mind.state[c] === MindState.stalk   // one of a few names, by number
Wave.hurryAt[arena] = NaN           // a measurement that may be missing
Position.x[e] += Velocity.x[e] * dt // vectors are side by side: x x x y y y z z z
Position.at(e).distanceTo(there)    // the same cells, seen as a three.js vector
Legs.planted.at(c * 4 + leg)        // four of them for each entity
drop(Bows.kills, f, 0)              // a list has a count, and room for a few
```

- `X.has(e)` says whether an entity has a component. What an entity is doing is
  which components it has: a jackal that draws its bow has `Bow`, and one that
  was thrown back has `Reeling`.
- Read a column only for an entity that has the component.
- Anything that belongs to a part of a component is passed as its columns and
  its row: `advanceArc(Leaping.arc, f, dt, hold)`.
- `Selection.list()` gives entities in the order of their numbers, and stays as
  it is while some of them come and go.

## A game is one block of memory

All columns lie in one live block. `Game` is a copy of that block. Entering a
game copies it in. Rolling back, saving and sending all copy the same bytes, so
nothing has to list what a game consists of.

## A tick

```ts
function play(dt) {
  runFighters()                             // input → feet, sword, pose
  stepAcid(); stepShots(); stepBombs(); …   // things in the air → Hits
  chooseTargets(); grantAttackSlots()       // decide
  steer(); advanceAttacks(); slideBack()    // act
  move()                                    // Velocity → Position
  poseEnemies(); placeJoints()              // → Joints
  sweepBlades(); reachWithAttacks()         // Joints → Hits
  applyHits()                               // Hits → Health, Reeling, Knocked
  bury()
}
```

A system that finds a contact writes a row of `Hits`. Only `applyHits` hurts
anybody, so the order in which contacts are found can't change who was where.

At most two enemies may attack the same fighter at a time. `grantAttackSlots`
is the one place that decides it.

## Skeletons

A `Skeleton` is fixed: the joints of one kind of creature, parents first, with
the skin of each. A creature in a game owns a run of rows in the `Joints` table.

```ts
world[row] = world[row of parent] * local[row]
```

Posing writes `local`. `placeJoints` fills in `world` in one pass. Contact reads
it, and the screen copies `local` onto its dressed models. The rules have no
models of their own.

## Contact

Contact is between the swept blade and the skin itself. For each joint in
reach, the blade is brought into the space of the joint once. Then the points
of its skin are read in order, straight from a flat array that never changes.
