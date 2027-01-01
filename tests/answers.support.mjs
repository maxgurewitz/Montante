// Plays strikes at foes who are held where we put them, and watches the sword.
import { Vector3 } from "three";

const up = new Vector3(0, .08, 0);
const forward = yaw => [-Math.sin(yaw), -Math.cos(yaw)];

// How near the steel comes to a stretch of the body.
function gap(a, b, c, d) {
  let least = Infinity;
  const p = new Vector3(), q = new Vector3();
  for (let i = 0; i <= 24; i++) {
    p.lerpVectors(a, b, i / 24);
    for (let j = 0; j <= 8; j++) least = Math.min(least, p.distanceTo(q.lerpVectors(c, d, j / 8)));
  }
  return least;
}

// Each strike is aimed at a heading and finds a foe at a distance there, or
// nobody. The fighter may walk along his aim, or back away from it.
export async function answerPlayer(r) {
  const { humanFit: { ankleY } } = await r.load("/src/humanFit.ts");
  const { palmAt } = await r.load("/src/swordsmanPose.ts"), { greatsword } = await r.load("/src/greatsword.ts");
  const { Position, Wheeling, Swinging } = r;
  return function play({ fixture = "answers", answers, straight, crowd = [], strikes = 6, press = () => .5, heading = () => 0, distance = () => 2.2, walk = () => 0, lead = 0, hold = true, still = false, form = 0, gifts } = {}) {
    const game = new r.Game().enter();
    r.setInputs([r.idle()]);
    r.layRun({ seed: 7, players: 1, fixture, ...gifts && { gifts }, study: { alone: true, ...answers !== undefined && { answers }, ...straight !== undefined && { straight } } });
    const f = r.fighterAt(0), passes = [], ticks = [];
    let foe, others = [], aim = 0, n = 0, stand;
    const place = () => {
      const d = distance(n), [x, z] = forward(aim);
      Position.x[foe] = Position.x[f] + x * (d || 40);
      Position.z[foe] = Position.z[f] + z * (d || 40);
      others.forEach((e, i) => { Position.x[e] = Position.x[foe] + crowd[i][0]; Position.z[e] = Position.z[foe] + crowd[i][1]; r.Health.left[e] = 900; });
    };
    const step = (acts = [], going = 0) => {
      if (foe !== undefined) { if (stand) { Position.x[foe] = stand.x; Position.z[foe] = stand.z; } else if (hold) place(); r.Health.left[foe] = 900; }
      const [x, z] = forward(aim);
      game.enter();
      r.advance([{ ...r.idle(), x: x * going, z: z * going, acts }]);
      game.enter();
    };
    step([{ k: "begin" }]);
    for (let i = 0; i < 40; i++) step();
    r.setYaw(f, 0);
    for (const e of r.living.enemies.list()) r.destroy(e);
    for (let i = 0; i < 30; i++) step([], walk(0));
    // Cuts thrown first, to begin from the other guard.
    for (let k = 0; k < lead; k++) { step([{ k: "strike", heading: 0 }]); while (Swinging.has(f)) step(); }
    aim = heading(0);
    foe = r.addEnemy(form, Position.x[f], Position.z[f] - 40);
    place();
    // More of them, held at a place beside him.
    others = crowd.map(() => r.addEnemy(form, Position.x[f], Position.z[f] - 40));
    place();
    // A foe who stands still stays there while the fighter comes to him.
    // It is only the strike that counts, so it keeps its temper to itself.
    if (still) { stand = { x: Position.x[foe], z: Position.z[foe] }; r.Wave.ranksHoldUntil[r.arena] = Infinity; for (const e of [foe, ...others]) { r.setYaw(e, aim + Math.PI); r.Velocity.at(e).set(0, 0, 0); r.Enemy.pursuit[e] = 0; } }
    step([{ k: "strike", heading: aim }], walk(0));
    let pass = -1, resting = 0;
    for (let t = 0; t < 1500 && resting < 30; t++) {
      const swinging = Swinging.has(f);
      if (swinging && Wheeling.pass[f] !== pass) {
        pass = Wheeling.pass[f];
        passes.push({ attack: Wheeling.attack.of(f), side: r.Sword.side[f], x: Position.x[f], z: Position.z[f] });
      }
      if (!swinging) resting++;
      r.recallStance(f);
      const hero = r.rigOf(f), at = Position.at(f);
      hero.root.updateMatrixWorld(true);
      const point = (node, py = 0, pz = 0) => node.localToWorld(new Vector3(0, py, pz));
      const guard = point(hero.weapon, .265), tip = point(hero.bladeTip), pommel = point(hero.weapon, greatsword.pommel), neck = point(hero.arms[0]).lerp(point(hero.arms[1]), .5);
      const hips = point(hero.thighs[0]).lerp(point(hero.thighs[1]), .5), head = point(hero.head, .13), axis = tip.clone().sub(pommel).normalize();
      ticks.push({ pass, swinging, phase: r.swingOf(f), aim, yaw: r.Facing.yaw[f], low: Math.min(tip.y, guard.y), axis, tip: tip.clone().sub(at), at: at.clone(), struck: r.Sword.struck.has(f, foe),
        trunk: gap(guard, tip, hips, neck), head: gap(guard, tip, head, head.clone().add(up)),
        arms: [0, 1].map(i => gap(guard, tip, point(hero.arms[i]), point(hero.forearms[i]))),
        off: [0, 1].map(i => palmAt(hero, i, new Vector3()).sub(pommel).cross(axis).length()),
        feet: hero.feet.map(foot => point(foot, -.045, -.06)),
        // The part that a boot turns and pushes off on.
        balls: hero.feet.map(foot => point(foot, -ankleY, -.13)) });
      if (swinging && Swinging.phase[f] >= press(passes.length) && Wheeling.queued.of(f) === undefined && passes.length < strikes) {
        n = passes.length;
        aim = heading(n);
        if (!hold) place();
        step([{ k: "strike", heading: aim }], walk(n));
      } else step([], walk(n));
    }
    return { passes, ticks };
  };
}
