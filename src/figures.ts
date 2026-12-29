import { killFlash, unaccented } from "./killFlash";
import { openedOrgan, OrganSpill } from "./organSpill";
import { CorpseDecay } from "./corpseDecay";
import type { ChimeraPart } from "./chimeraSkeleton";
import { exposedBone } from "./exposedBone";
import { EnemyWounds, enableInjury } from "./enemyWounds";
import { FighterInjuries } from "./fighterInjuries";
import { HairDynamics } from "./hair";
import { ChimeraEyes } from "./chimeraEyes";
import { minotaurLip, minotaurOrbit, minotaurSculpted } from "./minotaur";
import { mantleWing, vultureAnkle, vultureHock, vultureToeJoint, vultureWrist,
  vultureKnuckles, vultureJoint, vultureThumb } from "./turkeyVulture";
import { enemyAtlas } from "./enemyAtlases";
import { FurSpring } from "./fur";
import { RoarMouth } from "./heatHaze";
import {
  vultureOrbit, vultureHinge, vultureLip,
  beastBind, jawSocket,
  bindSculpt,
  sculptLayout,
} from "./creatureSculpt";
import { ragdollStep, type Link, type Particle } from "./ragdollPhysics";
import { WeightedRagdoll, type FallMotion } from "./weightedRagdoll";
import { groundY } from "./world";
import { jackalEarSocket, jackalOrbit, jackalChin, jackalHinge, jackalNeck, jackalSculpted } from "./jackalSculpt";
import { JackalArcher } from "./greatbow";
import { jackalAnkle, jackalHock, jackalWrist, jackalKnuckles, jackalFingerJoint, jackalThumbJoint, jackalToeJoint } from "./jackalAnatomy";
import { placeJackalPaw, poseJackalTrunk } from "./jackalMotion";
import { throwStoneModel } from "./enemyProjectiles";
import { bestiary, jackalForm, meleeTiming, monkeyForm, monkeyThrow, strikeBeat, vultureForm, vultureSpit } from "./bestiary";
import * as THREE from "three";
import {
  armArc,
  cutProgress,
  slashArc,
  slashDrivePhase,
  cutStart,
  cutEnd,
  runningFoot,
  type RunPose,
} from "./motion";
import { leftBladeGuard, strikePulse, strokeSpeedLimit, swordSpeedLimit } from "./swingRedirect";
import { CapeCloth } from "./cape";
import type { BloodSpill } from "./blood";
import { CorpseStore } from "./corpseStore";
import { cloud, type Splat } from "./splats";
import { section, type Blow } from "./sever";
import { BeastStride, type StanceRow } from "./rules/schema";
import { prepareSkinCells } from "./skinCells";
import { elbowBind, gloveBindYaw, humanFit as body } from "./humanFit";
import { buildHeroPart, buildSwordPoint, type HeroPart } from "./heroSurface";
import { amethystSeat } from "./swordAmethyst";
import { greatsword, swordPoint, bladeLength } from "./greatsword";
import {
  beastDimensions,
  buildEnemyPart,
  type EnemyPart,
} from "./enemySurface";

type V = [number, number, number];
const v = (a: V) => new THREE.Vector3(...a);
const clamp = THREE.MathUtils.clamp;
const axisX=new THREE.Vector3(1,0,0);
const axisY=new THREE.Vector3(0,1,0);
// Temporary frames for the synchronous, per-pose hand fit.
const gripOrigin=new THREE.Vector3(), gripAxis=new THREE.Vector3(), palmDelta=new THREE.Vector3();
const gripX=new THREE.Vector3(), gripY=new THREE.Vector3(), gripZ=new THREE.Vector3();
const gripFrame=new THREE.Matrix4(), gripOrientation=new THREE.Quaternion();
const previousGripUp=new THREE.Vector3(), heldAxis=new THREE.Vector3(), palmFrame=new THREE.Quaternion();
const swivelCross=new THREE.Vector3();
const maxForearmRoll=THREE.MathUtils.degToRad(80);
const maxGripCant=THREE.MathUtils.degToRad(14);
const wristFlex=THREE.MathUtils.degToRad(78);
const swivelRate=9;
const gloveSwordHilt=new THREE.Vector3(.43,.885,-.27);

function disposeMesh(m: THREE.Mesh) {
  m.geometry.dispose();
  for (const material of Array.isArray(m.material) ? m.material : [m.material])
    material.dispose();
}
function generator(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(1664525, x) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

const rhythm = (variant: number) => generator(Math.floor(variant) * 7919 + 975)() * 2 * Math.PI;

export interface CorpseBone {
  node: THREE.Group;
  parent?: CorpseBone;
  tip: V;
  base?: V;
  kind?: string;
  skeleton?: ChimeraPart;
  radius?: number;
  // A third contact lets a broad rib cage roll onto its flank.
  rib?: V;
}

interface CorpseRig {
  wounds?: EnemyWounds;
  root: THREE.Group;
  bones: CorpseBone[];
  form?: number;
  massScale: number;
  dispose(): void;
}

interface Bone extends CorpseBone {
  parent?: Bone;
  geometryKey: string;
  anatomicalArm?: boolean;
}
const parts = new Map<string, { mesh: THREE.Mesh; users: number }>();
function acquire(key: string, useDistanceLod: boolean, draw: () => Splat[]) {
  let part = parts.get(key);
  if (!part) {
    const enemy = key.startsWith("enemy");
    const mesh = cloud(draw(), useDistanceLod, enemy);
    if (enemy) prepareSkinCells(mesh.geometry);
    // Reserve one reference for each loaded bestiary part. The keys only
    // depend on species and anatomy, never on the random spawn variant.
    part = { mesh, users: enemy ? 1 : 0 };
    parts.set(key, part);
  }
  part.users++;
  return part.mesh.clone();
}
function release(key: string) {
  const part = parts.get(key);
  if (part && --part.users === 0) {
    disposeMesh(part.mesh);
    parts.delete(key);
  }
}

function swivelToward(from:THREE.Vector3,to:THREE.Vector3,axis:THREE.Vector3,limit:number,out:THREE.Vector3){
  const angle=Math.atan2(axis.dot(swivelCross.crossVectors(from,to)),from.dot(to));
  return out.copy(from).applyAxisAngle(axis,clamp(angle,-limit,limit));
}

// Solve in the joint parent's space. The pole determines which side the elbow
// or knee occupies; the two rest vectors retain each limb's authored lengths.
function solveLimb(
  upper: Bone,
  lower: Bone,
  end: THREE.Vector3,
  target: THREE.Vector3,
  pole: THREE.Vector3,
  gripAxis?: THREE.Vector3,
  guardWeight = 0,
  trackPole?: (pole:THREE.Vector3)=>void,
  swivel?: {pole:THREE.Vector3; step:number; opening:number},
) {
  const base = upper.node.position,
    bindUpper = lower.node.position;
  const u = target.clone().sub(base);
  const a = bindUpper.length(),
    b = end.length();
  const distance = clamp(u.length(), Math.abs(a - b) + 0.0001, a + b - 0.0001);
  u.normalize();
  const along = (a * a - b * b + distance * distance) / (2 * distance);
  const height = Math.sqrt(Math.max(0, a * a - along * along));
  const transverse = pole.addScaledVector(u, -pole.dot(u)).normalize();
  if(gripAxis && guardWeight>0){
    // With the hand planted, the elbow can still swivel about the line
    // joining shoulder and grip. Choose the nearest elbow on that circle
    // which presents a straight wrist across the handle.
    const axial=u.dot(gripAxis);
    const across=gripAxis.clone().addScaledVector(u,-axial);
    const span=height*across.length();
    if(span>.0001){
      across.normalize();
      const current=across.dot(transverse);
      const alongGrip=(distance-along)*axial;
      const bend=(alongGrip-span*current)/b;
      const allowed=clamp(bend,-.225,.225);
      if(bend!==allowed){
        const c=clamp((alongGrip-b*allowed)/span,-.995,.995);
        const tangent=u.clone().cross(across);
        const preference=tangent.dot(transverse);
        const lateral=preference<0 ? -1 : 1;
        const neutral=across.multiplyScalar(c).addScaledVector(tangent,lateral*Math.sqrt(1-c*c));
        neutral.lerpVectors(transverse,neutral,guardWeight*THREE.MathUtils.smoothstep(Math.abs(preference),0,.24)).normalize();
        swivelToward(transverse,neutral,u,swivel?.opening ?? Math.PI,transverse);
      }
    }
  }
  if(swivel){
    const previous=swivel.pole;
    previous.addScaledVector(u,-previous.dot(u));
    if(previous.lengthSq()>.001 && Number.isFinite(swivel.step))
      swivelToward(previous.normalize(),transverse,u,swivel.step,transverse);
    previous.copy(transverse);
  }
  if(trackPole){
    trackPole(transverse);
    transverse.addScaledVector(u,-u.dot(transverse)).normalize();
  }
  const elbow = u
    .clone()
    .multiplyScalar(along)
    .addScaledVector(transverse, height);
  const fore = u.multiplyScalar(distance).sub(elbow);
  if(upper.anatomicalArm){
    // The humerus and the forearm share a hinge axis. Orient their bony
    // landmarks in the plane of flexion as well as aiming their long axes.
    const hinge=elbow.clone().cross(fore).normalize();
    const up=elbow.clone().normalize().negate();
    const basis=new THREE.Matrix4();
    upper.node.quaternion.setFromRotationMatrix(basis.makeBasis(hinge,up,hinge.clone().cross(up)));
    up.copy(fore).normalize().negate();
    const lowerFrame=new THREE.Quaternion().setFromRotationMatrix(basis.makeBasis(hinge,up,hinge.clone().cross(up)));
    const palmIncline=Math.atan2(end.z,-end.y);
    lowerFrame.multiply(new THREE.Quaternion().setFromAxisAngle(axisX,palmIncline));
    lower.node.quaternion.copy(upper.node.quaternion).invert().multiply(lowerFrame);
    return;
  }
  upper.node.quaternion.setFromUnitVectors(
    bindUpper.clone().normalize(),
    elbow.normalize(),
  );
  lower.node.quaternion
    .copy(upper.node.quaternion)
    .invert()
    .multiply(
      new THREE.Quaternion().setFromUnitVectors(
        end.clone().normalize(),
        fore.normalize(),
      ),
    );
}

function bladeFrame(blade: THREE.Vector3, orbit: number, overhead: number, aim: number) {
  const width = blade.clone().cross(new THREE.Vector3(0,.44,1)).normalize();
  if (orbit > 0) {
    const edge = blade.clone().cross(new THREE.Vector3(0,1,.12)).normalize();
    if (edge.dot(width) < 0) edge.negate();
    width.lerp(edge,orbit).normalize();
  }
  if (overhead > 0) {
    const edge = new THREE.Vector3(Math.cos(aim),0,Math.sin(aim)).cross(blade).normalize();
    if (edge.dot(width) < 0) edge.negate();
    width.lerp(edge,overhead).normalize();
  }
  const face = new THREE.Vector3().crossVectors(width,blade);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(width,blade,face));
}

export class Figure {
  readonly wounds = new EnemyWounds();
  readonly root = new THREE.Group();
  recoil?: {
    x: number;
    z: number;
    strength: number;
    phase: number;
    interruptedSpit?: number;
    drop: number;
    air: number;
  };
  readonly bones: Bone[] = [];
  // Where a fighter's limbs hang before anything has moved them.
  private readonly built?: { at: THREE.Vector3; turn: THREE.Quaternion }[];
  readonly bladeTip = new THREE.Object3D();
  readonly bladeHeel = new THREE.Object3D();
  readonly beast: boolean;
  heavyLoad = false;
  throwPhase = -1;
  spitYaw = 0;
  callGape = 0;
  readonly acidMouth?: THREE.Object3D;
  readonly gaze?: ChimeraEyes;
  readonly handStone?: THREE.Object3D;
  readonly archer?: JackalArcher;
  readonly roarMouth?: RoarMouth;
  // Animals of a kind breathe and step out of time with each other.
  private phase: number;
  readonly form: number;
  get massScale() { return bestiary[this.form].mass; }
  get voiceHead() { return this.head.node; }
  headCenter(out: THREE.Vector3) {
    const skull = this.head.node.children[0] as THREE.Mesh;
    if (!skull.geometry.boundingBox) skull.geometry.computeBoundingBox();
    return skull.localToWorld(skull.geometry.boundingBox!.getCenter(out));
  }
  // With opposite feet half a stride apart, each integer is a new plant.
  get stepCount() { return Math.floor(2*this.stride.step + this.phase/Math.PI); }
  // What an animal remembers from one pose to the next: its stride, the paws
  // it has planted and the swing of its tail. The rules put a row of the game
  // here, so that one skeleton can stand in for every animal of its kind.
  stride!: BeastStride;
  private lastPose = NaN;
  private readonly reptile: boolean;
  private readonly spine: Bone;
  private readonly head: Bone;
  private neck?: Bone;
  private jaw?: Bone;
  cloth?: CapeCloth;
  readonly injuries?:FighterInjuries;
  private hair?: HairDynamics;
  private hairMaterial?: THREE.ShaderMaterial;
  private readonly gripTurns: THREE.Quaternion[] = [];
  private readonly gripRolls: {value:number}[] = [];
  private readonly swivels=[0,1].map(()=>({pole:new THREE.Vector3(),grip:new THREE.Quaternion(),step:Infinity,opening:Math.PI}));
  private armTime=NaN;
  private armStep=Infinity;
  private readonly ownedMaterials: THREE.ShaderMaterial[] = [];
  private weapon?: Bone;
  private swordRest?: THREE.Group;
  private readonly ears: Bone[] = [];
  private readonly arms: Bone[] = [];
  private readonly forearms: Bone[] = [];
  private readonly hands: Bone[] = [];
  private readonly thumbs: Bone[] = [];
  private readonly fingers: Bone[] = [];
  private readonly fingertips: Bone[] = [];
  private readonly toes: Bone[] = [];
  private readonly thighs: Bone[] = [];
  private readonly shins: Bone[] = [];
  private readonly pasterns: Bone[] = [];
  private readonly tail: Bone[] = [];
  private readonly tailBase = new THREE.Vector3();
  private readonly tailDir = new THREE.Vector3();
  private readonly tailBind = new THREE.Vector3();
  private readonly tailFrame = new THREE.Quaternion();
  private readonly tailInverse = new THREE.Quaternion();
  private readonly feet: Bone[] = [];
  private gone = false;
  private readonly fur: FurSpring[] = [];

