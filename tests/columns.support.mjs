// The rules keep a stroke, a step or a fall as one row of a table, and work on
// it with functions that take the columns and the row. A test that follows a
// single one of them reads better when it can hold that one, so this makes a
// table with one row and names its cells and functions like those of an object.
//
//   const wheel = new WheelingStroke(facing, heading, 1);   beginWheel(columns, 0, facing, heading, 1)
//   wheel.advance(1/60, 0, 0);                              advanceWheel(columns, 0, 1/60, 0, 0)
//   wheel.phase                                             columns.phase[0]
//
// Nothing is worked out here. Every number comes from the functions under test.
const tables = new WeakMap();
// The columns behind one of these, or whatever it is when it isn't one.
export const columnsOf = value => tables.get(value) ?? value;

export async function openColumns(load) {
  const { group, table } = await load("/src/rules/columns.ts");
  // The schema of a row, what can be done to it, what is worked out from it,
  // and the groups inside it that have functions of their own.
  function view(schema, { methods = {}, getters = {}, parts = {} } = {}) {
    return columns => {
      const row = new Proxy({}, {
        get(_, key) {
          if (key in methods) return (...args) => methods[key](columns, 0, ...args.map(columnsOf));
          if (key in getters) return getters[key](columns, 0);
          if (key in parts) return parts[key](columns[key]);
          return key in schema ? schema[key].get(columns[key], 0) : undefined;
        },
        set(_, key, value) {
          if (!(key in schema)) throw new Error(`There is no column called ${String(key)}`);
          schema[key].put(columns[key], 0, value);
          return true;
        },
      });
      tables.set(row, columns);
      return row;
    };
  }
  const oneRow = (schema, begin, options) => {
    const show = view(schema, options);
    return function (...args) {
      const columns = table(group(schema), 1);
      begin?.(columns, 0, ...args.map(columnsOf));
      return show(columns);
    };
  };

  const [motion, swing, slash, wheel, pivot, whirl, arc, fall, entry] = await Promise.all(["motion", "swingRedirect", "slashSteps",
    "wheelingStroke", "pivotSteps", "whirlwind", "leapArc", "playerKnockdown", "whirlwindEntry"].map(name => load(`/src/${name}.ts`)));
  const feet = view(pivot.pivotSteps, {
    methods: { start: pivot.startFeet, startFromContacts: pivot.startFeetFromContacts, update: pivot.updateFeet },
    getters: { supportLoad: pivot.supportLoad, travelling: pivot.feetTravelling },
  });
  const BladeTurn = oneRow(motion.bladeTurn, undefined, { methods: { begin: motion.beginBladeTurn, apply: motion.applyBladeTurn } });
  const StrokeAim = oneRow(swing.strokeAim, undefined, {
    methods: { begin: swing.beginAim, steer: swing.steerAim, takeTurn: swing.takeAimTurn },
    getters: { turning: swing.aimTurning, sweepDirection: swing.aimSweepDirection, bodyHeading: swing.aimBodyHeading },
  });
  const SwingRedirect = oneRow(swing.swingRedirect, swing.beginRedirect, {
    methods: { turnWithBody: swing.turnRedirect, guideTurn: swing.guideRedirect, aim: swing.aimRedirect, steer: swing.steerRedirect,
      canReturn: swing.redirectCanReturn, advance: swing.advanceRedirect, guardAt: swing.redirectGuardAt, pose: swing.poseRedirect },
    getters: { bodyTurn: swing.redirectTurnsBody, awaitingCatch: swing.redirectAwaitsCatch },
  });
  const SlashSteps = oneRow(slash.slashSteps, undefined, {
    methods: { begin: slash.beginSteps, beginPivot: slash.beginPivot, updatePivot: slash.updatePivot, releaseContacts: slash.releaseContacts,
      passDistance: slash.passDistance, timeFootfall: slash.timeFootfall, beatCorrection: slash.beatCorrection },
    parts: { pivotFeet: feet },
  });
  const WheelingStroke = oneRow(wheel.wheelingStroke, wheel.beginWheel, {
    methods: { link: wheel.linkWheel, steer: wheel.steerWheel, advance: wheel.advanceWheel, blade: wheel.wheelBlade, aimHeight: wheel.aimWheelHeight },
    getters: { aimHeading: wheel.wheelAimHeading, preparingCut: wheel.wheelPreparingCut, lowCut: wheel.wheelLowCut, spinning: wheel.wheelSpinning,
      passing: wheel.wheelPassing, rising: wheel.wheelRising, turnArc: wheel.wheelTurnArc, stepHeading: wheel.wheelStepHeading,
      adjustmentArc: wheel.wheelAdjustmentArc, impactPulse: wheel.wheelImpactPulse, handWeight: wheel.wheelHandWeight,
      strokeWeight: wheel.wheelStrokeWeight, turnSettled: wheel.wheelTurnSettled },
  });
  const GaleGloves = oneRow(whirl.galeGloves, undefined, { methods: { remaining: whirl.glovesRemaining }, parts: { entry: view(entry.whirlwindEntry) } });
  const Whirlwind = oneRow(whirl.whirlwind, whirl.beginWhirl, {
    methods: { sustain: whirl.sustainWhirl, release: whirl.releaseWhirl, advance: whirl.advanceWhirl },
    getters: { entryAge: whirl.whirlEntryAge, finished: whirl.whirlFinished, weight: whirl.whirlWeight, stance: whirl.whirlStance, pass: whirl.whirlPass },
    parts: { feet },
  });
  const LeapArc = oneRow(arc.leapArc, arc.beginArc, {
    methods: { boost: arc.boostArc, remaining: arc.arcRemaining, heightAfter: arc.arcHeightAfter, advance: arc.advanceArc, steerGlide: arc.steerGlide },
    getters: { slamDamage: arc.slamDamage, phase: arc.arcPhase, landingReach: arc.arcLandingReach },
  });

  // The rules fell a skeleton. A figure wears one, and is where the test puts
  // it, so its place is handed over before every step and taken back after.
  const PlayerKnockdown = oneRow(fall.playerKnockdown, undefined, {
    getters: { gettingUp: fall.fallGettingUp, rolling: fall.fallRolling, rollProgress: fall.fallRollProgress, timeSinceContact: fall.fallTimeSinceContact,
      jumpOffset: fall.fallJumpOffset, kneeling: fall.fallKneeling, torsoAtRest: fall.torsoAtRest },
  });
  class Fall {
    constructor(figure, ...args) {
      this.figure = figure;
      this.columns = columnsOf(this.row = new PlayerKnockdown());
      this.with(hero => fall.beginFall(this.columns, 0, hero, ...args));
      return new Proxy(this, { get: (own, key) => key in own ? own[key] : own.row[key] });
    }
    with(act) {
      const { root, hero } = this.figure;
      hero.root.position.copy(root.position);
      hero.root.rotation.copy(root.rotation);
      const result = act(hero);
      root.position.copy(hero.root.position);
      root.rotation.set(hero.root.rotation.x, hero.root.rotation.y, hero.root.rotation.z);
      this.figure.wear();
      root.updateMatrixWorld(true);
      return result;
    }
    update(dt, time) { return this.with(hero => fall.updateFall(this.columns, 0, hero, dt, time)); }
    requestRoll(time) { return this.with(hero => fall.requestRoll(this.columns, 0, hero, time)); }
    pelvisVelocity() { return fall.pelvisVelocity(this.columns, 0); }
  }
  return { oneRow, BladeTurn, StrokeAim, SwingRedirect, SlashSteps, WheelingStroke, GaleGloves, Whirlwind, LeapArc, PlayerKnockdown: Fall };
}

// What a figure is told when it moves: the columns instead of the rows above.
export const moving = gait => ({ e: 0, ...Object.fromEntries(Object.entries(gait).map(([key, value]) => [key, columnsOf(value)])) });

// Parts of a figure, by the names that its skeleton gives them.
export const bonesOf = (figure, ...names) => figure.bones.filter(({ node }) => names.includes(node.name));
export const boneOf = (figure, name) => {
  const [bone] = bonesOf(figure, name);
  if (!bone) throw new Error(`There is no bone called ${name}`);
  return bone;
};
// A mesh as a blade sees it: where its skin lies, and the matrix that puts it there.
export const surfaceOf = (skinOf, mesh) => {
  mesh.updateWorldMatrix(true, false);
  return { skin: skinOf(mesh.geometry), matrixWorld: mesh.matrixWorld };
};
