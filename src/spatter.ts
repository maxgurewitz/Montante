import * as T from "three";
import { prepareSkinCells, skinCells } from "./skinCells";
import type { Drape } from "./cape";
import type { Figure } from "./figures";
import { humanFit } from "./humanFit";
import type { Blow } from "./sever";
import type { BloodPigment } from "./enemyWounds";
import { bladeHalfWidthAt, bladeLength } from "./greatsword";

type Receiver = {
  mesh:T.Mesh; inverse:T.Matrix4; cloth?: Drape;
  hinge?:{weights:T.BufferAttribute | T.InterleavedBufferAttribute; undo:T.Quaternion; radius:number};
  bounds:T.Box3; travel:number;
  // The rest of a sleeve bends away from where it lies in the mesh.
  elbow:number;
};

// A bounded set of bone-local marks follows the actual splat surface,
// including switches between the near and far character geometry.
export class FighterBlood {
  private readonly bladeBloodOpacity = { value: 1 };
  private patches = new Map<
    T.Mesh,
    {
      material: T.ShaderMaterial;
      original: T.Material;
      marks: T.Vector4[];
      next: number;
    }
  >();
  private clothPoints = new Float32Array(0);
  private readonly clothBounds = new T.Box3();
  private parts: Receiver[] = [];
  private airborne: { blow: Blow; lethal: boolean; pigment: BloodPigment; fresh: boolean }[] = [];
  constructor(private figure: Figure) { this.dress(); }
  // Look again at what they wear.
  dress() {
    const { figure } = this;
    this.reset();
    const worn = figure.bones.filter(b => b.node !== figure.bladeHeel.parent).map(({node}) => node.children[0] as T.Mesh);
    this.parts = [...worn, ...figure.outfit?.plates ?? [], ...figure.cape?.trimmings.slice(0, 1) ?? []].map(mesh => {
      const cloth = mesh.parent!.name === "cape" ? figure.cloth : undefined;
      if (cloth) this.clothPoints = new Float32Array(mesh.geometry.getAttribute("center").count * 3);
      else prepareSkinCells(mesh.geometry);
      // A weighted tasset can swing relative to its thigh, and the fauld
      // relative to the spine. Bound that displacement for the ray lookup.
      const weights=mesh.geometry.getAttribute("parentBind");
      const hinge=weights ? {weights,undo:new T.Quaternion(),radius:0} : undefined;
      if(hinge){
        const centers=mesh.geometry.getAttribute("center"), p=new T.Vector3();
        for(let i=0;i<centers.count;i++)
          hinge.radius=Math.max(hinge.radius,weights.getX(i)*p.fromBufferAttribute(centers,i).length());
      }
      return {mesh, inverse:new T.Matrix4(), cloth, hinge, bounds:new T.Box3(), travel:0,
        elbow:(mesh.material as T.ShaderMaterial).defines.PANED_SLEEVE ? -humanFit.upperArm : -Infinity};
    });
  }
  private mark(mesh: T.Mesh, p: T.Vector3, r: number, blade = false) {
    let patch = this.patches.get(mesh);
    if (!patch) {
      const original = mesh.material as T.ShaderMaterial;
      const material = original.clone();
      const marks = Array.from({ length: 8 }, () => new T.Vector4(0, 0, 0, 0));
      material.defines = {
        ...material.defines,
        FIGHTER_BLOOD: 1,
        ...(blade ? { BLADE_BLOOD: 1 } : {}),
      };
      // The stained surface keeps the live lighting, skinning and equipment
      // uniforms. Only the marks belong to this particular material variant.
      material.uniforms = {...original.uniforms, bloodMarks:{value:marks}};
      if (blade) material.uniforms.bladeBloodOpacity = this.bladeBloodOpacity;
      mesh.traverse((n) => {
        if (n instanceof T.Mesh) n.material = material;
      });
      patch = { original, material, marks, next: 0 };
      this.patches.set(mesh, patch);
    }
    patch.marks[patch.next].set(p.x, p.y, p.z, r);
    patch.next = (patch.next + 1) % patch.marks.length;
  }
  hit(blow: Blow, lethal: boolean, pigment:BloodPigment="red") {
    this.smear(blow,lethal,pigment);
    this.spray(blow,lethal,pigment);
  }
  // The same, but the blood in the air takes a frame to land. The frame of a
  // kill has enough to do already.
  hitSoon(blow: Blow, lethal: boolean, pigment:BloodPigment="red") {
    this.smear(blow,lethal,pigment);
    this.airborne.push({blow:{...blow,point:blow.point.clone(),travel:blow.travel.clone()},lethal,pigment,fresh:true});
  }
  // Once a frame. One blow lands at a time, and never in the frame it was struck.
  land() {
    const [next]=this.airborne;
    if (next && !next.fresh) {
      this.airborne.shift();
      this.spray(next.blow,next.lethal,next.pigment);
    }
    for (const drops of this.airborne) drops.fresh=false;
  }
  private smear(blow: Blow, lethal: boolean, pigment:BloodPigment) {
    const g = this.figure;
    g.root.updateWorldMatrix(true, true);
    const weapon = g.bladeHeel.parent!;
    const blade = weapon.children[0] as T.Mesh;
    // Marks live in the steel's rest coordinates as the spinning blade extends.
    const restTip = g.bladeHeel.position.y + g.restingBladeLength;
    const height = T.MathUtils.lerp(g.bladeHeel.position.y, restTip, blow.edgeFraction);
    const x = .85 * bladeHalfWidthAt(height, g.restingBladeLength > bladeLength) * (blow.edgeSide || 1);
    const rand = Math.random;
    // Store pigment in the radius sign so older marks retain their own
    // colour when the fighter goes from the Elder to the next encounter.
    const sign=pigment==="teal" ? -1 : 1;
    this.mark(blade, new T.Vector3(x, height, 0), sign*(lethal ? 0.17 : 0.13), true);
    this.mark(
      blade,
      new T.Vector3(x * 0.65, Math.max(0.36, height - 0.17 - rand() * 0.18), 0),
      sign*(0.06 + rand() * 0.04),
      true,
    );
  }
  private spray(blow: Blow, lethal: boolean, pigment:BloodPigment) {
    const g = this.figure, rand = Math.random, sign=pigment==="teal" ? -1 : 1;
    g.root.updateWorldMatrix(true, true);
    const target = g.root
      .getObjectByName("spine")!
      .localToWorld(new T.Vector3(0, 0.23, 0));
    const distance = blow.point.distanceTo(target);
    const range = 2.7 + Math.min(0.5, blow.speed * 0.012);
    if (distance > range) return;
    // Trace a fan of returning drops. The first skin, cloth or plate along
    // each ray catches the drop and shields the surfaces behind it.
    const p = new T.Vector3(), rotated=new T.Vector3(), chart=new T.Vector2();
    let clothPosed = false;
    const bounds = new T.Box3(), reach = new T.Box3();
    for (const part of this.parts) {
      const {mesh,inverse,cloth,hinge}=part;
      inverse.copy(mesh.matrixWorld).invert();
      if(hinge){
        hinge.undo.copy(mesh.parent!.quaternion).invert();
        part.travel=2*hinge.radius*Math.sqrt(Math.max(0,1-hinge.undo.w**2));
      }
      part.bounds.copy(mesh.geometry.boundingBox!).expandByScalar(part.travel+.05);
      if (cloth) {
        // Defer posing the individual splats until a drop reaches the cape.
        // Its bilinear skin lies within the union of these grid transforms.
        const rest = mesh.geometry.boundingBox!;
        this.clothBounds.copy(rest);
        for (const frame of cloth.bones) this.clothBounds.union(bounds.copy(rest).applyMatrix4(frame));
        this.clothBounds.expandByScalar(.05);
      }
    }
    // A low cut throws its densest spray back across the legs, while a
    // high cut carries it toward the chest and shoulder harness.
    target.y+=T.MathUtils.clamp(.75*(blow.point.y-target.y),-.65,.31);
    const sprayCount = Math.ceil(
      (lethal ? 11 : 6) * (1 - (0.5 * distance) / range),
    );
    const segmentEnd = new T.Vector3(), point = new T.Vector3(),
      localRay = new T.Ray();
    for (let i = 0; i < sprayCount; i++) {
      const direction = target
        .clone()
        .sub(blow.point)
        .addScaledVector(blow.travel, 0.1);
      const spread=i%3===1 ? .30 : 1;
      direction.x += (rand() - 0.5) * 1.05*spread;
      direction.y += (rand() - 0.45) * 1.27*spread;
      direction.z += (rand() - 0.5) * 0.85*spread;
      const end = blow.point
        .clone()
        .addScaledVector(
          direction.normalize(),
          Math.min(range, distance + 0.45),
        );
      const apex = blow.point.clone().lerp(end, 0.55);
      apex.y += i % 3 === 0 ? 0.55 + rand() * 0.32 : 0.08;
      const ray = new T.Ray(blow.point.clone());
      let receiver: T.Mesh | undefined;
      const width = 0.025 + rand() * 0.025;
      for (const stop of [apex, end]) {
        ray.direction.subVectors(stop, ray.origin);
        let nearest = ray.direction.length();
        ray.direction.normalize();
        for (const part of this.parts) {
          const {mesh,inverse,cloth,hinge,elbow}=part;
          localRay.copy(ray).applyMatrix4(inverse);
          if (!localRay.intersectsBox(cloth ? this.clothBounds : part.bounds))
            continue;
          const samples = mesh.geometry.getAttribute("center");
          // Every so many samples are enough to catch a drop.
          const every = cloth ? Math.max(2,Math.round(samples.count/4000)) : 2;
          if (cloth && !clothPosed) {
            for (let j=0;j<samples.count;j+=every) {
              const charts = mesh.geometry.getAttribute("rewardChart");
              cloth.sample(p.fromBufferAttribute(samples,j), charts && chart.set(charts.getX(j),charts.getY(j))).toArray(this.clothPoints,3*j);
            }
            clothPosed = true;
          }
          // Thousands of samples for every drop, so plain numbers all through.
          const {x:ox,y:oy,z:oz}=localRay.origin, {x:dx,y:dy,z:dz}=localRay.direction, {clothPoints}=this;
          const consider = (j:number) => {
            let {x,y,z}=p;
            if (cloth) { x=clothPoints[3*j]; y=clothPoints[3*j+1]; z=clothPoints[3*j+2]; }
            else {
              p.fromBufferAttribute(samples,j);
              if(p.y<elbow)return;
              const weight=hinge?.weights.getX(j);
              if(hinge && weight) p.lerp(rotated.copy(p).applyQuaternion(hinge.undo),weight);
              ({x,y,z}=p);
            }
            const along = (x-ox)*dx+(y-oy)*dy+(z-oz)*dz;
            if (!(along > 0 && along < nearest)) return;
            const ex=ox+along*dx-x, ey=oy+along*dy-y, ez=oz+along*dz-z;
            if (ex*ex+ey*ey+ez*ez > width * width) return;
            nearest = along;
            receiver = mesh;
            point.fromBufferAttribute(samples, j);
          };
          const cells = cloth ? undefined : skinCells(mesh.geometry);
          if (cells) {
            bounds.setFromPoints([localRay.origin,localRay.at(nearest,segmentEnd)]).expandByScalar(width+part.travel);
            // The box around a slanting path holds most of a part. Ask the path itself.
            for (const cell of cells) if (cell.bounds.intersectsBox(bounds) && localRay.intersectsBox(reach.copy(cell.bounds).expandByScalar(width+part.travel+1e-5))) {
              for (const j of cell.indices) if (j % 2 === 0) consider(j);
            }
          } else {
            for (let j=0;j<samples.count;j+=every) consider(j);
          }
        }
        if (receiver) break;
        ray.origin.copy(stop);
      }
      if (receiver)
        this.mark(receiver, point, sign*(0.036 + rand() * (lethal ? 0.1 : 0.07)));
    }
  }
  fadeBlade(amount: number) {
    this.bladeBloodOpacity.value = 1 - amount;
  }
  reset() {
    this.airborne.length = 0;
    for (const [mesh, patch] of this.patches) {
      mesh.traverse((n) => {
        if (n instanceof T.Mesh) n.material = patch.original;
      });
      patch.material.dispose();
    }
    this.patches.clear();
    this.bladeBloodOpacity.value = 1;
  }
}