  // The rules pose a bare figure: the bones and the skin a blade can meet,
  // without the cloth, hair, eyes and wounds that only the screen needs.
  constructor(beast: boolean, variant: number, readonly bare = false) {
    this.beast = beast;
    const form = Math.abs(Math.floor(variant)) % bestiary.length;
    this.form = form;
    if (beast) {
      this.root.scale.setScalar(bestiary[form].size);
      this.stride = new BeastStride();
    }
    this.reptile = beast && form === 1;
    this.phase = rhythm(variant);
    const jackal=beast && form===jackalForm;
    const add = (
      kind: HeroPart | EnemyPart,
      side: number,
      parent: Bone | undefined,
      pos: V,
      tip: V,
      index = 0,
    ): Bone => {
      const node = new THREE.Group();
      const parentKind = parent?.node.name.split("-")[0] as EnemyPart;
      const socketScale =
        beast && parent ? beastDimensions(parentKind, form) : [1, 1, 1];
      node.position.set(
        pos[0] * socketScale[0],
        pos[1] * socketScale[1],
        pos[2] * socketScale[2],
      );
      if (beast)
        tip = v(tip)
          .multiply(v(beastDimensions(kind as EnemyPart, form)))
          .toArray();
      node.name = kind + (side === 0 ? "" : side < 0 ? "-left" : "-right");
      const geometryKey = [
        beast ? "enemy" + form : "hero",
        kind,
        side,
        index,
      ].join("/");
      const layout = beast
        ? sculptLayout(
            form,
            kind as EnemyPart,
            side,
            beastDimensions(kind as EnemyPart, form),
          )
        : undefined;
      // Keep guard rings and eyelids distinct, and the Minotaur's jaw on
      // the same hinged surface at every viewing distance.
      const detailedFace = beast && (
        (kind === "head" && (form === vultureForm || jackal || form === 0)) ||
        (kind === "jaw" && form === 0)
      );
      node.add(
        acquire(geometryKey, kind !== "weapon" && !detailedFace, () =>
          beast
            ? buildEnemyPart(kind as EnemyPart, form, index, side, layout)
            : buildHeroPart(kind as HeroPart, side),
        ),
      );
      if (beast && !bare) {
        const surface = node.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>;
        const mat = surface.material;
        if (layout) bindSculpt(mat, layout);
        if(form===0 && layout && minotaurSculpted(kind)) {
          mat.defines.MINOTAUR=1;
          mat.uniforms.humanPlate=enemyAtlas("./creatures/centipede.webp");
          // Project both halves of each joint in the same rest space.
          mat.uniforms.hideOffset={value:kind==="jaw" || kind==="forearm" ? node.position.clone() : new THREE.Vector3()};
        }
        if (jackal && jackalSculpted(kind)) {
          mat.defines.JACKAL_COAT=1;
          mat.uniforms.furLag ??= {value:new THREE.Vector3()};
        }
        if (form === vultureForm) {
          mat.defines.VULTURE = 1;
          if(surface.geometry.hasAttribute("plumeRoot")) mat.defines.VULTURE_PLUMAGE=1;
          if(!layout)mat.uniforms.creaturePlate=enemyAtlas("./creatures/vulture.webp");
          if(kind==="foot" || kind==="toes" || kind==="pastern"){
            mat.defines.VULTURE_FOOT=1;
            mat.uniforms.humanPlate=enemyAtlas("./creatures/centipede.webp");
            mat.uniforms.footOffset ??= {value:kind==="toes" ? v(vultureToeJoint) :
              kind==="pastern" ? v(vultureAnkle).negate() : new THREE.Vector3()};
          }
          if(kind==="neck")mat.defines.VULTURE_THROAT=1;
          mat.uniforms.furLag ??= { value: new THREE.Vector3() };
        }
        if(surface.geometry.hasAttribute("parentBind")) {
          // Each animal bends independently while sharing the baked samples.
          const joint=mat.clone();
          joint.uniforms={...mat.uniforms,garmentTurn:{value:node.quaternion}};
          joint.defines.PARENT_HINGE=1;
          surface.material=joint;
          this.ownedMaterials.push(joint);
        }
        mat.uniforms.headScale.value.fromArray(beastDimensions("head", form));
        mat.uniforms.faceSpec.value.set(
          [0.355, 0.465, 0.36, 0.43, 0.34, .32, .42, .16][form],
          form === 0 ? -0.219 : form === 1 ? -0.203 : -0.188,
          form === 0 ? 0.184 : form === 1 ? 0.202 : 0.182,
          form,
        );
      }
      (parent?.node ?? this.root).add(node);
      const limbCoat = beast && !bare && ((form===0 && kind==="arm") || form === jackalForm &&
        (kind === "arm" || kind === "forearm" || kind === "thigh" || kind === "hip" || kind === "neck"));
      if (beast && !bare && form === vultureForm && (kind === "arm" || kind === "forearm" || kind === "hand" || kind === "tail")) {
        this.fur.push(new FurSpring(node,kind==="tail" ? v([0,0,.72]) : v([0,-.22,.25]),26));
      } else if (beast && !bare && form !== 1 && (kind === "spine" || kind === "head" || limbCoat)) {
        const probe = kind === "head" ? v([0,.28,form === jackalForm ? .15 : -.28])
          : kind === "spine" ? v([.13,.63,.21])
          : v(tip).multiplyScalar(.75).add(v([0,0,.09]));
        this.fur.push(new FurSpring(node, probe, limbCoat ? 23 : kind === "head" ? 16 : 20));
      }
      const bone = { node, parent, tip, geometryKey, anatomicalArm: !beast && kind==="arm" };
      this.bones.push(bone);
      return bone;
    };
    const hip = add(
      "hip",
      0,
      undefined,
      beast ? [0, 1.13, 0] : [0, body.pelvisY, body.pelvisZ],
      [0, 0.21, 0],
    );
    const spineSocket: V = beast
      ? [0, 0.12, 0]
      : [0, body.spineY - body.pelvisY, body.spineZ - body.pelvisZ];
    this.spine = add("spine", 0, hip, spineSocket, [
      0,
      beast ? 0.7 : body.chinY - body.spineY,
      0,
    ]);
    const chinSocket: V = jackal ? jackalNeck : beast
      ? [
          0,
          beastBind[form].neck / beastDimensions("spine", form)[1],
          beastBind[form].nose / beastDimensions("spine", form)[2],
        ]
      : [0, body.chinY - body.spineY, body.chinZ - body.spineZ];
    const bird = beast && form === vultureForm;
    const neckTip: V = jackal ? jackalChin : bird ? [0, .425, -.17] : [0, 0.34, -0.12];
    if (this.reptile || bird || jackal)
      this.neck = add("neck", 0, this.spine, chinSocket, neckTip);
    this.head = add(
      "head",
      0,
      this.neck ?? this.spine,
      this.neck ? neckTip : chinSocket,
      [0, beast ? 0.3 : body.skullY - body.chinY, -0.02],
    );
    if (beast) {
      this.jaw = add(
        "jaw",
        0,
        this.head,
        jackal ? jackalHinge : bird ? vultureHinge : jawSocket,
        [0, -0.03, form === 1 ? -0.46 : -0.32],
      );
      if (!bare && (bird || jackal || form===0)) {
        // The skull geometry is shared, but the direction of gaze belongs
        // to this animal. Keep its uniform references when wounds are added.
        const skull=this.head.node.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>;
        const skin=skull.material.clone();
        skin.uniforms={...skull.material.uniforms};
        skull.material=skin;
        this.ownedMaterials.push(skin);
        this.gaze=new ChimeraEyes(this.head.node,skull,jackal ? jackalOrbit : bird ? vultureOrbit : minotaurOrbit);
      }
      if (bird) {
        this.acidMouth = new THREE.Object3D();
        this.acidMouth.position.fromArray(vultureLip);
        this.head.node.add(this.acidMouth);
        this.roarMouth = new RoarMouth(this.head.node, v(vultureLip), this.jaw.node);
      }
      if (form === 0 || this.reptile || form===jackalForm) {
        const lip = jackal ? v([0,.034,-.545]) : this.reptile ? v([0, .075, -1.02]) : v(minotaurLip);
        this.roarMouth = new RoarMouth(this.head.node, lip, this.jaw.node);
      }
      let parent = hip;
      for (let i = 0; i < bestiary[form].tailSegments; i++) {
        parent = add(
          "tail",
          0,
          parent,
          i === 0 ? [0, -0.049, 0.133] : [0, -0.042, 0.32],
          [0, -0.042, 0.32],
          i,
        );
        this.tail.push(parent);
      }
    }
    for (const side of [-1, 1]) {
      const upperLength = beast ? (this.reptile ? 0.5 : 0.38) : body.upperArm;
      const shoulder: V = beast
        ? [
            (side * beastBind[form].shoulder) /
              beastDimensions("spine", form)[0],
            beastBind[form].chest / beastDimensions("spine", form)[1],
            0,
          ]
        : [
            side * body.shoulderHalfWidth,
            body.shoulderY - body.spineY,
            body.shoulderZ - body.spineZ,
          ];
      const elbow: V = [beast && !bird ? side * 0.06 : 0, -upperLength, 0];
      const grip: V = bird ? vultureWrist : beast
        ? [0, this.reptile ? -0.53 : -0.43, -0.029]
        : [0, -body.gripBelowElbow, body.gripForward];
      const arm = add("arm", side, this.spine, shoulder, elbow);
      this.arms.push(arm);
      this.forearms.push(add("forearm", side, arm, elbow, grip));
      if (bird) {
        const palm=add("hand",side,this.forearms.at(-1)!,grip,vultureKnuckles);
        this.hands.push(palm);
        this.thumbs.push(add("thumb",side,palm,vultureThumb,[-side*.065,-.19,-.198]));
        const fingers=add("fingers",side,palm,vultureKnuckles,vultureJoint);
        this.fingers.push(fingers);
        this.fingertips.push(add("fingertips",side,fingers,vultureJoint,[-side*.095,-.35,0]));
      }
      if(jackal){
        const knuckle=v(jackalKnuckles(side)), knuckles=knuckle.clone().sub(v(jackalWrist(side))).toArray();
        const joint=v(jackalFingerJoint(side)).sub(knuckle).toArray();
        const hand=add("hand",side,this.forearms.at(-1)!,grip,knuckles);
        this.hands.push(hand);
        this.thumbs.push(add("thumb",side,hand,v(jackalThumbJoint(side)).sub(v(jackalWrist(side))).toArray(),[-side*.096,.041,-.094]));
        const fingers=add("fingers",side,hand,knuckles,joint);
        this.fingers.push(fingers);
        this.fingertips.push(add("fingertips",side,fingers,joint,[-side*.074,-.012,.06]));
      }
      const knee: V = [0, bird ? -.405 : jackal ? -.46 : beast ? -.55 : -body.thigh, 0];
      const ankle: V = bird ? vultureHock : jackal ? jackalHock : beast ? [0, -0.47, -0.046] : [0, -body.shin, 0];
      const thigh = add(
        "thigh",
        side,
        hip,
        [
          side *
            (beast
              ? beastBind[form].pelvis / beastDimensions("hip", form)[0]
              : body.hipHalfWidth),
          0,
          0,
        ],
        knee,
      );
      this.thighs.push(thigh);
      const shin = add("shin", side, thigh, knee, ankle);
      this.shins.push(shin);
      const pastern=jackal || bird ? add("pastern",side,shin,ankle,bird ? vultureAnkle : jackalAnkle) : undefined;
      if(pastern)this.pasterns.push(pastern);
      const foot=add("foot",side,pastern ?? shin,pastern?.tip ?? ankle,jackal ? jackalToeJoint : bird ? vultureToeJoint : [0,0,-.17]);
      this.feet.push(foot);
      if(jackal)this.toes.push(add("toes",side,foot,jackalToeJoint,[-side*.083,-.015,-.176]));
      if(bird)this.toes.push(add("toes",side,foot,vultureToeJoint,[-side*.087,-.006,-.149]));
    }
    if (beast && form === jackalForm) {
      for (const sign of [-1,1]) this.ears.push(add("ear",sign,this.head,jackalEarSocket(sign),[sign*.06,.36,0]));
      this.archer = new JackalArcher(this.root,this.forearms[0].node.position.length()+v(this.forearms[0].tip).length(),bare);
      [this.archer.gripContact,this.archer.fist].forEach((contact,i)=>{
        contact.position.fromArray(jackalWrist(i===0 ? -1 : 1)).negate();
        this.hands[i].node.add(contact);
      });
      this.feet[1].node.add(this.archer.stampingFoot);
    }
    if (beast && form === monkeyForm) {
      this.handStone = bare ? new THREE.Object3D() : throwStoneModel();
      this.handStone.scale.setScalar(1 / this.root.scale.x);
      this.handStone.position.fromArray(this.forearms[1].tip);
      this.forearms[1].node.add(this.handStone);
    }
    if (!beast) {
      for(const bone of [this.spine,this.head,...this.thighs,...this.arms,...this.forearms]){
        const mesh=bone.node.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>;
        const material=mesh.material.clone();
        material.uniforms={...mesh.material.uniforms,garmentTurn:{value:bone.node.quaternion}};
        const forearm=this.forearms.indexOf(bone);
        if(forearm>=0){
          material.defines.FOREARM_SKIN=1;
          const grip=new THREE.Quaternion();
          this.gripTurns[forearm]=grip;
          material.uniforms.gripTurn={value:grip};
          this.gripRolls[forearm]={value:0};
          material.uniforms.gripRoll=this.gripRolls[forearm];
          material.uniforms.gripCenter={value:v(bone.tip)};
          material.uniforms.elbowRest={value:new THREE.Quaternion(...elbowBind(forearm ? 1 : -1))};
        }else material.defines[this.arms.includes(bone) ? "SHOULDER_SKIN" : "PARENT_HINGE"]=1;
        mesh.traverse(node=>{ if(node instanceof THREE.Mesh) node.material=material; });
        this.ownedMaterials.push(material);
      }
      const hair = add("hair", 0, this.head, [0,0,0], [0,-.13,.05]);
      const mesh = hair.node.children[0] as THREE.Mesh;
      const material = (mesh.material as THREE.ShaderMaterial).clone();
      material.defines.FLOWING_HAIR = 1;
      material.uniforms.brazierCenters = (mesh.material as THREE.ShaderMaterial).uniforms.brazierCenters;
      mesh.traverse(n => {
        if (n instanceof THREE.Mesh) { n.material = material; n.frustumCulled = false; }
      });
      this.hairMaterial = material;
      const cape = add(
        "cape",
        0,
        this.spine,
        [0, 1.556 - body.spineY, 0.07 - body.spineZ],
        [0, -0.91, 0.27],
      );
      this.weapon = add(
        "weapon",
        0,
        this.forearms[1],
        [0, -body.gripBelowElbow, body.gripForward],
        [0, greatsword.tip, 0],
      );
      const blade = this.weapon.node.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>;
      blade.material.defines.SWORD_BLADE = 1;
      blade.material.uniforms.killPulse=killFlash.uniform;
      blade.material.uniforms.cuttingLength=this.cuttingLength;
      blade.material.uniforms.bladeStretch=this.bladeStretch;
      blade.traverse(node => { if (node instanceof THREE.Mesh) node.frustumCulled=false; });
      if (!bare) this.cloth = new CapeCloth(cape.node, [
        [hip.node, this.head.node, 0.21],
        ...this.arms.map((arm,i): [THREE.Object3D, THREE.Object3D, number] =>
          [arm.node,this.forearms[i].node,.104]),
        ...this.thighs.map(
          (thigh, i): [THREE.Object3D, THREE.Object3D, number] => [
            thigh.node,
            this.shins[i].node,
            0.115,
          ],
        ),
        [this.bladeHeel, this.bladeTip, 0.075],
      ]);
      if (!bare) {
        this.hair = new HairDynamics(hair.node, mesh.geometry, this.root, this.spine.node,
          this.arms.map(arm=>arm.node), cape.node, this.cloth!);
        material.uniforms.hairOffsets = {value:this.hair.offsets};
        material.uniforms.hairMantleDepth = {value:this.hair.mantleDepth};
        this.injuries = new FighterInjuries(this);
      }
    }
    this.bladeHeel.position.y = greatsword.heel;
    this.bladeTip.position.y = greatsword.tip;
    (this.weapon?.node ?? this.root).add(this.bladeHeel, this.bladeTip);
    if (!beast) this.built = this.bones.map(({ node }) => ({ at: node.position.clone(), turn: node.quaternion.clone() }));
    this.animate(0, 0, -1, 1, 0);
  }

  // Stand in for another animal of this kind.
  wear(variant: number) { this.phase = rhythm(variant); }

  // Every node that a beast's pose moves. A bare figure lists the same ones as
  // a dressed figure, so the rules can hand a pose to the animal on screen.
  private posable?: THREE.Object3D[];
  get joints(): readonly THREE.Object3D[] {
    if (this.posable) return this.posable;
    const nodes = [this.root, ...this.bones.map(bone => bone.node)] as THREE.Object3D[];
    // A throat swells, ribs fill, and a loaded arm thickens.
    if (this.neck && !this.reptile)
      nodes.push(...[this.neck, this.spine, ...this.arms].map(bone => bone.node.children[0]));
    if (this.acidMouth) nodes.push(this.acidMouth);
    if (this.handStone) nodes.push(this.handStone);
    if (this.archer) nodes.push(...this.archer.joints);
    return this.posable = nodes;
  }

  // Keep the graft in the same local space and material as the original blade.
  // A bloodied material can be installed before or after the point is fitted.
  pointCaster?: {root:THREE.Group; bones:{node:THREE.Mesh}[]};
  private readonly cuttingLength = {value:bladeLength};
  private readonly bladeStretch = {value:1};
  get restingBladeLength() { return this.cuttingLength.value; }

  setWhirlwindBlade(weight:number) {
    const stretch = this.pointCaster?.bones[0].node.visible ? 1 + .5 * weight : 1;
    this.bladeStretch.value = stretch;
    // The heel frame transforms the rest profile for all blade contacts.
    this.bladeHeel.scale.y = stretch;
    this.bladeTip.position.y = greatsword.heel + this.restingBladeLength * stretch;
  }

  setSwordPoint(enabled:boolean) {
    const weapon=this.weapon!.node, base=weapon.children[0] as THREE.Mesh;
    if(enabled && !this.pointCaster){
      const point=cloud(buildSwordPoint());
      (point.material as THREE.Material).dispose();
      point.material=base.material;
      point.name="Grafted point";
      point.frustumCulled=false;
      base.add(point);
      this.pointCaster={root:weapon,bones:[{node:point}]};
    }
    if(this.pointCaster)this.pointCaster.bones[0].node.visible=enabled;
    this.cuttingLength.value=(enabled ? swordPoint.tip : greatsword.tip) - greatsword.heel;
    this.setWhirlwindBlade(0);
  }

  braceOnHands() {
    this.gripTurns.forEach(turn=>turn.identity());
    this.gripRolls.forEach(roll=>roll.value=0);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      const wrist = new THREE.Vector3(side*.25, groundY+.038, -.48+i*.035);
      this.root.localToWorld(wrist);
      solveLimb(this.arms[i], this.forearms[i], v([0,-body.forearm,0]),
        this.spine.node.worldToLocal(wrist), v([side,.35,.7]));
    }
  }

  // Layer a one-handed reach over the walking cycle. Keep the supporting
  // feet (or raised hocks) planted as the hips drop and the back pitches.
  graspBoot(point:THREE.Vector3, reach:number, lift:number) {
    const hip=this.bones[0].node, chest=this.spine.node;
    const arm=this.arms[1], fore=this.forearms[1];
    const end=v(fore.tip);
    const stride=.025*Math.sin(2*Math.PI*this.stride.step);
    const low=Math.min(hip.position.y,.72+.28*lift+stride*lift);
    const drop=(hip.position.y-low)*reach;
    for(let i=0;i<2 && drop>0;i++){
      const heel=this.pasterns[i]?.node ?? this.feet[i].node;
      const aim=hip.worldToLocal(heel.getWorldPosition(new THREE.Vector3()));
      aim.add(v([0,drop,0]).applyQuaternion(hip.quaternion.clone().invert()));
      const planted=heel.getWorldQuaternion(new THREE.Quaternion());
      solveLimb(this.thighs[i],this.shins[i],heel.position,aim,v([i ? .18 : -.18,0,-1]));
      heel.quaternion.copy(heel.parent!.getWorldQuaternion(new THREE.Quaternion()).invert()).multiply(planted);
    }
    hip.position.y-=drop;
    chest.rotation.x+=(-1.53+.33*lift-chest.rotation.x)*reach;
    chest.rotation.z-=.26*reach;
    this.head.node.rotation.x+=.19*reach;
    const a=arm.node.quaternion.clone(), b=fore.node.quaternion.clone();
    const local=chest.worldToLocal(point.clone());
    // The long wing and the bowman's free hand have articulated fingers.
    // Curl them around the ankle while the opposite arm balances the pull.
    if(this.hands[1]){
      this.hands[1].node.quaternion.slerp(new THREE.Quaternion(),reach);
      end.addScaledVector(v(this.hands[1].tip),.46);
      this.fingers[1].node.rotation.x=1.05*reach;
      this.fingertips[1].node.rotation.x=.84*reach;
    }
    solveLimb(arm,fore,end,local,v([1,.22,.59]));
    arm.node.quaternion.slerp(a,1-reach);
    fore.node.quaternion.slerp(b,1-reach);
    return fore.node.localToWorld(end);
  }

  standingGuard(time:number,side:number) {
    this.swordsmanPose(time,0,0,0,side<0 ? -1 : 1,0,0,0);
    this.fitGrips();
  }

  // Targets are in the root frame so planted boots and the supporting hand
  // can hold the ground while the pelvis and shoulders push upward.
  plantGetUpLimbs(boots:THREE.Vector3[], soles:THREE.Quaternion[], hands:THREE.Vector3[], blade:THREE.Quaternion,
    elbowPoles?:THREE.Vector3[]) {
    const hip=this.bones[0].node, weapon=this.weapon!.node;
    const rootRotation=this.root.getWorldQuaternion(new THREE.Quaternion());
    const inParent=(p:THREE.Vector3,parent:THREE.Object3D)=>parent.worldToLocal(this.root.localToWorld(p.clone()));
    const orient=(node:THREE.Object3D,rotation:THREE.Quaternion)=>{
      node.quaternion.copy(node.parent!.getWorldQuaternion(new THREE.Quaternion()).invert()).multiply(rootRotation).multiply(rotation);
    };
    for(let i=0;i<2;i++){
      const sign=i ? 1 : -1;
      solveLimb(this.thighs[i],this.shins[i],this.feet[i].node.position,inParent(boots[i],hip),v([sign*.21,0,-1]));
      orient(this.feet[i].node,soles[i]);
      const pole=elbowPoles ? elbowPoles[i].clone().applyQuaternion(rootRotation)
        .applyQuaternion(this.spine.node.getWorldQuaternion(new THREE.Quaternion()).invert()) : v([sign,-.26,.52]);
      solveLimb(this.arms[i],this.forearms[i],weapon.position,inParent(hands[i],this.spine.node),pole);
    }
    orient(weapon,blade);
    this.fitGrips();
  }

  // Fit the opening between thumb and fingers to the shaft after both IK
  // chains have solved. A hand leaving the sword rolls back into its cuff.
  private fitGrips(palmRoll = 0, lowerGrip = -.22){
    const weapon=this.weapon!.node;
    weapon.getWorldPosition(gripOrigin);
    gripAxis.copy(axisY).applyQuaternion(weapon.getWorldQuaternion(gripOrientation));
    for(let i=0;i<2;i++){
      const forearm=this.forearms[i].node;
      this.palmAt(i,palmDelta).sub(gripOrigin);
      const axial=clamp(palmDelta.dot(gripAxis),lowerGrip,.19);
      const distance=palmDelta.addScaledVector(gripAxis,-axial).length();
      const weight=1-THREE.MathUtils.smoothstep(distance,.025,.13);
      const turn=this.gripTurns[i], previous=this.swivels[i].grip;
      const roll=this.gripRolls[i];
      if(weight===0){turn.identity();previous.identity();roll.value=0;continue;}
      gripX.copy(gripAxis).applyQuaternion(forearm.getWorldQuaternion(gripOrientation).invert())
        .multiplyScalar(i ? 1 : -1);
      const yaw=gloveBindYaw(i ? 1 : -1);
      const twist=Math.atan2(-gripX.z,gripX.x)-yaw;
      const signed=Math.atan2(Math.sin(twist),Math.cos(twist));
      const target=clamp(signed,-maxForearmRoll,maxForearmRoll)*weight;
      roll.value+=clamp(target-roll.value,-this.armStep,this.armStep);
      gripY.copy(axisY).addScaledVector(gripX,-gripX.y);
      const clearance=gripY.length();
      if(clearance>.0001)gripY.divideScalar(clearance);
      else gripY.copy(axisX);
      if (palmRoll) gripY.applyAxisAngle(gripX, i ? palmRoll : -palmRoll);
      // Transport the previous palm around the handle. When the shaft and
      // forearm align, their cross product cannot define a thumb direction.
      if(Number.isFinite(this.armStep)){
        heldAxis.copy(axisX).applyAxisAngle(axisY,yaw).applyQuaternion(previous);
        palmFrame.setFromUnitVectors(heldAxis,gripX);
        previousGripUp.copy(axisY).applyQuaternion(previous).applyQuaternion(palmFrame);
        // Open the wrist on the incoming side of the sweep before the two
        // axes coincide. Its thumb can then travel around the shaft smoothly.
        const around=gripZ.crossVectors(heldAxis,gripX), sine=around.length();
        if(sine>.0001){
          around.divideScalar(sine);
          const ahead=Math.min(1.45,Math.atan2(sine,heldAxis.dot(gripX))*.1*swivelRate/this.armStep);
          const future=heldAxis.copy(axisY).applyAxisAngle(around,-ahead).projectOnPlane(gripX).normalize();
          let turnAhead=Math.atan2(gripX.dot(swivelCross.crossVectors(gripY,future)),gripY.dot(future));
          if(Math.abs(turnAhead)>2.85)
            turnAhead=Math.abs(turnAhead)*(gripX.dot(swivelCross.crossVectors(gripY,previousGripUp))<0 ? -1 : 1);
          const available=Math.acos(clamp(.08/Math.max(.001,clearance),-1,1));
          gripY.applyAxisAngle(gripX,clamp(turnAhead*.85,-available,available));
        }
        const strain=1-THREE.MathUtils.smoothstep(previousGripUp.y,.0,.55);
        swivelToward(previousGripUp,gripY,gripX,(1.2+3*strain)*this.armStep,gripY);
      }
      gripZ.crossVectors(gripX,gripY).normalize();
      gripOrientation.setFromRotationMatrix(gripFrame.makeBasis(gripX,gripY,gripZ));
      gripOrientation.multiply(palmFrame.setFromAxisAngle(axisY,-yaw));
      previous.identity().slerp(gripOrientation,weight);
      turn.copy(previous);
      // The hilt seats diagonally across a closed fist at the extreme of a
      // backhand. Keep the palm on its contact point and spare the wrist.
      gripY.copy(axisY).applyQuaternion(turn);
      const flex=Math.acos(clamp(gripY.y,-1,1));
      if(flex>wristFlex){
        const axis=gripZ.crossVectors(gripY,axisY).normalize();
        turn.premultiply(palmFrame.setFromAxisAngle(axis,Math.min(maxGripCant,flex-wristFlex)));
      }
    }
  }

  supportPalm(out:THREE.Vector3){
    return this.palmAt(0,out);
  }
  palmAt(i:number,out:THREE.Vector3){
    return this.forearms[i].node.localToWorld(out.copy(this.weapon!.node.position));
  }
  restoreSwordHand(){
    const sword=this.weapon!.node;
    if(sword.parent!==this.forearms[1].node)this.forearms[1].node.add(sword);
  }

  updateHair(time: number) {
    this.hair?.update(time);
  }

  // The next pose starts from the last one: joints ease toward their targets
  // and the palms follow the shaft. This is all of it, for the rules to keep.
  keepStance(stance:StanceRow) {
    this.bones.forEach(({node},i)=>{
      const joint=stance.joints[i];
      joint.at.copy(node.position);joint.turn.copy(node.quaternion);
    });
    stance.bladeLength=this.bladeStretch.value;
    for(let i=0;i<2;i++){
      const {pole,grip,opening}=this.swivels[i], held=stance.swivels[i];
      stance.gripTurns[i].copy(this.gripTurns[i]);stance.gripRolls[i]=this.gripRolls[i].value;
      held.pole.copy(pole);held.grip.copy(grip);held.opening=opening;
    }
    stance.armTime=this.armTime;stance.armStep=this.armStep;
  }
  takeStance(stance:StanceRow) {
    this.restoreSwordHand();
    this.bones.forEach(({node},i)=>{
      const joint=stance.joints[i];
      node.position.copy(joint.at);node.quaternion.copy(joint.turn);
    });
    this.bladeStretch.value=this.bladeHeel.scale.y=stance.bladeLength;
    this.bladeTip.position.y=greatsword.heel+this.restingBladeLength*stance.bladeLength;
    for(let i=0;i<2;i++){
      const swivel=this.swivels[i], {pole,grip,opening}=stance.swivels[i];
      this.gripTurns[i].copy(stance.gripTurns[i]);this.gripRolls[i].value=stance.gripRolls[i];
      swivel.pole.copy(pole);swivel.grip.copy(grip);swivel.opening=opening;
    }
    this.armTime=stance.armTime;
    this.pace(stance.armStep);
  }
  // How far the arms and palms may turn in one step.
  private pace(step:number) {
    this.armStep=step;
    for(const swivel of this.swivels)swivel.step=step;
  }
  // A fighter who has only just arrived has no last pose. Whoever used this
  // skeleton before may have been lying in the grass.
  forgetStance() {
    this.restoreSwordHand();
    this.built!.forEach(({at,turn},i)=>{
      const {node}=this.bones[i];
      node.position.copy(at);node.quaternion.copy(turn);
    });
    for(const swivel of this.swivels){swivel.pole.set(0,0,0);swivel.grip.identity();swivel.opening=Math.PI;}
    for(const turn of this.gripTurns)turn.identity();
    for(const roll of this.gripRolls)roll.value=0;
    this.armTime=NaN;
    this.pace(Infinity);
    this.setWhirlwindBlade(0);
  }

  animate(
    time: number,
    speed: number,
    swing: number,
    side: number,
    hurt: number,
    gait?: RunPose,
  ) {
    speed = clamp(speed, 0, 1);
    const phase = gait?.phase ?? time * (this.beast ? 8.5 : 10) + this.phase;
    const a = clamp(swing, 0, 1),
      d = side < 0 ? -1 : 1;

    const load = swing < 0 ? 0 : Math.sin(Math.PI * a);
    if (!this.beast) {
      const elapsed=time-this.armTime;
      this.pace(elapsed>0 && elapsed<.12 ? elapsed*swivelRate : Infinity);
      this.armTime=time;
      this.swordsmanPose(
        time,
        speed,
        phase,
        a,
        d,
        cutProgress(a, gait?.special),
        load,
        hurt,
        gait,
      );
      this.fitGrips(gait?.wheel?.palmRoll, gait?.wheel ? greatsword.pommel + .035 : undefined);
      this.cloth?.update(time,speed,gait?.glide);
      this.updateHair(time);
      return;
    }
    this.lastPose = this.stride.posedAt;
    this.stride.posedAt = time;
    if (this.acidMouth) {
      this.poseVulture(time);
      if (!this.finishLater) this.finishPose(time);
      return;
    }
    this.archer?.beginPose(time,a,this.lastPose);
    this.monsterPose(time, this.throwPhase >= 0 || this.archer ? 0 : a, d, hurt);
    if (this.archer) this.poseArcher(time,this.archer);
    if (this.handStone) {
      this.handStone.visible = this.throwPhase >= .14 && this.throwPhase < monkeyThrow.release;
      if (this.throwPhase >= 0) this.poseStoneThrow(this.throwPhase);
    }
    if (!this.finishLater) this.finishPose(time);
  }
  // What the screen adds to a pose, whether it was struck here or by the rules:
  // an open mouth, and fur that lags behind the skin.
  finishLater = false;
  finishPose(time: number) {
    if (this.callGape) this.openMouth();
    for (const spring of this.fur) spring.update(time);
  }

  // An animal that is too far away to be posed still walks. When it comes
  // closer its feet, tail and bow start again from wherever it stands.
  forgetPose() {
    this.stride.posedAt = NaN;
    for (let i = 0; i < 4; i++) this.stride.paws[i] = undefined;
    if (!this.archer) return;
    const {held} = this.archer;
    held.lastMove = held.interrupted = undefined;
  }

  // Part the jaws for a cry. The sound decides how far, so this belongs to the
  // screen: it is laid over a finished pose and the rules never see it.
  private openMouth() {
    const voice = this.callGape, jaw = this.jaw!.node.rotation;
    if (this.form === 0) {
      // Keep the horn toss intact, but let a continuing roar hold the jaw
      // open through the follow-through and let short grunts part the lips.
      jaw.x = Math.min(jaw.x,-Math.min(.55,.78*(.04+.61*voice)));
    } else if (this.acidMouth) {
      const gape = voice*(1-this.spitGape());
      const throat = this.neck!.node.children[0].scale;
      throat.x += .075*gape;throat.z += .057*gape;
      jaw.x -= .42*gape;
      this.roarMouth!.localCenter(this.acidMouth.position);
    } else if (this.archer) {
      const g = this.archer.gesture;
      // The head stays with the string hand while the bow is drawn.
      this.head.node.rotation.x += .108*voice*(1-g.set);
      jaw.x = Math.min(jaw.x,-(.028+voice*(.70-.39*g.strain)));
      this.neck!.node.children[0].scale.set(1+.102*voice,1,1+.084*voice);
      for (const [i,ear] of this.ears.entries()) {
        ear.node.rotation.x += .29*voice;
        ear.node.rotation.z += (i===0 ? 1 : -1)*.093*voice;
      }
    }
  }

  advanceBeastFeet(distance: number, dt: number, lateral = 0, forward = 1) {
    const {stride} = this;
    if (this.archer) {
      // A committed attack has its own stepping pattern. Driving the walk
      // cycle from the lunge as well makes the feet shuffle through contact.
      const bow=this.archer, {held}=bow, yaw=this.root.rotation.y;
      const yawDelta=yaw-(held.stepYaw ?? yaw);
      held.stepYaw=yaw;
      const arc=clamp(Math.atan2(Math.sin(yawDelta),Math.cos(yawDelta)),-5*dt,5*dt)*.34*this.root.scale.x;
      const pawTravel=bow.move ? 0 : Math.hypot(distance,arc);
      if(pawTravel>0){
        const turn=-Math.expm1(-11*dt);
        stride.side+=(lateral*distance/pawTravel-stride.side)*turn;
        stride.forward+=(forward*distance/pawTravel-stride.forward)*turn;
        held.pivotStride+=(arc/pawTravel-held.pivotStride)*turn;
      }
      distance=pawTravel;
    } else {
      stride.side = lateral;
      stride.forward = forward;
    }
    const velocity = distance / Math.max(0.001, dt);
    stride.weight = THREE.MathUtils.damp(
      stride.weight,
      clamp(velocity / 2.8, 0, 1),
      this.archer ? 9 : 14,
      dt,
    );
    stride.step += distance / (this.stepLength() * 2 * this.root.scale.x);
  }
  // How wide the bill opens for the stream.
  private spitGape() {
    const smooth = THREE.MathUtils.smootherstep;
    const cycle = this.recoil?.interruptedSpit ?? this.throwPhase, {release} = vultureSpit;
    return (1-smooth(this.recoil?.phase ?? 0,0,.43))*smooth(cycle,.266,release-.005)*(1-smooth(cycle,.701,.842));
  }
  private poseVulture(time: number) {
    const smooth = THREE.MathUtils.smootherstep;
    const cycle = this.recoil?.interruptedSpit ?? this.throwPhase, release = vultureSpit.release;
    const gait = this.stride.weight, beat = this.stride.step + this.phase / (Math.PI * 2);
    const sway = Math.sin(beat * Math.PI * 2) * gait;
    const bob = Math.cos(beat * Math.PI * 4) * gait;
    const idle = Math.sin(3.3*time+this.phase);
    // The stream stops on contact, but an interrupted pose needs a few
    // frames to collapse or the spread arms teleport behind the back.
    const hit=this.recoil?.phase ?? 0;
    const casting=1-smooth(hit,0,.43);
    const flinch=smooth(hit,0,.135)*(1-hit)*(1-hit)*(this.recoil?.strength ?? 0);
    const twist = (this.recoil?.x ?? 0)*flinch;
    const gesture=(start:number,peak:number,hold:number,end:number)=>
      casting*smooth(cycle,start,peak)*(1-smooth(cycle,hold,end));
    // Swallow, rear up over the hocks, then drive the head forward. The jaw
    // opens before the first drop leaves and doesn't close on the last one.
    const load = gesture(0,.15,.15,.30);
    const rear = gesture(.10,.29,.30,release+.03);
    const brace = gesture(0,.23,.77,1);
    const heave = gesture(.285,release+.025,.735,.92);
    const gape = this.spitGape();
    const after = gesture(.71,.81,.81,.98);
    const pulse = Math.sin((cycle-release)*41)*heave;
    const scan = (1-brace)*(1-.8*gait);
    const hip = this.bones[0].node, chest = this.spine.node;
    hip.position.set(-.062*sway+.03*twist,
      .875+.032*bob-.107*load+.079*rear-.119*heave-.052*after+.012*idle+.013*pulse,
      .023+.082*rear-.094*heave+.076*flinch);
    const pitch = -.916-.12*gait-.187*load+.39*rear-.226*heave+.044*pulse+.027*idle+.33*flinch;
    chest.rotation.set(pitch,.092*sway+.038*idle+.29*twist,-.105*sway+.052*rear+.16*twist);
    this.neck!.node.rotation.set(.68+.18*bob+.09*load+.263*rear-.34*heave-.07*after-.064*pulse-.37*flinch,
      .115*Math.sin(time*1.84+this.phase)*scan-.07*sway-.14*twist,.035*idle);
    // The gullet swells ahead of the lunge. Only expand the skin so the
    // jaw and the origin of the stream keep their anatomical positions.
    const swell = .29*rear+.14*load+.082*heave-.056*pulse;
    this.neck!.node.children[0].scale.set(1+swell,1,1+.76*swell);
    this.head.node.rotation.set(-pitch-this.neck!.node.rotation.x-.033+.18*rear+.164*heave+
      .072*pulse-.18*after-.27*flinch, .29*Math.sin(time*2.08+this.phase)*scan-.04*idle,
      .20*Math.sin(time*2.71+this.phase)*scan+.13*rear-.043*pulse+.37*twist);
    this.jaw!.node.rotation.x=-.023-.08*load-.105*rear-.91*gape-.082*pulse-.39*flinch;
    // Follow the centre of the gape instead of emitting from a fixed
    // point under the bill when the lower mandible swings down.
    this.roarMouth!.localCenter(this.acidMouth!.position);
    this.tail[0].node.rotation.set(.38+.087*bob+.20*rear-.40*heave-.06*pulse,-.18*sway-.22*twist,.1*sway);

    for(let i=0;i<2;i++){
      const side=i*2-1;
      mantleWing(this.arms[i].node,this.forearms[i].node,this.hands[i].node,side,cycle,
        .08*side*sway+.025*idle+.05*bob,flinch,casting);
      // The wrist breaks open last. The long digits unfurl from the
      // knuckle outwards, then hook back under the folded wing.
      const delay=.012*side;
      const open=gesture(.215-delay,.39-delay,.72-delay,.945-delay);
      const clutch=gesture(.64-delay,.78-delay,.78-delay,.92-delay)+
        .23*scan*Math.sin(time*3.2+side+this.phase);
      this.fingers[i].node.rotation.z=side*(-.36+.50*open-.35*clutch-.16*flinch+.09*pulse);
      this.fingertips[i].node.rotation.z=side*(-.77+.54*open-.25*clutch-.17*pulse);
      this.thumbs[i].node.rotation.set(.32*(1-open),side*.31*open,side*(-.48+.38*open));
      // The foot travels quickly on the return, then stays over its ground
      // contact for the longer loaded part of the stride.
      const t=(beat+i*.5)%1, stance=.57;
      const swing=clamp((t-stance)/(1-stance),0,1);
      const lift=Math.pow(Math.sin(Math.PI*swing),2)*gait;
      const travel=(t<stance ? .5-t/stance : smooth(swing,0,1)-.5)*this.stepLength()*2*stance;
      const plant = gesture(.025+i*.079,.148+i*.079,.78+i*.056,.93+i*.056);
      const stepUp=Math.pow(Math.sin(Math.PI*plant),2);
      const contact = groundY+.063;
      const ankle = v([side*(.19+.116*plant+.033*lift)+travel*this.stride.side*gait,
        contact+.168*lift+.085*stepUp,-.052-travel*this.stride.forward*gait+side*.164*plant]);
      this.plantPaw(i,ankle,gait*(1-smooth(t,.49,stance))*(1-brace),.24,contact);
      // The heel peels up first. Counter-rotate at the ball to keep the
      // pads planted until push-off, then curl them on the return step.
      const roll=.31*smooth(t,.44,stance)*(1-smooth(swing,0,.42))*gait*(1-brace);
      ankle.y-=vultureToeJoint[2]*Math.sin(roll);
      const hockPitch=.26+.27*heave+.21*load-.18*rear+.42*lift+.17*travel*gait;
      const foot=this.feet[i].node, hock=this.pasterns[i].node;
      ankle.sub(foot.position.clone().applyAxisAngle(axisX,hockPitch)).sub(hip.position);
      const thigh=this.thighs[i], shin=this.shins[i];
      solveLimb(thigh,shin,hock.position,ankle,v([side*.20,0,-1]));
      hock.quaternion.copy(thigh.node.quaternion).multiply(shin.node.quaternion).invert();
      hock.rotateX(hockPitch);
      foot.rotation.set(-hockPitch,side*-.195,0);
      foot.rotateX(-roll-.34*lift+.16*stepUp);
      this.toes[i].node.rotation.x=roll+lift*(.27*smooth(swing,.35,.84)-.14);
    }
    // Keep the feet braced. Turn the shoulders with the wings, then reach
    // farther with the neck and bill. Carry vertical into each pitched joint's
    // parent space so the sideways sweep doesn't roll the head onto its side.
    const sweep=clamp(this.spitYaw,-1.15,1.15)*brace;
    if(sweep){
      const up=axisY.clone(), inverse=new THREE.Quaternion();
      const neck=this.neck!.node;
      chest.rotateOnWorldAxis(up,.32*sweep);
      up.applyQuaternion(inverse.copy(chest.quaternion).invert());
      neck.rotateOnWorldAxis(up,.48*sweep);
      up.applyQuaternion(inverse.copy(neck.quaternion).invert());
      this.head.node.rotateOnWorldAxis(up,.33*sweep);
    }
  }
  private stepLength() {
    if(this.archer)return .51+.57*this.stride.weight;
    return (0.55 + 0.59 * this.stride.weight) * bestiary[this.form].stride;
  }
  // Keep a loaded paw in world space while the pelvis translates and turns.
  // Fade the constraint at toe-off, before the two-link limb runs out of reach.
  private plantPaw(
    index: number,
    target: THREE.Vector3,
    weight: number,
    reach: number,
    contactY = groundY + (index < 2 ? (this.archer ? .155 : .223) : .2),
  ) {
    const {paws} = this.stride;
    if (weight <= 0) {
      paws[index] = undefined;
      return;
    }
    const world = this.root.localToWorld(target.clone());
    const anchor = paws[index] ?? world.clone();
    anchor.y =
      this.root.position.y +
      contactY * this.root.scale.y;
    paws[index] = anchor;
    const drift = Math.hypot(anchor.x - world.x, anchor.z - world.z);
    const grip =
      weight *
      (1 -
        THREE.MathUtils.smoothstep(
          drift / this.root.scale.x,
          reach * 0.72,
          reach,
        ));
    target.lerp(this.root.worldToLocal(anchor.clone()), grip);
  }
  meleePoints(points:THREE.Vector3[],side:number,tail:boolean) {
    const head=this.head.node;
    if(tail) {
      for(const [i,bone] of this.tail.entries())bone.node.localToWorld(points[i].fromArray(bone.tip));
      return this.tail.length;
    }
    if(this.form===4 || this.form===monkeyForm) {
      const fore=this.forearms[side>0 ? 1 : 0];
      fore.node.localToWorld(points[0].fromArray(fore.tip));
      fore.node.localToWorld(points[1].fromArray(fore.tip).multiplyScalar(.55));
      return 2;
    }
    if(this.form===0 || this.form===2) {
      const spread=this.form===0 ? .48 : .23;
      head.localToWorld(points[0].set(-spread,.26,-.29));
      head.localToWorld(points[1].set(spread,.26,-.29));
      head.localToWorld(points[2].set(0,.05,-.38));
      return 3;
    }
    head.localToWorld(points[0].set(0,.07,this.reptile ? -.89 : -.55));
    head.localToWorld(points[1].set(0,.04,-.19));
    return 2;
  }

  private monsterPose(time: number, a: number, side: number, hurt: number) {
    const reptile = this.reptile,
      goat = this.form === 2,
      bull = this.form === 0,
      wolf = this.form === 3,
      hyena = this.form === 4,
      monkey = this.form === monkeyForm;
    const species = bestiary[this.form];
    // Read the whole action before remapping the hyena's individual swipes.
    // Set both feet, then let the weight settle back between the shoulders.
    const smooth = THREE.MathUtils.smootherstep;
    const timing = meleeTiming[this.form];
    const set = timing && a>0
      ? smooth(a,timing.plant*.52,timing.plant)*(1-smooth(a,timing.push,timing.unplant))
      : 0;
    const coil = set ? set*(.62+.38*smooth(a,timing.plant,timing.push)) : 0;
    const beatPose = strikeBeat(this.form, a);
    a = beatPose.phase;
    if (beatPose.beat % 2) side *= -1;
    const gait = this.stride.weight,
      phase = this.stride.step + this.phase / (2 * Math.PI);
    const sway = Math.sin(2 * Math.PI * phase) * gait;
    const { releaseAt, contactAt, recoverAt } = species;
    const wind =
      smooth(a, 0, releaseAt) * (1 - smooth(a, releaseAt, contactAt));
    const release =
      smooth(a, releaseAt, contactAt) * (1 - smooth(a, recoverAt, 1));
    const brace = Math.max(wind, release);
    const takeoff = clamp((a - releaseAt) / (recoverAt - releaseAt), 0, 1);
    const leaping = wolf || goat || monkey;
    const arc = leaping ? 4 * takeoff * (1 - takeoff) : 0;
    const preload = leaping
      ? wind * (1 - smooth(a, releaseAt - 0.075, releaseAt))
      : wind;
    const height = goat ? .28 : monkey ? .49 : .56;
    const landing = leaping
      ? smooth(a, recoverAt - 0.015, recoverAt + 0.06) *
        (1 - smooth(a, recoverAt + 0.06, 1))
      : 0;
    const twist =
      smooth(a, releaseAt - 0.045, contactAt - 0.055) *
      (1 - smooth(a, recoverAt, 1));
    const follow =
      smooth(a, releaseAt + 0.025, contactAt + 0.02) *
      (1 - smooth(a, recoverAt + 0.045, 1));
    const hip = this.bones[0].node;
    const breath = Math.sin(time * 3.4 + this.phase);
    const beat = 2 * Math.PI * phase;
    const gather = wolf
      ? Math.cos(beat - 0.76)
      : Math.cos(2 * beat + (hyena ? 0.98 : 0.48));
    const flight = smooth(gait, 0.38, 0.9);
    const snap =
      smooth(a, (releaseAt + contactAt) / 2, contactAt) *
      (1 - smooth(a, recoverAt, 0.95));
    this.jaw!.node.rotation.x = -(
      (bull ? .04 + .024 * breath : .095 + .045 * breath) +
      0.14 * gait +
      0.66 * wind +
      0.3 * release -
      0.55 * snap
    );
    if(bull)this.jaw!.node.rotation.x=-Math.min(.55,.78*Math.max(-this.jaw!.node.rotation.x,.04));
    const recoil =
      smooth(a, contactAt, recoverAt) * (1 - smooth(a, recoverAt, 1));
    if (this.reptile) {
      this.neck!.node.rotation.set(
        0.28 + 0.7 * wind - 0.88 * release,
        -0.24 * sway + side * (0.48 * wind - 0.22 * release),
        0,
      );
    }
    hip.position.set(
      (bull ? 0.065 : 0.03) * sway +
        side * ((hyena ? 0.15 : 0.075) * wind - 0.06 * release),
      species.hip -
        0.12 * gait +
        (0.042 + 0.065 * flight) * gait * gather -
        (wolf ? 0.38 : goat ? 0.33 : bull ? 0.22 : 0.14) * preload -
        0.046 * release +
        0.008 * breath +
        0.015 * release +
        arc * height -
        0.32 * landing,
      0.065 * gait * gather + 0.18 * preload - 0.17 * twist + 0.08 * landing,
    );
    this.spine.node.rotation.set(
      species.pitch -
        0.28 * gait +
        0.105 * gait * gather +
        (reptile ? -0.12 : 0.24) * wind -
        (reptile ? 0.45 : 0.31) * release +
        0.2 * hurt,
      sway * (reptile ? 0.33 : 0.23) +
        side * ((hyena ? 0.68 : 0.29) * wind - (hyena ? 0.77 : 0.32) * follow),
      -0.07 * sway + side * (0.12 * wind - 0.16 * release),
    );
    this.head.node.rotation.set(
      (reptile ? 0.79 : goat ? 0.31 : 0.43) +
        0.24 * gait -
        0.1 * gait * gather +
        0.37 * wind -
        0.3 * release,
      -0.49 * this.spine.node.rotation.y + 0.055 * breath,
      0.04 * sway,
    );
    hip.rotation.set(
      0,
      side * (hyena ? 0.48 : 0.19) * (wind - twist),
      side * (hyena ? 0.23 : 0.1) * (wind - release),
    );
    this.spine.node.rotation.x += arc * (goat ? -0.28 : -0.48) - 0.22 * landing;
    // The skull leads a horn toss, a downward butt, or a bite-and-shake.
    if (this.reptile)
      this.head.node.rotation.x -= 0.81 * this.neck!.node.rotation.x;
    if (goat) this.spine.node.rotation.x -= 0.25 * wind + 0.26 * release;
    if (hyena)
      this.spine.node.rotation.z +=
        0.16 * sway + side * (0.28 * wind - 0.34 * release);
    if (bull) this.spine.node.rotation.x += -0.27 * wind + 0.37 * recoil;
    if (wolf) this.head.node.rotation.x += 0.31 - 0.1 * gait;
    if (hyena) this.head.node.rotation.x += 0.19;
    if (reptile) hip.position.y -= 0.18;
    if (bull) this.head.node.rotation.x += -0.58 * wind + 0.62 * follow;
    if (goat) this.head.node.rotation.x += 0.14 * wind - 0.72 * follow;
    if (wolf) this.spine.node.rotation.x += 0.22 * wind - 0.23 * release;
    if (hyena)
      this.head.node.rotation.y +=
        side * 0.74 * Math.sin(20 * (a - contactAt)) * snap;
    // Sink onto the braking leg as the trunk continues over it. The paws
    // stay planted while the ribs and head finish the motion above them.
    if (!leaping) {
      hip.position.y -= (bull ? 0.19 : reptile ? 0.12 : 0.15) * recoil;
      hip.position.z -= (bull ? 0.16 : 0.1) * recoil;
      this.spine.node.rotation.x -= (bull ? 0.19 : 0.13) * recoil;
    }
    const braking = smooth(a, contactAt, 1);
    const brakeStep = Math.sin(braking * Math.PI * 2);
    if (bull) {
      // Load the hind hoof with one horn low. The skull rolls up through
      // contact while the chest continues travelling over the leading hoof.
      hip.position.z += 0.24 * wind - 0.18 * release;
      hip.position.x +=
        side * (0.13 * wind - 0.17 * follow + 0.075 * brakeStep);
      this.spine.node.rotation.z += side * (0.33 * wind - 0.41 * follow);
      this.head.node.rotation.z += side * (0.24 * wind - 0.22 * release);
    } else if (reptile) {
      this.neck!.node.rotation.y += side * (0.51 * wind - 0.76 * twist);
      this.head.node.rotation.y += side * (0.4 * wind - 0.52 * twist);
      this.spine.node.rotation.y += side * (0.22 * wind - 0.72 * follow);
      hip.rotation.y -= side * 0.42 * recoil;
      hip.position.y -= 0.12 * gait + 0.09 * wind;
    } else if (goat) {
      this.spine.node.rotation.x += 0.73 * wind - 0.47 * follow;
      hip.position.y += 0.19 * wind;
    } else if (wolf) {
      hip.position.z += 0.26 * preload - 0.21 * arc;
      this.spine.node.rotation.x -= 0.46 * preload;
      this.spine.node.rotation.z += side * (0.26 * arc - 0.33 * landing);
    } else if (hyena) {
      hip.position.x += side * (0.14 * wind - 0.22 * follow);
      this.spine.node.rotation.y += side * (0.25 * wind - 0.39 * follow);
      this.head.node.rotation.y -= side * 0.32 * follow;
    }
    // Compress the hind legs under the leapers. Horns dip, the jaws draw
    // back and the smaller rakers load their striking shoulder.
    hip.position.y-=(goat ? .19 : monkey ? .14 : reptile ? .05 : .10)*coil;
    hip.position.z+=(bull || wolf ? .06 : .13)*coil;
    this.spine.node.rotation.x-=(goat || wolf ? .26 : .12)*coil;
    this.head.node.rotation.x+=(bull || goat ? -.16 : .13)*coil;
    if(reptile)this.jaw!.node.rotation.x-=.18*coil;
    if (this.heavyLoad) {
      // The bull sits into the hind hoof before driving its horns forward.
      // The crocodile winds its jaw and throwing shoulder to the biting side.
      hip.position.y-=wind*(bull ? .15 : .10);
      hip.position.z+=.12*wind-.10*release;
      this.spine.node.rotation.x-=.19*wind;
      this.head.node.rotation.x+=bull ? -.20*wind+.16*follow : .10*wind;
      this.spine.node.rotation.y+=side*(bull ? .12 : .23)*(wind-follow);
    }
    let tailWhip=0;
    if (bull) {
      const charge=smooth(a,.31,.55)*(1-smooth(a,.71,.86));
      this.spine.node.rotation.x-=.86*charge;
      this.head.node.rotation.x+=.36*charge;
      hip.position.y-=.29*charge;
    } else if (reptile) {
      const coil=smooth(a,.53,.65), whip=smooth(a,.65,.84);
      tailWhip=side*(1.22*coil-3.02*whip)*(1-smooth(a,.85,1));
      hip.rotation.y+=tailWhip;
    } else if (hyena) {
      const rake=smooth(a,releaseAt,recoverAt);
      const reach=smooth(a,.24,releaseAt)*(1-smooth(a,recoverAt,1));
      hip.rotation.y=THREE.MathUtils.lerp(hip.rotation.y,side*(1.08*rake-.54),reach);
      this.spine.node.rotation.y=THREE.MathUtils.lerp(this.spine.node.rotation.y,side*(1.46*rake-.52),reach);
      this.head.node.rotation.y*=(1-reach);
    }
    const archer=this.archer;
    // A moving archer bounds on a trailing and a leading hind paw. Retain
    // short alternating placements while pivoting in place with the bow.
    // Cadence comes from travel. Changing the time between footfalls
    // with speed made the trailing foot skip half a stride on takeoff.
    const bound=archer ? (1-.84*Math.abs(archer.held.pivotStride))*(1-.83*Math.abs(this.stride.side)) : 0;
    const lope=smooth(gait,.12,.67)*bound;
    if (archer) {
      poseJackalTrunk(archer.gesture,time,beat,gait,this.stride.side,lope,hip,this.spine.node,this.neck!.node,this.head.node,this.jaw!.node);
    }
    const hit = this.recoil;
    const flinch = hit
      ? hit.strength *
        (0.28 + 0.72 * smooth(hit.phase, 0, 0.14)) *
        (1 - smooth(hit.phase, 0.19, 0.85))
      : 0;
    const catchStep = hit
      ? hit.strength *
        smooth(hit.phase, 0.1, 0.48) *
        (1 - smooth(hit.phase, 0.62, 1))
      : 0;
    if (hit) {
      const bend = 0.44 * flinch - 0.18 * catchStep;
      hip.position.x += hit.x * (0.12 * flinch - 0.035 * catchStep);
      hip.position.z += hit.z * (0.12 * flinch - 0.035 * catchStep);
      hip.position.y +=
        hit.air * (1 - smooth(hit.phase, 0, 0.49)) -
        (0.1 + 0.14 * hit.drop) * flinch -
        0.11 * catchStep;
      hip.rotation.z -= hit.x * 0.19 * flinch;
      this.spine.node.rotation.x += hit.z * bend - 0.22 * hit.drop * flinch;
      this.spine.node.rotation.z -= hit.x * bend;
      this.head.node.rotation.y -= hit.x * 0.3 * flinch;
      this.head.node.rotation.x += hit.z * 0.17 * flinch;
    }
    this.poseTail(time,beat,gait,arc,archer ? archer.gesture.tension+archer.gesture.knee : wind,
      archer ? archer.gesture.sweep-archer.gesture.coil+.6*archer.gesture.follow : side*release,tailWhip);
    const throwStance = smooth(this.throwPhase,.08,.37)*(1-smooth(this.throwPhase,.76,1));
    if (monkey) {
      const shift = throwStance*(1-2*smooth(this.throwPhase,.52,.71));
      hip.position.x += .085*shift;
      hip.position.z += .08*shift;
      hip.rotation.y += .25*shift;
      const scoop = smooth(this.throwPhase,0,.16) * (1-smooth(this.throwPhase,.17,.44));
      hip.position.y -= .23*scoop + .14*wind;
      this.spine.node.rotation.x -= .29*scoop + .27*gait;
      this.spine.node.rotation.y += side*(.40*wind-.73*follow);
      this.head.node.rotation.x += .20*gait-.28*follow;
      this.jaw!.node.rotation.x -= .26*wind;
    }
    const hipInverse = hip.quaternion.clone().invert();
    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? -1 : 1,
        t = (phase + i * (archer ? .5+.145*bound : wolf ? 0.5 - 0.25 * flight : hyena ? 0.42 : 0.5)) % 1,
        // A charging bull or crawling crocodile keeps a rear foot in contact.
        stance = archer ? .597-.202*bound : bull || reptile ? 0.66 - 0.1 * flight : 0.62 - 0.22 * flight;
      const swingT = clamp((t - stance) / (1 - stance), 0, 1);
      const span = this.stepLength() * stance;
      const reach =
        t < stance
          ? span * (1 - (2 * t) / stance)
          : span * (2 * smooth(swingT, 0, 1) - 1);
      const stepBlend =
        smooth(gait, 0, archer ? .56 : .23) * (1 - brace * (bull || hyena ? 0.18 : 1)) * (1-set);
      const toeOff=archer ? stepBlend*(1-Math.max(archer.gesture.set,archer.gesture.weight,archer.gesture.coil))
        *smooth(t,.61*stance,stance)*(1-smooth(swingT,0,.34)) : 0;
      const lift =
        Math.pow(Math.sin(Math.PI * (swingT + .13*lope*Math.sin(Math.PI*swingT))), 1.4) *
        (0.16 + (goat ? 0.42 : reptile ? 0.2 : 0.34) * gait + .17*lope) *
        stepBlend;
      const aim = new THREE.Vector3(
        sign *
          ((bull ? 0.28 : reptile ? 0.24 : wolf ? 0.185 : hyena ? 0.17 : 0.15) +
            0.065 * brace) +
          reach * stepBlend * this.stride.side,
        groundY +
          (archer ? .155-jackalToeJoint[2]*Math.sin(.41*toeOff) : .223) +
          lift +
          arc * (height + (sign === side ? 0.34 : 0.18)) +
          (sign === side && !leaping ? 0.11 * wind * (1-set) : 0),
        -reach * stepBlend * (this.stride.forward + sign*(archer?.held.pivotStride ?? 0)) +
          arc * (sign === side ? -0.45 : 0.6) +
          sign * side * (0.08 + 0.19 * brace) * (1 - stepBlend),
      );
      if (throwStance>0) {
        aim.x += sign*.10*throwStance;
        aim.z += sign*.26*throwStance;
      }
      if (bull && a >= contactAt) {
        const footBeat = clamp(braking * 2 - (sign === side ? 0 : 1), 0, 1);
        aim.y += 0.29 * Math.sin(Math.PI * footBeat);
        aim.z -= 0.31 * Math.sin(2 * Math.PI * footBeat);
      }
      const inStance = t < stance ? 1 - smooth(t, stance * 0.82, stance) : 0;
      const brakingHoof = bull && a >= contactAt;
      const stanceGrip = brakingHoof
        ? braking < 0.5 === (sign !== side)
          ? 1
          : 0
        : leaping && a >= releaseAt && a < recoverAt
          ? 0
          : Math.max(inStance, sign !== side || leaping ? preload : 0, landing, set);
      const catching = hit && i === (hit.x >= 0 ? 1 : 0);
      if (hit && catching) {
        aim.x += hit.x * 0.37 * catchStep;
        aim.z += hit.z * 0.37 * catchStep;
        aim.y +=
          0.23 *
          hit.strength *
          Math.sin(Math.PI * clamp((hit.phase - 0.04) / 0.55, 0, 1));
      }
      const archerPlant=archer && placeJackalPaw(aim,sign,archer.gesture,inStance*stepBlend);
      this.plantPaw(
        i,
        aim,
        hit && !catching ? Math.min(1, flinch) : archerPlant ?? (a > 0 ? stanceGrip : 0),
        0.63,
      );
      // Gather the trailing paw after the world-space plant has accounted
      // for pelvis travel. A circling jackal keeps its feet on separate tracks.
      if (archer) aim.x = sign * Math.max(.08, sign * aim.x);
      const foot=this.feet[i].node, pastern=this.pasterns[i]?.node;
      const roll=(-.72*Math.sin(2*Math.PI*swingT)+.26*smooth(t,stance*.65,stance)*
        (1-smooth(swingT,0,.45)))*stepBlend;
      // The hock yields on contact and extends at toe-off before the paw folds.
      const hock=archer ? smooth(t,0,.11)*(1-smooth(t,.13,.36))*stepBlend : 0;
      const heelPitch=archer ? .12+.92*roll+(.29+.42*lope)*hock+.56*archer.gesture.knee*(i===1 ? 1 : 0)
        -.19*archer.gesture.absorb+(i===1 ? -.29*archer.gesture.hipTurn : .15*archer.gesture.catchStep) : 0;
      if (pastern) {
        // Place the toes first. Subtract the raised hock-to-toes link, then
        // solve the stifle against that hock so the planted paw can bear weight.
        const heel=foot.position.clone().applyAxisAngle(axisX,heelPitch);
        aim.sub(heel);
      }
      aim.sub(hip.position).applyQuaternion(hipInverse);
      const ankle=pastern?.position ?? foot.position;
      solveLimb(this.thighs[i],this.shins[i],ankle,aim,v([sign*.13,0,-1]));
      foot.quaternion.copy(this.thighs[i].node.quaternion).multiply(this.shins[i].node.quaternion)
        .invert().multiply(hipInverse);
      if (pastern && archer) {
        pastern.quaternion.copy(foot.quaternion);
        pastern.rotateX(heelPitch);
        const g=archer.gesture;
        foot.rotation.set(-heelPitch+.62*roll-.41*toeOff+(i===1 ? -.76*g.knee : -.24*g.braceLift),
          sign*(.14*g.set+.27*g.sweep)-.46*this.stride.side*stepBlend,0);
        this.toes[i].node.rotation.x=.48*toeOff+(i===1 ? .18*g.knee : 0);
        continue; // Hands and shoulders are solved against the stave after the feet settle.
      }
      foot.rotateX(roll);
      const armDrive = -Math.cos(2 * Math.PI * (phase + i * 0.5 - 0.05)) * gait;
      const attacking = sign === side;
      this.arms[i].node.position.z =
        (wolf ? 0.16 : reptile ? 0.095 : 0.055) * armDrive -
        (attacking ? 0.11 : -0.055) * release;
      const raise = bull
        ? 0.56
        : hyena
          ? attacking
            ? 0.75
            : 0.35
          : attacking
            ? goat
              ? 0.44
              : reptile
                ? 0.78
                : 1.23
            : reptile
              ? 0.62
              : 0.53;
      this.arms[i].node.rotation.set(
        0.12 +
          0.87 * armDrive +
          raise * wind +
          (bull
            ? 0.72
            : reptile
              ? -0.28
              : hyena
                ? 0.42
                : attacking
                  ? 1.62
                  : -0.48) *
            release,
        sign * (attacking ? -0.32 * wind + 0.68 * release : 0.13 * release),
        sign *
          ((goat ? 0.34 : 0.22) +
            (attacking ? 0.79 : 0.16) * wind -
            (attacking ? 0.44 : 0.08) * release),
      );
      this.forearms[i].node.rotation.set(
        (reptile ? 0.94 : goat ? 0.63 : 0.48) -
          0.31 * armDrive +
          0.66 * wind -
          (attacking ? 0.42 : 0.23) * release,
        0,
        -sign * 0.12,
      );
      if (hit) {
        this.arms[i].node.rotation.z +=
          sign * (0.34 * flinch + 0.16 * catchStep);
        this.forearms[i].node.rotation.x += 0.32 * flinch;
      }
      if (bull || reptile) {
        // Horns and jaws carry these strikes. Brace with the near forelimb
        // and draw the far elbow beside the ribs as the chest passes over it.
        this.arms[i].node.rotation.x -=
          (bull ? 0.64 : 0.38) * wind + (bull ? 0.62 : 0.17) * release;
        this.forearms[i].node.rotation.x += 0.32 * preload + 0.3 * recoil;
      }
      if (hyena) {
        // Slash across the chest with a bent elbow; the opposite paw reaches
        // back as a counterweight and takes the next beat.
        this.arms[i].node.rotation.y +=
          sign * (attacking ? 0.82 * wind - 1.32 * follow : 0.39 * twist);
        this.arms[i].node.rotation.z +=
          sign * (attacking ? 0.7 * wind + 0.34 * release : -0.22 * release);
        this.forearms[i].node.rotation.x += attacking
          ? 0.64 * wind - 0.62 * follow
          : 0.46 * release;
      }
      if (goat) {
        this.arms[i].node.rotation.x -= 0.72 * preload + 0.82 * follow;
        this.forearms[i].node.rotation.x += 0.34 * arc;
      }
      if (wolf || goat) {
        this.arms[i].node.rotation.x +=
          arc * (wolf ? 1.05 : -0.63) - 0.58 * landing;
        this.arms[i].node.rotation.z += sign * (0.49 * arc - 0.16 * landing);
      }
      if (goat) {
        // Both hands clear the skull, with one elbow leading. Hold at the
        // apex until gravity pulls the chest and hooked claws down together.
        const lift = smooth(a, 0.04, releaseAt - 0.09);
        const chop = smooth(a, releaseAt + 0.035, contactAt);
        const weight = lift * (1 - smooth(a, recoverAt, 1));
        const arm = this.arms[i].node.rotation;
        arm.x = THREE.MathUtils.lerp(
          arm.x,
          (attacking ? 2.91 : 2.58) - 2.0 * chop,
          weight,
        );
        arm.z = THREE.MathUtils.lerp(
          arm.z,
          sign * (0.44 - 0.23 * chop),
          weight,
        );
        this.forearms[i].node.rotation.x *= 1 - 0.76 * weight;
      } else if (wolf && attacking) {
        this.arms[i].node.rotation.y += sign * (0.63 * arc - 0.91 * follow);
        this.arms[i].node.rotation.x += 0.73 * arc - 0.56 * landing;
      } else if (monkey && attacking) {
        this.arms[i].node.rotation.z += sign*(.78*wind-.54*follow);
        this.arms[i].node.rotation.y += sign*(.25*wind-.92*follow);
        this.forearms[i].node.rotation.x += .51*wind-.43*release;
      } else if (hyena) {
        this.arms[i].node.position.z += attacking
          ? 0.15 * wind - 0.24 * follow
          : 0.13 * follow;
      }
      if(attacking && (hyena || monkey || wolf)){
        this.arms[i].node.position.z+=.12*coil;
        this.arms[i].node.rotation.z+=sign*.28*coil;
        this.forearms[i].node.rotation.x+=.25*coil;
      }
      // During pursuit the low hunters vault over a foreclaw, then fold it
      // hard under the chest. Blend out the ground contact into the attack.
      const walkingHand =
        (reptile || monkey ? 1 : hyena ? 0.43 : wolf ? 0.96 : 0) *
        smooth(gait, 0.08, 0.55) *
        (1 - smooth(brace, 0, 0.65));
      const catchWeight = wolf && !attacking ? Math.max(landing, preload) : 0;
      const supportHand = reptile
        ? attacking
          ? 0.27 * preload
          : Math.max(0.98 * preload, 0.95 * release)
        : hyena && !attacking
          ? 0.85 * preload
          : 0;
      const plantedHand = Math.max(catchWeight, supportHand);
      const plantMix = Math.max(walkingHand, plantedHand);
      if (plantMix > 0) {
        const arm = this.arms[i],
          fore = this.forearms[i];
        const poseArm = arm.node.quaternion.clone(),
          poseFore = fore.node.quaternion.clone();
        const handT =
          (phase +
            i * (wolf ? 0.29 : 0.5) +
            (reptile ? 0.54 : hyena ? 0.44 : 0.63)) %
          1;
        const support = bull ? 0.6 : reptile ? 0.54 : wolf ? 0.36 : 0.43;
        const liftT = clamp((handT - support) / (1 - support), 0, 1);
        const sweep =
          handT < support ? handT / support : 1 - smooth(liftT, 0, 1);
        const target = new THREE.Vector3(
          sign * (reptile ? 0.31 : 0.39),
          0.21 + 0.48 * Math.sin(Math.PI * liftT),
          -0.98 + 2 * this.stepLength() * support * sweep,
        );
        target.lerp(new THREE.Vector3(sign * 0.38, 0.2, -0.83), plantedHand);
        this.plantPaw(2 + i, target, plantedHand, 0.55);
        target
          .sub(hip.position)
          .applyQuaternion(hipInverse)
          .sub(this.spine.node.position)
          .applyQuaternion(this.spine.node.quaternion.clone().invert());
        solveLimb(
          arm,
          fore,
          v(fore.tip),
          target,
          new THREE.Vector3(sign * 0.72, 0.16, 1),
        );
        arm.node.quaternion.slerp(poseArm, 1 - plantMix);
        fore.node.quaternion.slerp(poseFore, 1 - plantMix);
      } else this.stride.paws[2 + i] = undefined;
      if ((hyena || monkey) && attacking && a>0) {
        const sweep=smooth(a,releaseAt,recoverAt);
        const weight=smooth(a,.18,releaseAt)*(1-smooth(a,recoverAt,1));
        const angle=sign*(1.42-2.74*sweep);
        const target=new THREE.Vector3(Math.sin(angle)*1.68,1.42-.51*sweep+.54*arc,-.42-1.6*Math.cos(angle));
        target.sub(hip.position).applyQuaternion(hipInverse).sub(this.spine.node.position)
          .applyQuaternion(this.spine.node.quaternion.clone().invert());
        const arm=this.arms[i], fore=this.forearms[i];
        const upper=arm.node.quaternion.clone(), lower=fore.node.quaternion.clone();
        solveLimb(arm,fore,v(fore.tip),target,new THREE.Vector3(sign,.42,.4));
        arm.node.quaternion.slerp(upper,1-weight);
        fore.node.quaternion.slerp(lower,1-weight);
      }
    }
  }
  private poseArcher(time:number,bow:JackalArcher) {
    const g=bow.gesture, {step,weight}=this.stride, beat=2*Math.PI*step+this.phase;
    const stride=weight*Math.cos(beat-.36);
    const gather=weight*Math.sin(beat-.83);
    for (let i=0;i<2;i++) {
      const sign=i===0 ? -1 : 1;
      const shoulder=this.arms[i].node;
      shoulder.position.z=sign*(.114*stride+.134*g.brace-.115*g.follow+.131*g.coil-.169*g.sweep)
        -.046*gather-.052*g.heave+.04*g.recoil;
      shoulder.position.y=beastBind[this.form].chest+.047*sign*weight*Math.sin(beat-.48)+
        (i===0 ? .06*g.drawLoad-.045*g.press : .10*g.strain+.014*g.tremor-.10*g.follow+.10*g.coil-.11*g.sweep);
    }
    for (const [i,ear] of this.ears.entries()) {
      const sign=i===0 ? -1 : 1;
      const listen=Math.pow(Math.max(0,Math.sin(time*1.61+i*2.7)),12)*(1-g.set);
      const flick=Math.pow(Math.max(0,Math.cos(4.9*time+i*2.4+.74*Math.sin(3*time))),24);
      const pin=.54*g.strain+.22*g.recoil+.58*g.coil+.35*g.rear;
      ear.node.rotation.set(.08+.18*gather+.30*weight+.24*listen+.39*g.follow+pin+.17*flick,
        sign*(.11+.69*listen-.24*g.strain+.23*g.absorb-.4*flick),
        -sign*(.07+.32*pin+.24*flick+.19*g.sweep+.062*stride));
    }
    bow.pose(this.spine.node,this.head.node,this.arms[0].node,time,stride,weight,this.lastPose);
    for(const i of [0,1]){
      const contact=i===0 ? bow.gripContact : bow.fist, wrist=bow.wristFrame;
      if(i===0)wrist.copy(bow.bow.quaternion);
      else{
        bow.wristAngles.set(-1.18+.20*stride+.42*g.knee+.69*g.sweep,
          -.12+.21*stride+1.12*g.coil-.94*g.sweep,-.29+.85*g.sweep,"YXZ");
        wrist.setFromEuler(bow.wristAngles).slerp(bow.bow.quaternion,g.set);
      }
      const target=i===0 ? bow.hand : bow.drawHand;
      const hand=target.clone();
      hand.sub(bow.wristOffset.copy(contact.position).applyQuaternion(wrist));
      this.spine.node.worldToLocal(this.root.localToWorld(hand));
      const pole=i===0 ? v([-.80,-.12-.26*g.brace,.70]) : v([.48+.52*g.set+.52*g.slapWeight,-.43+.52*g.set+.71*g.brace+.28*g.follow,.80]);
      if(i===0){
        const outside=bow.palmAxis.set(-1,-.20,.18).applyQuaternion(bow.bow.getWorldQuaternion(bow.parentFrame))
          .applyQuaternion(this.spine.node.getWorldQuaternion(bow.parentFrame).invert());
        pole.lerp(outside,.83);
      }
      if (i===1 && bow.move==="bow") {
        const inLine=this.spine.node.worldToLocal(this.root.localToWorld(bow.drawElbow.clone()));
        pole.lerp(inLine.sub(this.arms[i].node.position).normalize(),g.set);
      }
      const swell=(i===1 ? .10 : .055)*g.strain;
      this.arms[i].node.children[0].scale.set(1+swell,1,1+swell);
      const freeWrist=i===1 ? 1-g.set*(1-g.follow) : 0;
      if(freeWrist>.001){
        // First locate the elbow. As the fingers leave the string the palm
        // follows the forearm, with a small relaxed bend at the wrist.
        solveLimb(this.arms[i],this.forearms[i],v(this.forearms[i].tip),hand,pole.clone());
        const fore=this.forearms[i].node;
        const foreAxis=bow.foreAxis.fromArray(this.forearms[i].tip).normalize()
          .applyQuaternion(fore.getWorldQuaternion(bow.parentFrame))
          .applyQuaternion(this.root.getWorldQuaternion(bow.parentFrame).invert());
        const palmAxis=bow.palmAxis.set(0,0,-1).applyQuaternion(wrist);
        const bend=palmAxis.angleTo(foreAxis);
        if(bend>.45){
          bow.parentFrame.setFromUnitVectors(palmAxis,foreAxis);
          wrist.premultiply(bow.wristCorrection.identity().slerp(bow.parentFrame,freeWrist*(1-.45/bend)));
          hand.copy(target).sub(bow.wristOffset.copy(contact.position).applyQuaternion(wrist));
          this.spine.node.worldToLocal(this.root.localToWorld(hand));
        }
      }
      solveLimb(this.arms[i],this.forearms[i],v(this.forearms[i].tip),hand,pole);
      this.hands[i].node.quaternion.copy(this.forearms[i].node.getWorldQuaternion(bow.parentFrame)).invert()
        .multiply(this.root.getWorldQuaternion(bow.parentFrame)).multiply(wrist);
      this.fingers[i].node.rotation.y=i===0 ? -.07*g.press : -.53*(1-g.set)-.77*g.follow-.30*g.sweep+.31*g.coil+.13*gather;
      this.fingertips[i].node.rotation.y=i===0 ? -.04*g.press : -1.06*(1-g.set)-1.42*g.follow-.54*g.sweep+.45*g.coil+.23*gather;
      const fan=i===0 ? 0 : Math.min(1,.64*(1-g.set)+g.follow+.42*g.sweep);
      this.thumbs[i].node.rotation.set(.34*fan,-.20*fan,-1.12*fan);
    }
  }

  private poseStoneThrow(t: number) {
    const smooth = THREE.MathUtils.smootherstep;
    const scoop = smooth(t,0,.16);
    const cock = smooth(t,.16,.50), snap = smooth(t,.52,.72);
    const follow = smooth(t,.68,.81), recover = 1-smooth(t,.81,1);
    const twist = (cock*.63 - snap*1.12)*recover;
    this.spine.node.rotation.y += twist;
    this.spine.node.rotation.x += (.46*cock-.72*snap)*recover;
    this.head.node.rotation.y -= .73*twist;
    this.head.node.rotation.x -= (.29*cock-.39*snap)*recover;
    for (const i of [0,1]) {
      const right = i === 1, arm=this.arms[i], fore=this.forearms[i];
      const idleArm=arm.node.quaternion.clone(), idleFore=fore.node.quaternion.clone();
      // All four positions are measured from the shoulder. The left arm
      // counterbalances the rock as the throwing elbow leads the wrist.
      const hand = right ? v([.13,-.96,-.21]) : v([-.18,-.73,-.38]);
      hand.lerp(right ? v([.39,.45,.53]) : v([-.25,.08,-.85]),cock);
      hand.lerp(right ? v([.14,.47,-.96]) : v([-.43,-.38,.46]),snap);
      hand.lerp(right ? v([-.33,-.26,-.78]) : v([-.26,-.49,.39]),follow);
      solveLimb(arm,fore,v(fore.tip),hand.add(arm.node.position),v([right ? 1 : -1,.31,.42]));
      const weight=scoop*recover;
      arm.node.quaternion.slerp(idleArm,1-weight);
      fore.node.quaternion.slerp(idleFore,1-weight);
    }
  }
  private poseTail(
    time: number,
    beat: number,
    gait: number,
    air: number,
    load: number,
    strike: number,
    tailWhip: number,
  ) {
    const elapsed = time - this.lastPose;
    const reset = !Number.isFinite(elapsed) || elapsed < 0 || elapsed > 0.2;
    const bull = this.form === 0,
      croc = this.reptile,
      goat = this.form === 2,
      wolf = this.form === 3;
    const hip = this.bones[0].node,
      frame = hip.getWorldQuaternion(this.tailFrame);
    const dir = this.tailDir.set(0, 0, 1).applyQuaternion(frame);
    const heading = Math.atan2(dir.x, dir.z);
    let y = this.tail[0].node.getWorldPosition(this.tailBase).y;
    const dt = reset ? 0 : elapsed,
      steps = Math.max(1, Math.ceil(dt * 120)),
      h = dt / steps;
    const archer=this.archer;
    archer?.held.tail.advance(this.tailBase,this.root.rotation.y,this.root.scale.x,elapsed);
    const flick =
      Math.pow(Math.max(0, Math.sin(time * 1.38 + this.phase)), 9) *
      Math.sin(time * 7.1 + this.phase);
    let parentYaw = heading, pitchLag = 0;
    for (let i = 0; i < this.tail.length; i++) {
      const t = i / (this.tail.length - 1),
        state = this.stride.tail[i];
      const stride = Math.sin(beat - (croc ? 2.2 : 1.1) * t) * gait;
      // Absolute inclinations from horizontal. A crocodile's heavy distal
      // tail rests on the ground; a wolf carries its brush out behind a bound.
      let pitch: number, yaw: number;
      if (croc) {
        pitch = 1.03 - 0.74 * t - 0.12 * gait;
        yaw = 0.18 * stride - 0.21 * strike + .27*tailWhip;
        pitch-=.36*Math.abs(tailWhip);
      } else if (bull) {
        pitch = 1.14 + 0.32 * t - 0.24 * gait;
        yaw = 0.19 * stride + (0.21 + 0.38 * t) * flick;
      } else if (goat) {
        pitch = -0.79 - 0.27 * t + 0.12 * stride - 0.19 * load;
        yaw = 0.15 * stride + 0.28 * flick;
      } else if (archer) {
        const g=archer.gesture, drive=archer.held.tail, distal=.22+.78*t;
        const pad=Math.sin(beat-1.85*t)*gait;
        const idle=Math.sin(1.84*time+this.phase-1.95*t)*(1-.86*g.set)*(1-.74*gait);
        pitch=.88-.76*t-.58*gait-.21*g.set-.45*g.knee+.39*g.absorb+.26*g.coil
          -.39*g.sweep+.23*pad+.10*idle+distal*(.52*drive.lift-.28*g.follow)+.58*pitchLag;
        yaw=.29*pad+.25*idle+.14*t*flick+.34*g.weight-.34*g.plant+.47*g.coil-.61*g.sweep
          +.32*g.press-.53*g.follow+distal*(.74*drive.turn+.67*drive.lateral);
      } else if (this.form === monkeyForm) {
        pitch = -.19 - 1.02*Math.sin(t*2.2) + .22*stride;
        yaw = .30*Math.sin(beat-2.5*t)*gait + .20*t + .16*flick;
      } else if (wolf) {
        pitch = 0.7 - 0.49 * gait - 0.48 * air - 0.23 * t + 0.15 * load;
        yaw = 0.14 * stride - 0.26 * strike;
      } else {
        pitch = 0.9 + 0.13 * t - 0.43 * gait - 0.5 * load;
        yaw = 0.19 * stride - 0.32 * strike;
      }
      yaw -= this.stride.side * gait * (croc ? 0.31 : 0.18);
      yaw -=
        (this.recoil?.x ?? 0) *
        (this.recoil?.strength ?? 0) *
        (1 - (this.recoil?.phase ?? 0)) *
        0.27;
      const anchorYaw =
        heading +
        Math.atan2(
          Math.sin(parentYaw - heading),
          Math.cos(parentYaw - heading),
        ) *
          (i ? 0.68 : 0);
      const targetYaw = anchorYaw + yaw;
      const omega = archer ? 21-11.5*t : (goat ? 23 : croc ? 13+19*Math.abs(tailWhip) : bull ? 16 : 19) * (1 - 0.42 * t);
      const damping=archer ? 1.52-.17*t : 1.7;
      if (reset) {
        state.yaw = targetYaw;
        state.pitch = pitch;
        state.yawSpeed = state.pitchSpeed = 0;
      }
      for (let j = 0; j < steps; j++) {
        const error = Math.atan2(
          Math.sin(targetYaw - state.yaw),
          Math.cos(targetYaw - state.yaw),
        );
        state.yawSpeed +=
          (omega * omega * error - damping * omega * state.yawSpeed) * h;
        state.pitchSpeed +=
          (omega * omega * (pitch - state.pitch) -
            damping * omega * state.pitchSpeed) *
          h;
        state.yaw += state.yawSpeed * h;
        state.pitch += state.pitchSpeed * h;
      }
      // Bound the bend at each vertebra, even during an abrupt about-face.
      const offset = Math.atan2(
        Math.sin(state.yaw - parentYaw),
        Math.cos(state.yaw - parentYaw),
      );
      state.yaw = parentYaw + clamp(offset, i ? -0.57 : -1.02, i ? 0.57 : 1.02);
      const bone = this.tail[i],
        bind = this.tailBind.fromArray(bone.tip);
      const length = bind.length() * this.root.scale.x;
      const clearance =
        groundY + (croc ? 0.045 + 0.09 * (1 - t) : 0.045) * this.root.scale.x;
      const maxPitch = Math.asin(clamp((y - clearance) / length, -1, 1));
      if (state.pitch > maxPitch) {
        state.pitch = maxPitch;
        state.pitchSpeed = Math.min(0, state.pitchSpeed);
      }
      const flat = Math.cos(state.pitch);
      dir.set(
        Math.sin(state.yaw) * flat,
        -Math.sin(state.pitch),
        Math.cos(state.yaw) * flat,
      );
      y += dir.y * length;
      dir.applyQuaternion(this.tailInverse.copy(frame).invert());
      bone.node.quaternion.setFromUnitVectors(bind.normalize(), dir);
      frame.multiply(bone.node.quaternion);
      parentYaw = state.yaw;
      pitchLag = state.pitch-pitch;
    }
  }
  private swordsmanPose(
    time: number,
    speed: number,
    phase: number,
    a: number,
    d: number,
    cut: number,
    load: number,
    hurt: number,
    gait?: RunPose,
  ) {
    const carry = gait?.carry ?? 0,
      brace = gait?.brace ?? 0;
    const bank = gait?.bank ?? 0;
    const travel = gait?.travelAngle ?? 0;
    // Fold at both pelvis and rib cage; the neck counter-rotates to keep the gaze downrange.
    const launch = gait?.launchPose;
    const evade = gait?.evadePose;
    const evadeWeight = evade?.weight ?? 0;
    // A backstep carries the body backward in the air. Its landing can stop
    // that velocity in one frame, while the chest continues through the slam.
    const lean = (gait?.lean ?? speed * 0.32) * (1 - evadeWeight);
    const gather = evade ? Math.sin(Math.PI * evade.phase) * evadeWeight : 0;
    const catchWeight = evade
      ? THREE.MathUtils.smoothstep(evade.phase, 0.57, 0.98) * evadeWeight
      : 0;
    const absorb = (evade?.settle ?? 0) * evadeWeight;
    const twist = evade?.lead === 0 ? -1 : 1;
    const planted = launch?.weight ?? 0,
      crouch = launch?.crouch ?? 0;
    const groundWeight = (1 - planted) * (1 - evadeWeight);
    const stride = Math.sin(phase) * speed * groundWeight;
    const skid = gait?.skid ?? 0;
    const whirl=gait?.whirl, orbit=whirl?.stance ?? 0;
    this.setWhirlwindBlade(whirl?.weight ?? 0);
    const entry=gait?.galeEntry;
    entry?.frame(time,this.root.rotation.y,whirl?.entryAge);
    if (whirl) whirl.feet.update(this.root,whirl.age,whirl.angle,whirl.direction);
    const stepAngle=whirl ? whirl.feet.phase*2*Math.PI : 0;
    const bladeBearing=whirl ? whirl.bearing+whirl.direction*(.07+.12*Math.sin(stepAngle-.9)) : 0;
    const wheel = gait?.wheel;
    const raisedHilt = wheel ? wheel.raisedHilt * (wheel.rising || wheel.passing ? 1 : .62) : 0;
    const wheelWeight = wheel?.handWeight ?? 0;
    const passing = wheel?.passing;
    const passWeight = passing ? wheel.strokeWeight : 0;
    const handSpacing = .181 + (.071 - .033*passWeight) * wheelWeight * (1 - .44 * raisedHilt);
    // The shoulder girdle rises with the overhead grip. The arm sockets
    // descend to their bind height as the hands cross the breastplate.
    for (const arm of this.arms) arm.node.position.y = body.shoulderY - body.spineY + .047 * raisedHilt;
    const bodyLoad = armArc(gait?.special) || wheel ? 0 : load;
    const slash = gait?.slash;
    const pivotWeight=(!gait?.plant && !gait?.impact && !whirl) ? slash?.pivotWeight ?? 0 : 0;
    const redirect = gait?.redirect;
    const steering = redirect ? THREE.MathUtils.smootherstep(redirect.age,0,.13) : 0;
    const bladeSide = redirect ? clamp(Math.sin(redirect.yaw+this.root.rotation.y)/.76,-1,1) : 0;
    const sweepSpeed = redirect ? redirect.velocity.x/swordSpeedLimit : 0;
    const effort = steering*Math.abs(sweepSpeed);
    if (slash) {
      slash.pose(a, cut, time);
      if (gait?.plant || gait?.impact) slash.releaseContacts();
    }
    const mobile = THREE.MathUtils.smoothstep(speed,.03,.40);
    const lowerLoad = slash ? bodyLoad * (1 - .88*mobile) : bodyLoad;
    const across = Math.sin(travel);
    const directionWeight = (!gait?.special && !whirl && !evade && !launch && !gait?.pickup && !gait?.impact)
      ? mobile * (1 - skid) * (1 - .68 * Math.abs(gait?.spin ?? 0)) : 0;
    const guarded = !!(wheel || gait?.wheelGuard);
    const sidestep = guarded ? across * across * directionWeight : 0;
    const retreat = guarded ? Math.max(0, -Math.cos(travel)) * directionWeight : 0;
    const hipLead = (guarded ? .48 : 1.07) * across * directionWeight;
    const run =
      THREE.MathUtils.smoothstep(speed, 0.1, 0.92) *
      (1 - lowerLoad) * (1 - orbit) *
      (1 - 0.82 * skid) *
      groundWeight;
    const forward = Math.max(0, Math.cos(travel));
    const drive = run * forward;
    const plantWeight = gait?.plant?.weight ?? 0;
    const hip = this.bones[0].node;
    hip.position.set(
      -0.006 - d * lowerLoad * (0.09 - 0.18 * cut),
      body.pelvisY -
        lowerLoad * (0.15 + 0.08 * brace) -
        run * 0.2 - .047 * sidestep - .025 * retreat -
        0.16 * plantWeight -
        0.1 * skid +
        0.028 * speed * Math.cos(phase * 2) * groundWeight -
        0.36 * crouch -
        0.16 * gather -
        0.085 * catchWeight -
        0.19 * absorb,
      body.pelvisZ - drive * 0.052 + 0.2 * crouch + 0.13 * gather,
    );
    hip.rotation.set(
      0.006 -
        0.17 * (launch?.drive ?? 0) -
        drive * 0.39 +
        0.32 * skid -
        0.42 * crouch +
        0.33 * gather -
        0.2 * absorb,
      -0.052 + hipLead + d * bodyLoad * (0.23 - 0.5 * cut) + twist * 0.2 * gather,
      -0.014 - d * bodyLoad * 0.08 + 0.36 * bank + 0.023 * stride,
    );
    this.spine.node.rotation.set(
      -0.028 -
        lean * Math.cos(travel) * (1 - planted) -
        0.55 * crouch -
        drive * 0.27 -
        bodyLoad * (0.34 + 0.18 * carry) * (slash ? 1-.66*mobile : 1) +
        (gait?.impact ? 0 : hurt * 0.21) +
        0.2 * gather -
        0.18 * catchWeight,
      0.074 - .90*hipLead +
        d * bodyLoad * (0.82 - 1.38 * cut) +
        stride * 0.075 -
        twist * 0.38 * gather,
      0.014 +
        0.7 * bank +
        lean * Math.sin(travel) -
        d * bodyLoad * (0.1 + 0.09 * brace),
    );
    // Keep the left shoulder open as a single wheel settles. Squaring up
    // with the hilt still across the body drives the elbows into each other.
    const leftCatch = (wheel || gait?.wheelGuard) && (d > 0 ? a > .5 : a < .5)
      ? (1 - wheelWeight) * (1 - drive) * (1 - .56 * mobile) : 0;
    hip.rotation.y += .23 * leftCatch;
    this.spine.node.rotation.y += .76 * leftCatch;
    if (slash && !wheel) {
      // Coil over the catching boot, cross the hips under the cutting edge,
      // then let the following leg collect the body's weight.
      const { coil, drive: thrust, catch: follow } = slash;
      const catchSide = slash.braceFoot ? 1 : -1;
      const transfer = catchSide * (.095*coil + .040*thrust - .085*follow);
      hip.position.x += transfer*Math.cos(travel);
      hip.position.z -= transfer*across + .08*thrust - .055*coil;
      hip.position.y -= .082*coil + .047*follow;
      hip.rotation.x += .13*coil - .17*thrust;
      const turn = d*(.30*coil - .38*thrust - .18*follow)*(1-.65*Math.abs(across)*mobile);
      hip.rotation.y += turn;
      hip.rotation.z += .65*transfer;
      this.spine.node.rotation.y -= .28*turn;
      this.spine.node.rotation.x += .12*coil - .16*thrust;
      this.spine.node.rotation.z -= 1.05*transfer;
    }
    const unwind = passing ? THREE.MathUtils.smootherstep(a,.41,.68) : 0;
    const follow = passing ? THREE.MathUtils.smootherstep(a,.67,.94) : 0;
    if (passing) {
      // Look around first, then turn the belt under the folded arms. Rise
      // off the pushing foot and drop into the new stance as the grip falls.
      const open = THREE.MathUtils.smootherstep(a,.12,.41);
      const weight = wheelWeight * passWeight;
      const load = weight * (1-open);
      const land = weight * (unwind - follow);
      const turn = d * weight;
      hip.position.y -= (.065*weight + .09*load + .034*raisedHilt + .105*land) * (1-.55*mobile);
      hip.position.x += d * (.066*load + .086*land) * (1-mobile);
      hip.position.z -= .084*land*(1-mobile);
      hip.rotation.y += turn * (-.18 + .48*open - .25*unwind);
      hip.rotation.x += .24*drive*weight - .10*load - .095*land;
      hip.rotation.z += d * (.085*load - .06*land);
      this.spine.node.rotation.y += turn * (-.26 - .23*open + 1.08*unwind - .35*follow);
      this.spine.node.rotation.x += (.68*lean*Math.cos(travel) + .19*drive)*weight
        + .075*raisedHilt - .27*land - .105*load;
      this.spine.node.rotation.z += turn*(.18*raisedHilt - .10*unwind + .06*follow);
    }
    if (wheel?.spinning && !passing) {
      // Drop over the driving leg, then open the hips ahead of the hands.
      // Lift through the crossing and sit down again on the final plant.
      const turn = d * wheelWeight;
      const open = THREE.MathUtils.smootherstep(a, .15, .44);
      const release = THREE.MathUtils.smootherstep(a, .32, .67);
      const load = wheelWeight * (1 - open);
      const catchLeg = wheelWeight * THREE.MathUtils.smootherstep(a, .59, .81);
      hip.position.y -= (.068 * wheelWeight + .10 * load + .077 * catchLeg) * (1 - .5 * mobile);
      hip.position.x += d * .084 * (load - catchLeg) * (1 - mobile);
      hip.rotation.y += turn * (-.28 + .51 * open - .16 * release);
      hip.rotation.x += .23 * drive * wheelWeight - .14 * load;
      this.spine.node.rotation.y += turn * (-.42 + .91 * release);
      this.spine.node.rotation.x += (.70 * lean * Math.cos(travel) + .16 * drive) * wheelWeight
        + .17 * wheel.reach - .16 * catchLeg;
      this.spine.node.rotation.z -= turn * .13 * wheel.reach;
    } else if (wheel && passWeight < 1) {
      // One weight transfer for each pass. Before touchdown the stance leg
      // carries the hips. Then let the rib cage keep travelling over the plant.
      const weight = wheelWeight * (1-passWeight);
      const settle = wheel.settle * (1-passWeight);
      const support = (slash?.lead ?? Number(d > 0)) ? 1 : -1;
      const shift = support * weight * (.21 * wheel.transfer - .105) * (1 - pivotWeight) * (1 - mobile);
      const wind = THREE.MathUtils.smootherstep(a, .04, .24) * (1 - wheel.transfer) * (1-passWeight);
      const turn = d * weight;
      const hips = THREE.MathUtils.smootherstep(a, .14, .45);
      const chest = THREE.MathUtils.smootherstep(a, .34, .62);
      const recover = THREE.MathUtils.smootherstep(a, .66, .95);
      hip.position.x += shift * Math.cos(travel);
      hip.position.z -= shift * across + .085 * settle - .035 * wind;
      // Load before a rising cut, then extend through the crossing. A
      // descending cut carries the weight down into the receiving leg.
      const lift = wheel.rising ? .06 * (settle - wind) : -.035 * settle;
      hip.position.y -= (.104 * weight + .08 * settle - .067 * wind - lift) * (1 - .52 * mobile);
      hip.rotation.y += turn * (-.37 + .81 * hips - .07 * recover);
      hip.rotation.z += .38 * shift;
      hip.rotation.x += .26 * drive * weight - .13 * settle;
      this.spine.node.rotation.y += wheel.chestAim + turn * (-.37 + 1.06 * chest - .32 * recover);
      this.spine.node.rotation.z += turn * (.15 * chest - .075) - .78 * shift;
      this.spine.node.rotation.x += (.72 * lean * Math.cos(travel) + .23 * drive) * weight
        + .105 * wind - .15 * settle + 1.25 * lift;
    }
    // Lower the pelvis before the planted-foot solve so the knees flex
    // while the boots stay planted. Keep the gaze up as the trunk folds.
    const lowCut = wheel?.lowCut ?? 0;
    if (lowCut) {
      hip.position.y -= .16 * lowCut;
      hip.position.z += .035 * lowCut;
      this.spine.node.rotation.x -= .20 * lowCut;
    }
    if (redirect) {
      // Carry the chest with the blade; the hips counterbalance the weight
      // over the outside boot as the hands brake and change direction.
      this.spine.node.rotation.y += steering*(.48*bladeSide*Math.abs(sweepSpeed) - d*bodyLoad*(.82-1.38*cut));
      const catchLoad = steering*redirect.braking;
      hip.rotation.z += steering*.12*sweepSpeed + .14*catchLoad;
      hip.position.y -= .055*effort + .085*Math.abs(catchLoad);
      hip.position.x += .055*catchLoad;
      this.spine.node.rotation.y -= .23*catchLoad;
    }
    this.head.node.rotation.set(
      0.021 + .10 * lowCut +
        lean * 0.48 * Math.cos(travel) +
        drive * 0.43 +
        bodyLoad * 0.2 -
        0.37 * gather +
        0.3 * crouch,
      -0.07 - .54 * leftCatch - this.spine.node.rotation.y * 0.27 - 0.025 * Math.sin(time * 1.8),
      -0.011,
    );
    if(slash && pivotWeight) {
      const support=slash.pivotFeet.support ? 1 : -1;
      const supportLoad = wheel ? slash.pivotFeet.supportLoad : 1;
      // Follow the actual loaded ankle as it travels around the pivot. At
      // the support exchange the load envelope fades out on both feet.
      const ankle = slash.pivotFeet.ankles[slash.pivotFeet.support];
      hip.position.x += pivotWeight * supportLoad * THREE.MathUtils.lerp(.062 * support, .64 * clamp(ankle.x,-.38,.38), wheelWeight);
      hip.position.z += pivotWeight * supportLoad * wheelWeight * .32 * ankle.z;
      if (wheel) {
        // At the exchange, balance between the two feet. Snapping back to
        // the root here can lock the trailing knee and pop the pelvis up.
        const free = slash.pivotFeet.ankles[1 - slash.pivotFeet.support];
        const balance = pivotWeight * wheelWeight * (1 - supportLoad) * (1 - mobile);
        hip.position.x += balance * clamp(.28 * (ankle.x + free.x), -.16, .16);
        hip.position.z += balance * clamp(.28 * (ankle.z + free.z), -.16, .16);
      }
      if (wheel?.spinWeight && !passing) {
        // Sink onto the turning leg, letting the head look around first.
        // Bank into the turn and open the shoulders as the next foot lands.
        const step = wheel.spinWeight * pivotWeight;
        const spin = step * (gait?.spin ?? 0);
        hip.position.y -= step * (.044 + .03 * supportLoad);
        hip.rotation.z += .12 * spin;
        this.spine.node.rotation.y -= .28 * spin;
        this.spine.node.rotation.z += .13 * spin;
        this.head.node.rotation.y += .48 * spin;
      }
      if (!passing) {
        hip.position.y-=.047*pivotWeight;
        const lead=(gait?.spin ?? 0)*pivotWeight*(1 + .5*raisedHilt*supportLoad);
        hip.rotation.y+=.17*lead;
        this.spine.node.rotation.y-=.25*lead;
        this.head.node.rotation.y+=.20*lead;
      }
    }
    if (passing) {
      // Spot the target before the shoulders arrive and hold the gaze there
      // through the follow-through instead of looking along the pommel.
      this.head.node.rotation.y += d * passWeight * (.91 - 1.36*unwind + .29*follow);
      this.head.node.rotation.x += .18 * (unwind-follow);
      this.head.node.rotation.z -= .12 * d * raisedHilt;
    }
    if (guarded) {
      // Steering, the open guard and a loaded pivot can all wind the trunk
      // in the same direction. Share the end of the turn with the pelvis.
      const ribs = this.spine.node.rotation;
      const excess = ribs.y - clamp(ribs.y, -.85, .85);
      ribs.y -= excess;
      hip.rotation.y += .45 * excess;
      this.head.node.rotation.y += .27 * excess;
    }
    const reachGround = gait?.landingReach ?? 0;
    const glide = (gait?.glide ?? 0) * (1 - reachGround), kick = gait?.airKick ?? 0;
    hip.rotation.x -= .24*glide + .14*kick;
    this.spine.node.rotation.x -= .19*glide;
    this.head.node.rotation.x += .27*glide;
    if(gait?.rage){
      this.spine.node.rotation.x+=.075*gait.rage;
      this.head.node.rotation.x+=.29*gait.rage;
    }
    const walk=gait?.walk;
    if(walk){
      // Transfer the weight over the planted leg. The pelvis leads the
      // advancing leg and the shoulders turn gently in opposition.
      const shift=Math.sin(phase)*walk.weight, turn=Math.cos(phase)*walk.weight;
      hip.position.x-=.043*shift;
      hip.position.y-=walk.weight*(.054+.027*Math.cos(2*phase+.35));
      hip.rotation.y-=.095*turn;
      hip.rotation.z+=.031*shift;
      this.spine.node.rotation.y+=.18*turn;
      this.spine.node.rotation.z-=.053*shift;
    }
    const pickup=gait?.pickup;
    const fitting=pickup?.dressing;
    if(pickup){
      const w=pickup.weight;
      hip.position.y-=(fitting ? .68 : .57)*w;
      hip.position.z+=.065*w;
      hip.rotation.x-=(fitting ? .36 : .55)*w;
      this.spine.node.rotation.x-=(fitting ? .61 : .82)*w;
      this.spine.node.rotation.y+=.19*w;
      this.head.node.rotation.x-=.23*w;
      if(fitting){
        const toward=fitting.holder ? -1 : 1;
        // Move the pelvis over the planted shoe before drawing the other knee up.
        hip.position.x+=toward*.09*fitting.footLift;
        this.head.node.rotation.x-=.26*fitting.footLift;
        this.spine.node.rotation.z-=toward*.16*w;
        this.spine.node.rotation.y+=toward*.19*fitting.reach*fitting.lift;
        this.head.node.rotation.y+=toward*.36*fitting.reach*fitting.lift;
      }
    }
    if (gait?.special) {
      // Open the chest under the raised blade. The pelvis starts the throw,
      // then the shoulders whip over it with the accelerating edge.
      const stroke = (a-cutStart)/(cutEnd-cutStart);
      const coil = THREE.MathUtils.smootherstep(a,0,cutStart)*(1-cut);
      const plantedWeight = 1-THREE.MathUtils.smootherstep(a,cutEnd+.05,1);
      const hipDrive = THREE.MathUtils.smootherstep(stroke,.12,.86)*plantedWeight;
      const shoulderDrive = cut*plantedWeight;
      const bend = gait.special === "backSlam" ? 1 : .70;
      hip.rotation.x += bend*(.08*coil - .43*hipDrive);
      this.spine.node.rotation.x += bend*(.13*coil - .76*shoulderDrive);
      hip.position.z += .105*hipDrive;
      hip.position.y -= .115*hipDrive;
      this.head.node.rotation.x += .18*shoulderDrive - .055*coil;
    }
    if(whirl){
      const catchLoad=.5+.5*Math.cos(stepAngle-.55);
      const overBoot=(whirl.feet.support ? 1 : -1)*Math.sin(stepAngle*.5);
      // The pelvis drives toward the load while the shoulders hang back.
      // Tilt about the tangent to the blade so either flank can counterbalance it.
      const radialX=Math.sin(bladeBearing), radialZ=-Math.cos(bladeBearing);
      const tiltAxis=new THREE.Vector3(-radialZ,0,radialX);
      const yaw=new THREE.Quaternion();
      const pelvis=new THREE.Quaternion().setFromAxisAngle(tiltAxis,.17+.09*catchLoad)
        .multiply(yaw.setFromAxisAngle(axisY,-.55*whirl.bearing+whirl.direction*(.13+.24*Math.sin(stepAngle))));
      const chest=new THREE.Quaternion().setFromAxisAngle(tiltAxis,.54+.13*catchLoad)
        .multiply(yaw.setFromAxisAngle(axisY,-bladeBearing+whirl.direction*.12*Math.sin(stepAngle-.7)));
      hip.position.x+=(radialX*.095+.085*overBoot)*orbit;
      hip.position.z+=radialZ*.095*orbit;
      hip.position.y-=(.145+.078*catchLoad)*orbit;
      hip.quaternion.slerp(pelvis,orbit);
      this.spine.node.quaternion.slerp(pelvis.invert().multiply(chest),orbit);
      this.head.node.rotation.x-=.44*orbit;
      this.head.node.rotation.y+=whirl.direction*(.15+.19*Math.sin(stepAngle+.4))*orbit;
    }
    const pistol=gait?.pistol;
    if(pistol){
      const {draw,reach,kick,seat,aim,sightPitch}=pistol;
      // Turn the left shoulder into the shot regardless of which guard
      // the sword was in. Look down the sights independently of the chest.
      const chest=this.spine.node, head=this.head.node;
      hip.rotation.y=THREE.MathUtils.lerp(hip.rotation.y+.11*draw,-.32,reach);
      chest.rotation.y=THREE.MathUtils.lerp(chest.rotation.y+.18*draw,-.55,reach)+.13*kick;
      chest.rotation.x=THREE.MathUtils.lerp(chest.rotation.x,-.15,reach)+.10*kick-.09*seat;
      chest.rotation.z=THREE.MathUtils.lerp(chest.rotation.z,-.045,reach);
      head.rotation.y+=.25*seat;
      head.rotation.x-=.30*seat;
      const gaze=new THREE.Quaternion().setFromEuler(
        new THREE.Euler(sightPitch,aim-this.root.rotation.y,.22,"YXZ"));
      head.quaternion.slerp(hip.quaternion.clone().multiply(chest.quaternion).invert().multiply(gaze),reach);
    }
    const cast = gait?.bombCast;
    if (cast) {
      hip.position.x += .064*(cast.draw-cast.reach);
      hip.position.y -= .051*cast.draw;
      hip.rotation.z += .13*(cast.draw-cast.reach);
      hip.rotation.y += .14*cast.draw - .19*cast.reach;
      this.spine.node.rotation.y += .34*cast.draw - .41*cast.reach;
      this.spine.node.rotation.x -= .17*cast.reach;
    }
    const impact = gait?.impact;
    if (impact) {
      const { x, z, recoil, catch: braceStep } = impact;
      hip.position.x += x * (0.11 * recoil - 0.045 * braceStep);
      hip.position.z += z * (0.12 * recoil - 0.045 * braceStep);
      hip.position.y -= 0.065 * recoil + 0.14 * braceStep;
      hip.rotation.x += z * (0.18 * recoil - 0.1 * braceStep);
      hip.rotation.z -= x * (0.18 * recoil - 0.1 * braceStep);
      this.spine.node.rotation.x += z * (0.41 * recoil - 0.22 * braceStep);
      this.spine.node.rotation.z -= x * (0.43 * recoil - 0.24 * braceStep);
      this.spine.node.rotation.y -= 0.22 * x * recoil;
      this.head.node.rotation.x += z * 0.18 * recoil;
      this.head.node.rotation.z -= x * 0.2 * recoil;
      if (impact.steps) {
        const step=impact.steps;
        const rock=(step.foot ? -1 : 1)*step.lift*step.weight;
        hip.position.x+=.061*rock;
        hip.position.y-=.075*step.weight*(1-step.lift);
        this.spine.node.rotation.z+=.15*rock;
        this.spine.node.rotation.y-=.17*rock;
      }
    }
    if (entry) {
      entry.point(entry.pelvis,hip.position);
      entry.rotation(entry.hips,hip.quaternion);
      entry.rotation(entry.chest,this.spine.node.quaternion);
      entry.rotation(entry.head,this.head.node.quaternion);
    }
    const feet = walk?.feet ?? this.thighs.map((_, i) =>
      runningFoot(phase / (Math.PI * 2) + i * 0.5, speed),
    );
    // Stride displacement follows travel, but the two leg lanes and boot
    // headings belong to the pelvis. A reverse step never swaps left/right.
    const trackYaw = guarded ? .68 * hip.rotation.y + .18 * across * directionWeight : hipLead;
    const lateral = axisX.clone().applyQuaternion(hip.quaternion).setY(0).normalize();
    const soleYaws = feet.map((_,i) => {
      const pivot = slash ? d*(i === slash.braceFoot ? .24 : .35)*(slash.coil-slash.drive) : 0;
      return trackYaw - (i ? 1 : -1)*(.12*(1-run) + .12*sidestep) + pivot;
    });
    // Solve each leg against its own ground contact; in flight both knees
    // may fold. The lead and trailing feet pass under the body's midline.
    const ankleTargets = this.thighs.map((thigh, i) => {
      const sign = i === 0 ? -1 : 1;
      const reach = feet[i].reach * (gait?.strideScale ?? 1);
      // Gather the trailing heel underneath rather than kicking it high
      // behind the body on the return half of a shuffle or backward step.
      const gather = Math.max(sidestep, retreat);
      const lift = feet[i].lift * (1 - .50 * gather);
      feet[i].pitch *= 1 - .58 * sidestep - 1.22 * retreat;
      const plant = (slash ? 0 : bodyLoad) * (0.07 + 0.08 * brace + 0.1 * carry);
      const track = THREE.MathUtils.lerp(
        0.202,
        0.056,
        THREE.MathUtils.smoothstep(speed, 0, 0.68) * (1 - lowerLoad),
      ) + .16 * sidestep + .065 * retreat;
      const target = walk ? new THREE.Vector3(walk.feet[i].side,body.ankleY+lift,-reach) : new THREE.Vector3(
        sign * (track + (slash ? 0 : bodyLoad) * (0.055 + 0.07 * brace)) * Math.cos(trackYaw) -
          Math.sin(travel) * reach,
        body.ankleY + lift,
        -0.014 - sign * track * Math.sin(trackYaw) -
          sign * 0.041 * (1 - run) -
          Math.cos(travel) * reach +
          sign * d * plant,
      );
      if(whirl){
        target.lerp(whirl.feet.ankles[i],orbit);
      }
      const air = gait?.air ?? 0;
      if (launch?.pushFoot !== undefined) {
        const pushing = i === launch.pushFoot;
        const knee = launch.drive ?? 0;
        const contact = pushing ? (launch.contactWeight ?? 0) : 0;
        const bound = new THREE.Vector3(
          sign * 0.13,
          body.ankleY + (pushing ? 0.17 : 0.41) * knee,
          pushing ? 0.34 * knee : -0.4 * knee,
        );
        if (contact)
          bound.lerp(
            new THREE.Vector3(launch.contactX, body.ankleY, launch.contactZ),
            contact,
          );
        // Lower the leading heel into its first stance while the other leg
        // stays gathered. The hips transfer weight only after contact.
        const boundWeight = planted * (1 - reachGround);
        target.lerp(bound, boundWeight);
        feet[i].pitch = THREE.MathUtils.lerp(
          feet[i].pitch,
          pushing ? -0.65 * knee * (1 - contact) : 0.14 * knee,
          boundWeight,
        );
      }
      if (evade) {
        // Fold the front knee toward the chest. The other boot sweeps behind
        // the hips, then reaches down to catch the backward landing first.
        const front = i === evade.lead;
        const tuck = Math.sin(Math.PI * evade.phase);
        const reach = THREE.MathUtils.smootherstep(evade.phase, 0.46, 0.92);
        const bound = new THREE.Vector3(
          sign * (front ? 0.13 : 0.2),
          body.ankleY +
            (front ? 0.49 : 0.29) * tuck +
            (front ? 0.1 : 0) * reach * (1 - evade.settle),
          front ? -0.43 * tuck - 0.23 * reach : 0.38 * tuck + 0.35 * reach,
        );
        target.lerp(bound, evadeWeight);
        feet[i].pitch = THREE.MathUtils.lerp(
          feet[i].pitch,
          front ? 0.39 * tuck : -0.75 * tuck + 0.12 * reach,
          evadeWeight,
        );
      } else if (launch?.pushFoot === undefined) {
        target.y += Math.abs(air) * (i === 0 ? 0.32 : 0.19);
        target.z += air * (i === 0 ? -0.26 : 0.28);
        feet[i].pitch -= Math.abs(air) * 0.46;
      }
      const trailing = launch?.pushFoot !== undefined ? i === launch.pushFoot : i !== evade?.lead;
      target.y += (i===0 ? .19 : .06)*kick + (trailing ? .19 : .12)*glide;
      target.z += (i===0 ? -.23 : .20)*kick + (trailing ? .32 : .04)*glide;
      feet[i].pitch -= (trailing ? .44 : .16)*glide;
      if (gait?.special || cast) {
        const aloft = Math.min(1,Math.abs(air)*3)*(1-reachGround);
        const free = aloft*(1-(i === launch?.pushFoot ? launch?.contactWeight ?? 0 : 0));
        if (gait?.special) {
          const lead = launch?.pushFoot !== undefined || evade ? !trailing : i === Number(d > 0);
          const gatherBlade = load*(1-cut), dropBlade = load*cut;
          target.z += free*((lead ? -.20 : .16)*gatherBlade + (lead ? -.09 : .20)*dropBlade);
          target.y += free*((lead ? .18 : .10)*gatherBlade + (lead ? -.06 : .15)*dropBlade);
          feet[i].pitch += free*(lead ? .26 : -.32)*(gatherBlade+.7*dropBlade);
        } else if (cast) {
          const release = cast.reach-cast.draw;
          target.z += sign*.17*release*free;
          target.y += free*.12*(i ? cast.draw : cast.reach);
          feet[i].pitch -= free*.24*(i ? cast.draw : cast.reach);
        }
      }
      const spin = gait?.spin ?? 0;
      if (spin && !pivotWeight) {
        const crossing = i === (spin > 0 ? 0 : 1);
        target.y += (crossing ? 0.21 : 0.025) * Math.abs(spin);
        target.z += (crossing ? -0.18 : 0.11) * Math.abs(spin);
        feet[i].pitch -= (crossing ? 0.35 : 0.58) * Math.abs(spin);
      }
      if (redirect) {
        const catchLoad = steering*redirect.braking;
        const loaded = Math.max(0,sign*catchLoad);
        target.x += sign*.064*effort;
        target.x += sign*.09*loaded;
        target.z += sign*(.09*steering*sweepSpeed + .105*catchLoad);
        feet[i].pitch -= .15*Math.max(0,-sign*catchLoad);
      }
      if(fitting?.footLift && i===fitting.holder){
        target.x-=sign*.095*fitting.footLift;
        target.y+=.42*fitting.footLift;
        target.z-=.30*fitting.footLift;
        feet[i].pitch+=.30*fitting.footLift*(1-fitting.press);
      }
      if (slash && !impact)
        slash.place(i, this.root, target, feet[i], soleYaws[i], phase, speed, a, cut, travel, !gait?.plant, wheelWeight, trackYaw);
      if (slash && pivotWeight) target.lerp(slash.pivotFeet.ankles[i],pivotWeight);
      if (guarded && !gait?.plant) {
        // A contact from before a turn may now be under the other thigh.
        // Guide it around the standing leg before solving knee extension.
        const lane = sign * (target.dot(lateral) - hip.position.dot(lateral));
        const width = clamp(lane, .055 + .04 * gather, .46 - .055 * sidestep);
        target.addScaledVector(lateral, sign * (width - lane));
      }
      const pivot = gait?.plant;
      if (pivot && pivot.foot === i) {
        target.x = THREE.MathUtils.lerp(target.x, pivot.x, pivot.weight);
        target.z = THREE.MathUtils.lerp(target.z, pivot.z, pivot.weight);
        target.y = THREE.MathUtils.lerp(target.y, body.ankleY, pivot.weight);
        feet[i].pitch *= 1 - pivot.weight;
      } else if (pivot) {
        target.x += sign * 0.15 * skid;
        target.y = THREE.MathUtils.lerp(
          target.y + 0.14 * pivot.weight,
          body.ankleY + 0.025,
          skid,
        );
        feet[i].pitch *= 1 - skid;
        target.z += -0.16 * pivot.weight + 0.44 * skid;
      }
      if (impact?.grounded && impact.steps) {
        const step=impact.steps;
        target.lerp(step.ankles[i],step.weight);
        feet[i].pitch=THREE.MathUtils.lerp(feet[i].pitch,step.foot===i ? -.29*step.lift : 0,step.weight);
      } else if (impact?.grounded) {
        if (i === impact.foot) {
          target.x += impact.x * 0.4 * impact.catch;
          target.z += impact.z * 0.4 * impact.catch;
          target.y += 0.21 * impact.lift;
          feet[i].pitch -= 0.32 * impact.lift;
        } else {
          const grip = impact.recoil * (1 - 0.7 * impact.catch);
          target.x = THREE.MathUtils.lerp(
            target.x,
            clamp(impact.supportX, -0.48, 0.48),
            grip,
          );
          target.z = THREE.MathUtils.lerp(
            target.z,
            clamp(impact.supportZ, -0.54, 0.54),
            grip,
          );
          target.y = THREE.MathUtils.lerp(target.y, body.ankleY, grip);
        }
      }
      if (entry) entry.point(entry.ankles[i],target);
      if (whirl && whirl.supportFoot===i && whirl.entryAge<.20) {
        const anchor=this.root.worldToLocal(whirl.plant.clone());
        const grounded=1-THREE.MathUtils.smoothstep(anchor.y-body.ankleY,.025,.12);
        const reach=1-THREE.MathUtils.smoothstep(target.distanceTo(anchor),.14,.38);
        target.lerp(anchor,grounded*reach*(1-THREE.MathUtils.smoothstep(whirl.entryAge,.05,.20)));
      }
      const socket = thigh.node.position
        .clone()
        .applyQuaternion(hip.quaternion);
      let x = target.x - hip.position.x - socket.x,
        z = target.z - hip.position.z - socket.z;
      // Pull a trailing leg into its recovery step before a stale contact
      // can force the pelvis down to the level of the knee.
      const span = Math.hypot(x, z);
      if (guarded && !gait?.plant && span > .54) {
        const scale = (.54 + .12 * Math.tanh((span - .54) / .12)) / span;
        target.x += x * (scale - 1);
        target.z += z * (scale - 1);
        x *= scale;
        z *= scale;
      }
      const extension = body.thigh + body.shin - 0.0007;
      const vertical = Math.sqrt(
        Math.max(0, extension * extension - x * x - z * z),
      );
      hip.position.y = Math.min(hip.position.y, target.y + vertical - socket.y);
      return target;
    });
    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? -1 : 1,
        target = ankleTargets[i];
      target.sub(hip.position).applyQuaternion(hip.quaternion.clone().invert());
      const kneePole=new THREE.Vector3(sign * (0.22 - 0.205 * run), 0, -1);
      if (guarded) kneePole.applyAxisAngle(axisY, trackYaw - hip.rotation.y);
      if (entry) entry.point(entry.kneePoles[i],kneePole);
      solveLimb(
        this.thighs[i],
        this.shins[i],
        this.feet[i].node.position,
        target,
        kneePole,
      );
      const sole = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(feet[i].pitch, soleYaws[i], 0, "YXZ"),
      );
      if (slash && pivotWeight) sole.slerp(slash.pivotFeet.soles[i],pivotWeight);
      if (whirl) sole.slerp(whirl.feet.soles[i],orbit);
      if (entry) entry.rotation(entry.soles[i],sole);
      this.feet[i].node.quaternion
        .copy(hip.quaternion)
        .multiply(this.thighs[i].node.quaternion)
        .multiply(this.shins[i].node.quaternion)
        .invert()
        .multiply(sole);
    }
    // Carry the point above the outside shoulder. The hilt sits in front
    // of the sternum so neither wrist folds back into its forearm.
    const blade = new THREE.Vector3(
      0.48 + drive * .015 + .013 * stride,
      0.80 - drive * .08 + .012 * Math.abs(stride),
      0.32 + drive * .04 - .015 * stride,
    );
    const rightYaw = Math.atan2(blade.x, -blade.z);
    const rightPitch = Math.atan2(blade.y, Math.hypot(blade.x, blade.z));
    // The crossed grip catches the blade outside the left hip. Keep the
    // point out on that flank while the runner's stride continues beneath it.
    const {yaw:leftYaw,pitch:leftPitch}=leftBladeGuard;
    gait?.bladeTurn?.rightGuard.set(rightYaw,rightPitch);
    // A completed cut parks the blade on the far side. That guard is the
    // starting pose for the return cut, even after movement or a long pause.
    const wind = THREE.MathUtils.smootherstep(a, 0, cutStart);
    // On a slam the weight stays on the tip briefly before the hands haul it free.
    const liftOff = gait?.special ? cutEnd + .16 * (1 - cutEnd) : cutEnd;
    const settle = THREE.MathUtils.smootherstep(a, liftOff, 1);
    const engagement = wind * (1 - settle);
    const guardSide = THREE.MathUtils.lerp(d*(1-2*settle),bladeSide,steering);
    // One continuous arc: coil beyond the shoulder, accelerate through
    // contact, then let the tip overshoot before settling in the far guard.
    const drivePhase = slashDrivePhase(a);
    const sweep = THREE.MathUtils.lerp(THREE.MathUtils.smootherstep(a, slashArc.start, slashArc.end),
      THREE.MathUtils.smootherstep(drivePhase, 0, 1), .20);
    const coil = Math.sin(Math.PI * wind);
    const overshoot = Math.sin(Math.PI * settle);
    const rightGuard=d>0 ? 1-sweep : sweep;
    const carryYaw=THREE.MathUtils.lerp(leftYaw,rightYaw,rightGuard);
    const attackYaw=d*Math.atan2(.61-drive*.34+.032*stride,-(.72+drive*.26-.027*stride))*(1-2*sweep);
    const onArc=THREE.MathUtils.smootherstep(a,0,cutStart)*(1-THREE.MathUtils.smootherstep(a,cutEnd,1));
    const followTravel = gait?.special ? .24 : .36+.12*carry;
    const yaw = THREE.MathUtils.lerp(carryYaw,attackYaw,onArc)+d*(.24*coil-followTravel*overshoot);
    const restPitch = THREE.MathUtils.lerp(leftPitch,rightPitch,rightGuard);

    const attackPitch = Math.atan(
      0.53 + 0.21 * carry - (0.85 + 0.39 * carry) * cut + 0.08 * brace,
    );
    const pitch = THREE.MathUtils.lerp(restPitch, attackPitch, engagement);
    blade.set(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      -Math.cos(yaw) * Math.cos(pitch),
    );
    if (wheel) {
      wheel.blade(blade, d, rightYaw, rightPitch);
      if (blade.y < 0) {
        // Budget the same vertical drop for the long graft. The point can
        // hang below the pommel without burying the extra length in the dirt.
        const slope = blade.y * greatsword.tip / this.bladeTip.position.y;
        const flat = Math.sqrt((1 - slope * slope) / (1 - blade.y * blade.y));
        blade.set(blade.x * flat, slope, blade.z * flat);
      }
    }
    const special = gait?.special;
    const armAim = special === "backSlam" ? gait?.armAim ?? 0 : 0;
    const lift = special === "backSlam" ? wind ** 1.45 : wind;
    const moveWeight = lift * (1 - settle);
    const overhead = launch?.overhead ?? 0;
    // Carry the slab back over the crown. Its weight trails the hands on ascent.
    blade.lerp(new THREE.Vector3(d * 0.1, 0.82, 0.56), overhead).normalize();
    if (evade)
      blade
        .lerp(new THREE.Vector3(guardSide * 0.68, 0.59, -0.43), evadeWeight)
        .normalize();
    if (special) {
      const elevation = 1.78 - 2.52 * cut;
      const path = new THREE.Vector3(
        Math.sin(armAim)*Math.cos(elevation),
        Math.sin(elevation),
        -Math.cos(armAim)*Math.cos(elevation),
      );
      blade.lerp(path, moveWeight).normalize();
    }
    if(whirl){
      const pitch=-.09+.12*Math.sin(stepAngle-.8);
      blade.lerp(new THREE.Vector3(Math.sin(bladeBearing),pitch,-Math.cos(bladeBearing)).normalize(),orbit).normalize();
    }
    if(cast)blade.lerp(new THREE.Vector3(d*.68,.54,.48).normalize(),Math.max(cast.draw,cast.reach)).normalize();
    if(pistol)blade.lerp(new THREE.Vector3(.78,.51,.36).normalize(),pistol.reach).normalize();
    const guard=impact?.guard;
    if (guard) {
      blade.lerp(new THREE.Vector3(guardSide*.80,.46,-.31).normalize(),guard.weight);
      blade.lerp(guard.blade,guard.entry).normalize();
    }
    const dock=pickup?.fitPoint, dockWeight=dock ? pickup!.weight : 0;
    if(pickup && !dock)blade.lerp(new THREE.Vector3(.48,.81,.32),pickup.weight).normalize();
    const fitGem = pickup?.fitGem ?? 0;
    if (fitGem) blade.lerp(new THREE.Vector3(-.46,.81,-.36).normalize(),fitGem).normalize();
    if(fitting)blade.lerp(new THREE.Vector3(.83,.56,-.08).normalize(),fitting.engage).normalize();
    if(fitting?.parkSword){
      const slope=(groundY-.025-gloveSwordHilt.y)/this.bladeTip.position.y;
      const planted=new THREE.Vector3(.86,0,.33).setLength(Math.sqrt(1-slope*slope));
      planted.y=slope;
      blade.lerp(planted,fitting.parkSword).normalize();
    }
    const dockRotation=dock && this.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(dock.rotation);
    if(dockRotation)blade.lerp(new THREE.Vector3(0,1,0).applyQuaternion(dockRotation),dockWeight).normalize();
    // Resolve the entire orientation before placing either hand. This carries
    // the blade's roll as well as its tip through the change of attack.
    const orbitBasis = whirl ? bladeFrame(blade,orbit,0,0) : undefined;
    if (orbitBasis && entry) {
      entry.rotation(entry.sword,orbitBasis);
      blade.set(0,1,0).applyQuaternion(orbitBasis);
    }
    redirect?.pose(blade,this.root.rotation.y);
    gait?.bladeTurn?.apply(blade, this.root.rotation.y, redirect ? swordSpeedLimit : strokeSpeedLimit(wheel?.impactPulse ?? strikePulse(drivePhase)));
    const torso = hip.quaternion.clone().multiply(this.spine.node.quaternion);
    const inChest = torso.clone().invert();
    const bladeInChest = blade.clone().applyQuaternion(inChest);
    const grasp = wheel ? wheel.reach : THREE.MathUtils.smootherstep(load, 0.02, 0.63);
    const leftGuard = (1-guardSide)*.5;
    const wrist = new THREE.Vector3(
      .137 - .295*leftGuard + .009*stride,
      body.shoulderY - body.spineY - .14 - .003*leftGuard + .009*Math.sin(phase)*speed,
      -.345 + .035*leftGuard - .012*stride,
    );
    // During a sprint the chest pitches almost horizontal. Carry the hilt
    // below and ahead of the shoulder so the folded arm clears the backplate.
    const sprintCarry = drive * (1 - (gait?.impact?.recoil ?? 0));
    if (sprintCarry > 0) {
      const runningGrip = new THREE.Vector3(
        -.028 - .303*leftGuard, -.20 - .075*leftGuard + .01*Math.cos(phase),
        -.34 + .244*leftGuard - .012*stride,
      ).applyQuaternion(inChest).add(this.arms[1].node.position);
      wrist.lerp(runningGrip, sprintCarry);
    }
    wrist.lerp(
      new THREE.Vector3(
        0.012 + d * (0.138 - 0.235 * cut),
        0.24 + 0.074 * (1 - cut),
        -0.278 - 0.094 * cut,
      ),
      grasp,
    );
    wrist.z -= .035 * leftCatch;
    wheel?.poseGrip(wrist, bladeInChest, handSpacing, d);
    if (redirect) {
      const catchGrip = new THREE.Vector3(.17*bladeInChest.x,-.20+.06*bladeInChest.y,-.32);
      catchGrip.addScaledVector(this.arms[0].node.position,.5).addScaledVector(this.arms[1].node.position,.5);
      wrist.lerp(catchGrip,steering);
    }
    wrist.lerp(new THREE.Vector3(0.034, 0.947, -0.115), overhead);
    if (evade)
      wrist.lerp(
        new THREE.Vector3(-guardSide * 0.09, 0.41, -0.32),
        evadeWeight,
      );
    if (special)
      wrist.lerp(
        new THREE.Vector3(0.005, 0.947 - 0.827 * cut, -0.16 - 0.23 * cut),
        moveWeight,
      );
    if (guard) {
      wrist.lerp(new THREE.Vector3(.07,.32,-.30),guard.weight).lerp(guard.grip,guard.entry);
    }
    if(slash && !whirl && !special && !guard && !pickup){
      // Clear the breastplate with both fists before solving either arm.
      const supportX=wrist.x-handSpacing*bladeInChest.x;
      const leadFront=-.27+.14*THREE.MathUtils.smoothstep(Math.abs(wrist.x),.08,.26);
      const supportFront=-.27+.14*THREE.MathUtils.smoothstep(Math.abs(supportX),.08,.26);
      const limit=Math.min(leadFront,supportFront+handSpacing*bladeInChest.z);
      wrist.z+=Math.min(0,limit-wrist.z)*Math.max(engagement,steering);
    }
    const leftReach=this.arms[0].node.position.clone().addScaledVector(bladeInChest,handSpacing);
    const reach=body.upperArm+body.gripBelowElbow-THREE.MathUtils.lerp(.018,.006,orbit);
    if(whirl){
      // The two reach spheres intersect in a circle. Its outer edge lets both
      // arms carry the hilt at length, including when the left shoulder leads.
      const shoulders=this.arms[1].node.position.clone().sub(leftReach);
      const center=leftReach.clone().addScaledVector(shoulders,.5);
      const armLength=reach-.002-.006*(.5+.5*Math.cos(stepAngle));
      const radius=Math.sqrt(armLength*armLength-.25*shoulders.lengthSq());
      shoulders.normalize();
      // Reach forward from the reclining chest even while the incoming edge
      // is still over the shoulder. The hilt then travels outside the armor.
      const outward=new THREE.Vector3(0,-.78-.09*Math.cos(stepAngle-.55),-1);
      outward.addScaledVector(shoulders,-outward.dot(shoulders)).setLength(radius);
      wrist.lerp(center.add(outward),orbit);
    }
    if (fitGem) wrist.lerp(new THREE.Vector3(.095,.12,-.21),fitGem);
    if(dock)wrist.lerp(this.spine.node.worldToLocal(dock.grip.clone()),dockWeight);
    if (entry) entry.point(entry.grip,wrist);
    // In a two-hand grip the hilt has to sit inside both arm reach spheres.
    for (let i = 0; i < 3; i++) {
      const supportDelta = wrist.clone().sub(leftReach);
      if (supportDelta.length() > reach)
        wrist.copy(supportDelta.setLength(reach).add(leftReach));
      const leadDelta = wrist.clone().sub(this.arms[1].node.position);
      if (leadDelta.length() > reach)
        wrist.copy(leadDelta.setLength(reach).add(this.arms[1].node.position));
    }
    // Carry the sword low and outside the extended pistol arm.
    if(pistol)wrist.lerp(new THREE.Vector3(.19,-.35,-.19).applyQuaternion(inChest)
      .add(this.arms[1].node.position),pistol.reach);
    const lowWheel = wheel && blade.y < 0;
    if ((special && a >= cutStart) || lowWheel) {
      const handHeight =
        this.root.position.y +
        hip.position.y +
        this.spine.node.position.clone().applyQuaternion(hip.quaternion).y +
        wrist.clone().applyQuaternion(torso).y;
      const floorSlope = clamp(
        (groundY + (lowWheel ? .12 : 0) - handHeight) / this.bladeTip.position.y,
        -1,
        0,
      );
      // Lift from the actual contact angle. Blending the opposite guards alone
      // can rotate through the floor and pin the blade until the last frame.
      const liftingFromSlam = special && settle > 0;
      let liftSlope = liftingFromSlam
        ? Math.sin(THREE.MathUtils.lerp(Math.asin(floorSlope), restPitch, settle))
        : floorSlope;
      if (lowWheel) {
        // Ease into the clearance limit so the sweep tangent (and wrist
        // roll) stays continuous when a low pass skims the ground.
        const margin = .18 / this.bladeTip.position.y;
        const overlap = Math.max(0, margin - Math.abs(blade.y - floorSlope));
        liftSlope = Math.max(blade.y, floorSlope) + overlap * overlap / (4 * margin);
      }
      if (blade.y < liftSlope || liftingFromSlam) {
        const flat = Math.hypot(blade.x, blade.z) || 1;
        const span = Math.sqrt(1 - liftSlope * liftSlope);
        blade.set((blade.x * span) / flat, liftSlope, (blade.z * span) / flat);
        bladeInChest.copy(blade).applyQuaternion(inChest);
      }
    }
    const swordBasis = orbitBasis ?? bladeFrame(blade,0,Math.max(overhead,special ? moveWeight : 0),armAim);
    if(dockRotation)swordBasis.slerp(dockRotation,dockWeight);
    if (entry && !whirl) entry.rotation(entry.sword,swordBasis);
    const hand = this.weapon!.node.position;
    const rightElbow = new THREE.Vector3(0.42, -0.94, 0.16).lerp(
      new THREE.Vector3(1, -0.38, 0.44),
      grasp,
    );
    if (sprintCarry > 0)
      rightElbow.lerp(new THREE.Vector3(.27,-1,.44).applyQuaternion(inChest), sprintCarry);
    const leftElbow = new THREE.Vector3(-1, -.39, .3);
    if (leftCatch) rightElbow.lerp(new THREE.Vector3(.75, -.55, -.8), leftCatch);
    if (wheel) {
      // The outside arm folds first. Both elbows stay on their own side of
      // the sternum while the lower hand rolls into the next pass.
      const spread = .80 + .16 * raisedHilt;
      rightElbow.lerp(new THREE.Vector3(spread, -.65 + 1.08 * raisedHilt, .24 - .4 * wheel.settle), wheelWeight);
      leftElbow.lerp(new THREE.Vector3(-spread, -.69 + 1.19 * raisedHilt, .23 - .28 * wheel.settle), wheelWeight);
      if (passing) {
        // The pommel elbow draws into the ribs as the sword arm opens.
        // Then the sword elbow folds across the chest to check the swing.
        rightElbow.lerp(new THREE.Vector3(.73, -.82 + .94*raisedHilt, .23 - .61*unwind),passWeight);
        leftElbow.lerp(new THREE.Vector3(-.84, -.96 + 1.18*raisedHilt, .31 + .28*unwind),passWeight);
      }
    }
    if (whirl) rightElbow.lerp(new THREE.Vector3(.72,-.65,.18),orbit);
    if(fitting && (fitting.engage>0 || fitting.parkSword>0)){
      const h=fitting.holder, free=1-h, sign=h ? 1 : -1, weapon=this.weapon!.node;
      const rest=fitting.kind==="gale-gloves" ? gloveSwordHilt : undefined;
      // Present the sword arm across the chest. Both palms meet at the hilt
      // between cuffs, so the next fetching hand can leave it behind.
      const grip=wrist.clone().lerp(v([sign*.055*fitting.reach,.16,-.31]),fitting.engage);
      if(rest)grip.lerp(this.spine.node.worldToLocal(this.root.localToWorld(rest.clone())),
        fitting.parkSword*(1-fitting.engage));
      solveLimb(this.arms[h],this.forearms[h],hand,grip,v([sign*.62,-.76,.12]));
      const contact=fitting.grip.clone();
      if(fitting.kind==="gale-gloves")contact.y-=.24*(1-fitting.press);
      if(fitting.kind==="feathered-moccasins")contact.z-=.15*(1-fitting.press);
      fitting.mount.localToWorld(contact);
      this.spine.node.worldToLocal(contact);
      const sweep=Math.sin(Math.PI*fitting.lift);
      if(fitting.kind==="feather-cloak"){
        contact.x-=.21*sweep;
        contact.y+=.31*sweep;
        contact.z-=.15*(1-fitting.press);
      } else if(fitting.kind==="cinder-bombs" || fitting.kind==="wheellock"){
        contact.x-=.10*sweep;
        contact.y+=.10*(1-fitting.press);
      }
      const destination=this.spine.node.worldToLocal(fitting.target.clone()).lerp(contact,fitting.lift);
      destination.z-=.10*sweep;
      const support=grip.clone().addScaledVector(bladeInChest,-.181*(1-fitting.engage))
        .lerp(destination,fitting.reach);
      solveLimb(this.arms[free],this.forearms[free],hand,support,v([-sign*.83,-.58,.15]));
      if(rest){
        // Bury the point beside the fighter so both hands are free for the gauntlets.
        if(!this.swordRest){this.swordRest=new THREE.Group();this.root.add(this.swordRest);}
        this.swordRest.position.copy(this.root.worldToLocal(this.palmAt(h,new THREE.Vector3())))
          .lerp(rest,fitting.parkSword).sub(hand);
        if(weapon.parent!==this.swordRest)this.swordRest.add(weapon);
        weapon.quaternion.copy(swordBasis);
        return;
      }
      if(weapon.parent!==this.forearms[h].node)this.forearms[h].node.add(weapon);
      const native=torso.multiply(this.arms[h].node.quaternion).multiply(this.forearms[h].node.quaternion);
      weapon.quaternion.copy(native.invert().multiply(swordBasis));
      return;
    }
    this.restoreSwordHand();
    const guardWeight=(1-.50*leftCatch)*(1-.28*engagement)*(1-.87*wheelWeight)*(1-overhead)*(1-evadeWeight)*(1-orbit)*
      (1-(guard?.weight??0))*(1-(pickup?.weight??0))*(1-Math.max(cast?.draw??0,cast?.reach??0,pistol?.draw??0));
    for(const swivel of this.swivels)swivel.opening=THREE.MathUtils.lerp(Math.PI,.85,Math.max(engagement,steering));
    solveLimb(this.arms[1], this.forearms[1], hand, wrist, rightElbow,bladeInChest,guardWeight,
      entry ? p=>entry.point(entry.elbow,p) : undefined,this.swivels[1]);
    const support = wrist.clone().addScaledVector(bladeInChest, -handSpacing);
    if(pistol){
      const {draw,reach,kick,aim,sightPitch,sightHeight}=pistol;
      const handAtBelt=this.spine.node.worldToLocal(pistol.grip.clone());
      // Solve the grip in the aiming frame. The leading eye is just behind
      // the sights, with a little elbow flex left to absorb the recoil.
      const shoulder=this.arms[0].node.position;
      const yaw=aim-this.root.rotation.y;
      const eye=new THREE.Vector3(-.034,.128,-.067).applyQuaternion(this.head.node.quaternion)
        .add(this.head.node.position).sub(shoulder).applyQuaternion(torso).applyAxisAngle(axisY,-yaw);
      const span=this.forearms[0].node.position.length()+hand.length()-.0025;
      const across=clamp(eye.x,-.05,.20);
      const rise=clamp(eye.y-sightHeight+(span+eye.z)*Math.tan(sightPitch),-.025,.045);
      const forward=Math.sqrt(span*span-across*across-rise*rise);
      const line=new THREE.Vector3(across,rise+.12*kick,-forward+.075*kick)
        .applyAxisAngle(axisY,yaw).applyQuaternion(inChest).add(shoulder);
      handAtBelt.lerp(line,reach);
      handAtBelt.x-=.12*Math.sin(Math.PI*reach);
      support.lerp(handAtBelt,draw);
      leftElbow.lerp(new THREE.Vector3(-.56,-1,.12),draw);
    }
    if(pickup && !dock)support.lerp(this.spine.node.worldToLocal(pickup.target.clone()),pickup.weight);
    if(cast){
      // The left palm comes off the grip, scoops at the belt and opens downrange.
      support.lerp(new THREE.Vector3(-.25,-.11,-.08),cast.draw);
      const reach=new THREE.Vector3(-.14+.52*Math.sin(cast.aim),.06,-.58*Math.cos(cast.aim))
        .applyQuaternion(inChest).add(this.arms[0].node.position);
      support.lerp(reach,cast.reach);
    }
    if(fitGem) {
      const socket=amethystSeat.clone().applyQuaternion(swordBasis).applyQuaternion(inChest).add(wrist);
      support.lerp(socket,fitGem);
    }
    solveLimb(
      this.arms[0],
      this.forearms[0],
      hand,
      support,
      leftElbow,
      bladeInChest,guardWeight,entry ? p=>entry.point(entry.supportElbow,p) : undefined,this.swivels[0],
    );
    const native = torso
      .multiply(this.arms[1].node.quaternion)
      .multiply(this.forearms[1].node.quaternion);
    const weapon = this.weapon!.node;
    weapon.quaternion.copy(native.invert().multiply(swordBasis));
    wheel?.alignEdge(weapon, swordBasis, blade, this.bladeTip.position.y, d, time);
  }
  dispose() {
    if (this.gone) return;
    this.gone = true;
    this.injuries?.dispose();
    this.cloth?.dispose();
    this.hair?.mantleDepth.dispose();
    this.hairMaterial?.dispose();
    for (const material of this.ownedMaterials) material.dispose();
    this.wounds.dispose();
    this.pointCaster?.bones[0].node.geometry.dispose();
    for (const bone of this.bones) {
      release(bone.geometryKey);
      bone.node.removeFromParent();
    }
    this.root.removeFromParent();
  }
}

type Fragment = {
  node: THREE.Group;
  skeleton: number | ChimeraPart;
  boneToCut?: THREE.Matrix4;
  tip: V;
  offset: THREE.Vector3;
  side: number;
  start: Particle;
  end: Particle;
  axis: THREE.Vector3;
  rotation: THREE.Quaternion;
  rib?: { point: Particle; rest: THREE.Vector3 };
};

const segmentMass: Record<string, number> = {
  hip: 13,
  spine: 25,
  head: 6,
  neck: 3,
  jaw: 1.5,
  ear: .22,
  arm: 4,
  forearm: 3,
  hand: .68,
  thumb: .07,
  fingers: .15,
  fingertips: .08,
  thigh: 8,
  shin: 4,
  pastern: 1.7,
  foot: 2,
  toes: .30,
  tail: 1.1,
};


export class DeathFX {
  private readonly fall: WeightedRagdoll;
  private readonly decay: CorpseDecay;
  readonly boss:boolean;
  private age = 0;
  private accumulator = 0;
  private readonly points: Particle[] = [];
  private readonly links: Link[] = [];
  private readonly fragments: Fragment[] = [];
  private readonly remains = new THREE.Group();
  caster?: {root: THREE.Group; bones: {node: THREE.Group}[]};
  readonly blood: BloodSpill;
  private readonly floor: number;
  private readonly organs: OrganSpill[] = [];
  private readonly fractures: THREE.Mesh[] = [];
  private readonly cutNodes: THREE.Group[] = [];
  private readonly fur: FurSpring[] = [];
  private readonly caps: ReturnType<CorpseStore["faces"]["take"]>[] = [];
  private readonly skins: THREE.ShaderMaterial[] = [];
  private readonly store: CorpseStore;
  constructor(
    private fig: CorpseRig,
    scene: THREE.Scene,
    blow: Blow,
    incoming = new THREE.Vector3(),
    finalContact?: THREE.Mesh,
    pulse=unaccented,
    motion?: FallMotion,
    // Without one the body brings its own parts and takes them along.
    private readonly shared?: CorpseStore,
  ) {
    const store = this.store = shared ?? new CorpseStore(scene);
    this.decay = new CorpseDecay(store.skeletons);
    fig.root.updateWorldMatrix(true, true);
    this.floor = fig.root.getWorldPosition(new THREE.Vector3()).y;
    fig.wounds?.highlight(pulse);
    this.blood = store.blood.take();
    this.blood.begin(blow, true, pulse);
    const massScale = fig.massScale;
    scene.add(this.remains);
    this.boss=fig.form===undefined;
    this.fall=new WeightedRagdoll(fig.form===undefined ? "boss" : bestiary[fig.form].sizeClass,motion);
    if (finalContact || motion) this.caster = {root: this.remains, bones: this.fragments};
    const byBone = new Map<CorpseBone, {pieces: Fragment[]; plane?: THREE.Plane}>();
    const connect = (a: Particle, b: Particle) =>
      this.links.push({ a, b, length: a.p.distanceTo(b.p) });
    const particle = (
      p: THREE.Vector3,
      mass: number,
      radius: number,
    ): Particle => {
      const pt = {
        p,
        previous: p.clone(),
        mass,
        radius,
      };
      this.points.push(pt);
      return pt;
    };
    const opened = new Set<string>();
    for (const bone of fig.bones) {
      const mesh = bone.node.children[0] as THREE.Mesh;
      const kind = bone.kind ?? bone.node.name.split("-")[0];
      const skeleton=fig.form ?? bone.skeleton;
      if(skeleton===undefined)throw new Error("Missing skeletal profile for "+kind);
      let faces: ReturnType<typeof store.faces.take> | undefined;
      const split = section(mesh, blow, mesh === finalContact, () => (faces = store.faces.take()).cap);
      const frame = split ? mesh : bone.node;
      // The jaw pivots about a hinge. Its sliced skin and cut plane are in
      // mesh coordinates, while the unsliced bones are relative to the hinge.
      const boneToCut=split && bone.skeleton ? mesh.matrix.clone().invert() : undefined;
      const rotation = frame.getWorldQuaternion(new THREE.Quaternion());
      const origin = frame.getWorldPosition(new THREE.Vector3());
      const socket = bone.node.localToWorld(bone.base ? v(bone.base) : new THREE.Vector3());
      const tip = bone.node.localToWorld(v(bone.tip));
      const axis = tip.clone().sub(socket).normalize();
      const pieces: Fragment[] = [];
      const plane = split?.plane.clone().applyMatrix4(mesh.matrixWorld);
      byBone.set(bone, {pieces,plane});
      const organ =
        split &&
        openedOrgan(kind, mesh, split.cap, split.plane, fig.form ?? 0);
      if (faces) {
        this.caps.push(faces);
        faces.material.uniforms.killPulse = pulse;
      }
      for (const sign of split ? [-1, 1] : [0]) {
        let node = bone.node,
          startPos = socket.clone(),
          endPos = tip.clone();
        if (split) {
          node = new THREE.Group();
          mesh.getWorldScale(node.scale);
          node.name = (bone.node.name || kind) + (sign < 0 ? "-below-cut" : "-above-cut");
          // Both halves keep the actor's atlases and frozen skin pose.
          const mat = store.skin(mesh.material as THREE.ShaderMaterial);
          mat.uniforms.cutPlane.value.set(...split.plane.normal.toArray(), split.plane.constant).multiplyScalar(sign);
          mat.uniforms.killPulse.value = pulse.value;
          this.skins.push(mat);
          node.add(
            new THREE.Mesh(mesh.geometry, mat),
            faces!.sides[sign < 0 ? 0 : 1],
          );
          const exposed = exposedBone(
            kind,
            v(bone.tip),
            mesh.geometry.boundingBox!,
            split.plane,
            split.cap,
            sign,
            kind => store.stump(kind),
          );
          if (exposed) {
            (exposed.material as THREE.ShaderMaterial).uniforms.killPulse=pulse;
            node.add(exposed);
            this.fractures.push(exposed);
          }
          if (organ && organ.side === sign && !opened.has(organ.type)) {
            opened.add(organ.type);
            const exit = split.plane.normal
              .clone()
              .multiplyScalar(-sign)
              .transformDirection(mesh.matrixWorld);
            const velocity = incoming
              .clone()
              .addScaledVector(blow.travel, Math.min(4, blow.speed * 0.14));
            const spilled = store.organ(organ.type);
            spilled.spill(scene, node, organ.anchor, mesh.matrixWorld, exit, velocity, fig.root.scale.x, this.floor, pulse);
            this.organs.push(spilled);
          }
          this.cutNodes.push(node);
          this.blood.addWound(node, split.cap);
          const center = mesh.localToWorld(
            split.means[sign < 0 ? 0 : 1].clone(),
          );
          const halfLength = Math.max(0.045, socket.distanceTo(tip) * 0.16);
          startPos = center.clone().addScaledVector(axis, -halfLength);
          endPos = center.clone().addScaledVector(axis, halfLength);
        }
        if (fig.form !== undefined && fig.form !== 1 && (kind === "spine" || kind === "head"))
          this.fur.push(
            new FurSpring(
              node,
              kind === "head" ? v([0, 0.28, -0.28]) : v([0.13, 0.63, 0.21]),
              18,
            ),
          );
        const fraction = split ? split.fractions[sign < 0 ? 0 : 1] : 1;
        const mass = 0.5 * segmentMass[kind] * massScale * fraction;
        const girth = bone.radius ? bone.radius * Math.cbrt(fraction) : clamp(0.068 * Math.cbrt(mass), 0.045, 0.19);
        const start = particle(startPos, mass, girth),
          end = particle(endPos, mass, girth * 0.85);
        this.fall.track(start,bone.node,kind,incoming);
        this.fall.track(end,bone.node,kind,incoming);
        const f: Fragment = {
          node, tip: bone.tip, skeleton, boneToCut,
          start,
          end,
          axis,
          rotation,
          side: sign,
          offset: origin
            .clone()
            .sub(startPos)
            .applyQuaternion(rotation.clone().invert()),
        };
        pieces.push(f);
        this.fragments.push(f);
        connect(start, end);
        if (bone.rib) {
          const lateral = bone.node.localToWorld(v(bone.rib)).sub(socket).multiplyScalar(Math.cbrt(fraction));
          const rib = particle(startPos.clone().add(lateral), mass * .65, girth * .8);
          this.fall.track(rib,bone.node,kind,incoming);
          connect(start, rib);
          connect(end, rib);
          f.rib = { point: rib, rest: lateral };
        }
      }
      const parent = bone.parent && byBone.get(bone.parent);
      if (parent) {
        // Reattach each anatomical socket to the material that surrounds it.
        // Never bridge a wound with a joint from the opposite half.
        const parentDepth = parent.plane?.distanceToPoint(socket) ?? 0;
        const childDepth = plane?.distanceToPoint(socket) ?? 0;
        const crossesBoth = parent.plane && plane && Math.abs(parentDepth) < .08 && Math.abs(childDepth) < .08;
        const sides = crossesBoth ? [-1, 1] : [parentDepth < 0 ? -1 : 1];
        for (const sign of sides) {
          const childSide = crossesBoth ? sign : childDepth < 0 ? -1 : 1;
          const child = pieces.find(f => f.side === childSide) ?? pieces[0];
          const base = parent.pieces.find(f => f.side === sign) ?? parent.pieces[0];
          connect(base.end, child.start);
          connect(base.start, child.start);
          this.fall.brace(base.start, child.end);
          if (base.rib) connect(base.rib.point, child.start);
        }
      }
    }
    this.fall.prepare(this.connectedPieces(),this.links,blow,massScale);
    for (const f of this.fragments) this.remains.attach(f.node);
    fig.root.removeFromParent();
    // An uncut parent may already have been reparented into the scene.
    // Remove the original unsliced render nodes wherever they ended up.
    for (const [bone, {pieces}] of byBone)
      if (pieces.length === 2) bone.node.removeFromParent();
    this.update(0);
  }
  private connectedPieces() {
    // Transfer momentum once per connected piece so the joint solver cannot
    // average away a kick at the blade contact across a chain of resting limbs.
    const neighbors = new Map(this.points.map((p) => [p, [] as Particle[]]));
    for (const { a, b } of this.links) {
      neighbors.get(a)!.push(b);
      neighbors.get(b)!.push(a);
    }
    const seen = new Set<Particle>();
    const bodies = [];
    for (const root of this.points) {
      if (seen.has(root)) continue;
      const points = [root],
        center = new THREE.Vector3();
      let mass = 0;
      seen.add(root);
      for (const p of points) {
        mass += p.mass;
        center.addScaledVector(p.p, p.mass);
        for (const next of neighbors.get(p)!)
          if (!seen.has(next)) {
            seen.add(next);
            points.push(next);
          }
      }
      center.divideScalar(mass);
      bodies.push({points,center,mass});
    }
    return bodies;
  }
  update(dt: number): boolean {
    this.age += dt;
    if (this.age > 12) return false;
    if (this.age >= 4) {
      // Freeze the final simulation pose. From here the wind only advances
      // a shader clock, and open cuts no longer feed fresh blood.
      this.caster=undefined;
      this.blood.outlets.length=0;
      this.decay.update(this.age,this.remains,this.fragments,this.organs,this.floor);
      this.blood.update(dt);
      return true;
    }
    this.accumulator += Math.min(dt, 0.08);
    while (this.accumulator >= ragdollStep) {
      this.fall.step(this.points,this.links,this.floor);
      this.accumulator -= ragdollStep;
    }
    const axis = new THREE.Vector3();
    for (const f of this.fragments) {
      axis.subVectors(f.end.p, f.start.p).normalize();
      const turn = f.node.quaternion.setFromUnitVectors(f.axis, axis);
      if (f.rib) {
        const from = f.rib.rest.clone().applyQuaternion(turn).projectOnPlane(axis).normalize();
        const to = f.rib.point.p.clone().sub(f.start.p).projectOnPlane(axis).normalize();
        const roll = Math.atan2(from.clone().cross(to).dot(axis), from.dot(to));
        turn.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, roll));
      }
      turn.multiply(f.rotation);
      f.node.position
        .copy(f.offset)
        .applyQuaternion(f.node.quaternion)
        .add(f.start.p);
    }
    for (const spring of this.fur) spring.update(this.age);
    for (const organ of this.organs) organ.update(dt);
    this.blood.update(dt);
    return true;
  }
  dispose() {
    this.decay.dispose();
    const { store } = this;
    for (const organ of this.organs) store.giveOrgan(organ);
    for (const bone of this.fractures) store.giveStump(bone);
    for (const faces of this.caps) store.faces.give(faces);
    for (const node of this.cutNodes) node.removeFromParent();
    for (const skin of this.skins) store.giveSkin(skin);
    store.blood.give(this.blood);
    // The same body never comes back.
    for (const list of [this.organs, this.fractures, this.caps, this.skins]) list.length = 0;
    this.remains.removeFromParent();
    this.fig.dispose();
    if (!this.shared) store.dispose();
  }
}
