import * as T from "three";
import type { Blow } from "./sever";
import type { BladeVolume } from "./swordHitbox";
import { splatGeometry, type Splat } from "./splats";

const up = new T.Vector3(0, 1, 0);
export type TrunkRing = { center: T.Vector3; radius: number };
export type Gouge = { point: T.Vector3; normal: T.Vector3; size: number };
export type Fracture = {
  center: T.Vector3; radius: number; plane: T.Plane; direction: T.Vector3;
  rootDirection: T.Vector3; rootAngle: number; crownAngle: number;
  rootDuration: number; duration: number; time: number;
};

// Sample only the load-bearing stem, using the same finite heel-to-tip sweep
// as a creature hit. Leaves and the empty space under the crown can't take damage.
export function trunkContact(rings: TrunkRing[], a: T.Triangle, b: T.Triangle, volume?: BladeVolume) {
  const closest = new T.Vector3(), radial = new T.Vector3();
  const surfaces = volume ? [volume] : [a, b];
  let best = 1, hit: { point: T.Vector3; ring: TrunkRing } | undefined;
  for (const ring of rings) {
    if (volume && volume.bounds.distanceToPoint(ring.center) >= ring.radius) continue;
    for (const surface of surfaces) {
      surface.closestPointToPoint(ring.center, closest);
      const gap = closest.distanceToSquared(ring.center) / (ring.radius ** 2);
      if (!(gap < best)) continue;
      best = gap;
      radial.subVectors(closest, ring.center).y = 0;
      if (radial.lengthSq() < .0001) radial.subVectors(a.a, ring.center).y = 0;
      if (radial.lengthSq() < .0001) radial.set(0, 0, 1);
      const point = ring.center.clone().addScaledVector(radial.normalize(), ring.radius);
      point.y = closest.y;
      hit = { point, ring };
    }
  }
  return hit;
}

export function breakTrunk(ring: TrunkRing, gouge: Gouge, direction: T.Vector3, time: number, speed: number, tip: T.Vector3): Fracture {
  // Across-grain blows follow the blade. A near-vertical chop tears out a
  // sloped hinge across the remaining fibres instead of bisecting the canopy.
  const n = gouge.normal.clone();
  if (n.y < 0) n.negate();
  n.y = Math.max(n.y, Math.hypot(n.x, n.z) * 1.45, .01);
  const plane = new T.Plane().setFromNormalAndCoplanarPoint(n.normalize(), gouge.point);
  const center = ring.center.clone();
  center.y -= plane.distanceToPoint(center) / n.y;
  direction.y = 0;
  if (direction.lengthSq() < .01) direction.subVectors(center, gouge.point).y = 0;
  direction.normalize();
  // A blow off the centre of the trunk yaws the freed root section slightly
  // across the path of the crown. Both sections end with their shafts on the soil.
  const offset = gouge.point.clone().sub(center);
  const torque = T.MathUtils.clamp((offset.z*direction.x - offset.x*direction.z) / ring.radius, -1, 1);
  const rootDirection = direction.clone().applyAxisAngle(up, .38*torque);
  const crownLength = tip.clone().sub(center);
  const flatAngle = (shaft: T.Vector3, heading: T.Vector3, heightDifference: number) => {
    const along = shaft.dot(heading), length = Math.hypot(along,shaft.y);
    if (length < .1) return Math.PI/2;
    return Math.atan2(shaft.y,along) - Math.asin(T.MathUtils.clamp(heightDifference/length,-.7,.7));
  };
  return {center, radius:ring.radius, plane, direction, rootDirection, time,
    rootAngle:flatAngle(center,rootDirection,ring.radius-.36),
    crownAngle:flatAngle(crownLength,direction,.12-ring.radius),
    rootDuration:.62+.34*T.MathUtils.clamp(center.y/3,0,1),
    duration:1.52-.30*T.MathUtils.clamp(speed/24,0,1)};
}

const translation = new T.Matrix4(), axis = new T.Vector3(), cutEnd = new T.Vector3();
const settleTime = 1.2;

function fallAngle(age: number, duration: number, restAngle: number) {
  const t = Math.min(1,age/duration), after = Math.max(0,age-duration);
  const bounce = .10*Math.abs(Math.sin(10*after))*Math.exp(-4.5*after)
    * (1-T.MathUtils.smoothstep(after,.7,settleTime));
  return restAngle*(.17*t+.83*t*t*t)-bounce;
}

export function poseFallenTree(cut: Fracture, age: number, root: T.Matrix4, crown: T.Matrix4) {
  const {center, radius, rootDirection, direction} = cut;
  const tear = T.MathUtils.smootherstep(age/cut.rootDuration,0,1);
  root.makeRotationAxis(axis.crossVectors(up,rootDirection),fallAngle(age,cut.rootDuration,cut.rootAngle));
  root.setPosition(rootDirection.x*.24*tear, .36*tear, rootDirection.z*.24*tear);

  // The crown initially bears on the sheared end as the roots pull free.
  // As it drops, the butt slips past the cut and settles separately on the ground.
  const slip = T.MathUtils.smootherstep(age/cut.duration,.08,1);
  cutEnd.copy(center).applyMatrix4(root).addScaledVector(direction,(.35+1.65*radius)*slip);
  cutEnd.y = T.MathUtils.lerp(cutEnd.y,radius,slip);
  crown.makeRotationAxis(axis.crossVectors(up,direction),fallAngle(age,cut.duration,cut.crownAngle))
    .multiply(translation.makeTranslation(-center.x,-center.y,-center.z))
    .premultiply(translation.makeTranslation(cutEnd.x,cutEnd.y,cutEnd.z));
  return age >= Math.max(cut.rootDuration,cut.duration)+settleTime;
}

// Copy only the splats that can protrude through the lower side of the
// plane. This includes low hanging branches and leaves on high leaping cuts.
export function stumpSection(source: T.BufferGeometry, plane: T.Plane) {
  const centers = source.getAttribute("center"), sizes = source.getAttribute("radii");
  const p = new T.Vector3(), r = new T.Vector3(), box = new T.Box3();
  const indices: number[] = [];
  for (let i=0; i<centers.count; i++) {
    p.fromBufferAttribute(centers,i); r.fromBufferAttribute(sizes,i);
    const reach = Math.max(r.x,r.y,r.z)*1.14;
    if (plane.distanceToPoint(p)>reach) continue;
    indices.push(i);
    box.expandByPoint(p.addScalar(-reach));
    box.expandByPoint(p.addScalar(2*reach));
  }
  const geometry = splatGeometry([]);
  for (const [name, attribute] of Object.entries(source.attributes)) {
    if (!(attribute instanceof T.InstancedBufferAttribute)) continue;
    const width = attribute.itemSize, data = new Float32Array(indices.length*width);
    for (let j=0; j<indices.length; j++) {
      const offset = indices[j]*width;
      for (let k=0; k<width; k++) data[j*width+k]=attribute.array[offset+k];
    }
    geometry.setAttribute(name,new T.InstancedBufferAttribute(data,width));
  }
  geometry.instanceCount=indices.length;
  geometry.boundingBox=box; geometry.boundingSphere=box.getBoundingSphere(new T.Sphere());
  return geometry;
}

// The two faces share the same end-grain and ragged perimeter in tree space.
// Thin darker latewood bands and pale torn fibres make the break legible from above.
export function endGrain(cut: Fracture) {
  const samples: Splat[] = [];
  const { center, radius, plane } = cut;
  const n = plane.normal, tangent = new T.Vector3(), radial = new T.Vector3(), basis = new T.Matrix4();
  const tau = Math.PI * 2;
  const point = (r: number, a: number) => {
    const p = center.clone();
    p.x += r * Math.cos(a); p.z += r * Math.sin(a);
    p.y -= plane.distanceToPoint(p) / n.y;
    return p;
  };
  for (let j = 0; j <= 7; j++) {
    const count = Math.max(1, j * 6);
    for (let i = 0; i < count; i++) {
      const a = tau * (i + (j % 2) * .4) / count;
      const r = radius * j / 7 * (1 + .035*Math.sin(3*a+.8) + .04*Math.sin(7*a));
      const p = point(r, a);
      tangent.set(-Math.sin(a), 0, Math.cos(a));
      tangent.y = -(n.x*tangent.x + n.z*tangent.z) / n.y;
      tangent.normalize(); radial.crossVectors(n,tangent);
      const q = new T.Quaternion().setFromRotationMatrix(basis.makeBasis(tangent,radial,n));
      const color = new T.Color(j === 7 ? 0x986b42 : j % 2 ? 0xc79a64 : 0xb17d4c);
      color.multiplyScalar(.89 + .10*Math.sin(5*a+j));
      samples.push({p:p.toArray(),s:[radius*.13,radius*.12,.017],q,c:color,rough:.96});
      if (j === 6 && i % 3 === 0) {
        const hinge = .5+.5*(Math.cos(a)*cut.direction.x+Math.sin(a)*cut.direction.z);
        const length = radius * (.13+.36*hinge) * (.65+.60*Math.sin(9*a)**2);
        const lean = new T.Vector3(.19*Math.cos(a),1,.19*Math.sin(a)).normalize();
        // Longitudinal fibres remain on both faces, longest at the last hinge.
        const sign = i%2 ? 1 : -1;
        p.addScaledVector(lean,sign*length*.54);
        samples.push({p:p.toArray(),s:[.014,length,.016],q:new T.Quaternion().setFromUnitVectors(up,lean),c:0xc09a66,rough:1});
      }
    }
  }
  return splatGeometry(samples);
}

type Chip = { p: T.Vector3; v: T.Vector3; q: T.Quaternion; spin: T.Vector3; size: T.Vector3; age: number; life: number; color: T.Color };
export class WoodChips {
  readonly mesh: T.InstancedMesh;
  private chips: Chip[] = [];
  private readonly pose = new T.Object3D();
  constructor(private readonly floor: number) {
    // An irregular wedge shows both the peeled, lighter grain and a bark edge as it tumbles.
    const corners = [[-.72,-1,-.42],[.63,-.72,-.37],[.72,-.57,.35],[-.54,-.93,.46],[.22,1.15,.08]];
    const faces = [[0,1,4],[1,2,4],[2,3,4],[3,0,4],[0,3,2],[0,2,1]];
    const g = new T.BufferGeometry(), vertices:number[] = [], colors:number[] = [];
    for (const [i, face] of faces.entries()) for (const k of face) {
      vertices.push(...corners[k]);
      const light = [.57,.88,1,.73,.44,.48][i];
      colors.push(light,light,light);
    }
    g.setAttribute("position", new T.Float32BufferAttribute(vertices,3));
    g.setAttribute("color", new T.Float32BufferAttribute(colors,3));
    this.mesh = new T.InstancedMesh(g, new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}), 192);
    this.mesh.name = "Wood splinters";
    this.mesh.setColorAt(0,new T.Color());
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.reset();
  }

  burst(blow: Blow, outward: T.Vector3, broken: boolean) {
    const count = broken ? 56 : 18, r = Math.random;
    for (let i=0; i<count; i++) {
      const bark = r() < .32;
      const p = blow.point.clone();
      p.x += (r()-.5)*.10; p.z += (r()-.5)*.10; p.y += (r()-.5)*(broken?.26:.10);
      const v = outward.clone().multiplyScalar(.8+1.4*r()).addScaledVector(blow.travel, 1.3+2.2*r());
      v.x += (r()-.5)*(broken?6:3); v.z += (r()-.5)*(broken?6:3);
      v.y = .9 + r()*(broken?4.7:3.2) + Math.max(-.5, v.y*.35);
      // A few large bark flakes and long pale slivers read at the play camera's distance.
      const flake = i % 4 === 0;
      const length = (.045+.075*r())*(broken?1.30:1)*(flake?1.24:1);
      const width = length * (flake ? .32+.14*r() : .12+.11*r());
      const chip = {p, v, q:new T.Quaternion().setFromUnitVectors(up,v.clone().normalize()),
        spin:new T.Vector3(r()-.5,r()-.5,r()-.5).multiplyScalar(21), size:new T.Vector3(width,length,width*.64),
        age:0, life:1.15+r()*1.25, color:new T.Color(bark?0x806146:0xe0b37b).multiplyScalar(.72+.35*r())};
      if (this.chips.length >= this.mesh.instanceMatrix.count) this.chips.shift();
      this.chips.push(chip);
    }
    this.update(0);
  }
  update(dt: number) {
    let live = 0;
    for (const c of this.chips) {
      c.age += dt;
      if (c.age >= c.life) continue;
      if (c.p.y > this.floor + .013 || c.v.y > 0) {
        c.v.y -= 13*dt; c.p.addScaledVector(c.v,dt);
        if (c.p.y <= this.floor+.013) {
          c.p.y = this.floor+.013; c.v.multiplyScalar(.40); c.v.y = Math.abs(c.v.y)*.38;
          if (c.v.y < .4) c.v.set(0,0,0);
          c.spin.multiplyScalar(.4);
        }
        this.pose.quaternion.copy(c.q);
        this.pose.rotateX(c.spin.x*dt); this.pose.rotateZ(c.spin.z*dt);
        c.q.copy(this.pose.quaternion);
      }
      this.pose.position.copy(c.p); this.pose.quaternion.copy(c.q);
      this.pose.scale.copy(c.size).multiplyScalar(Math.min(1,(c.life-c.age)*4));
      this.pose.updateMatrix(); this.mesh.setMatrixAt(live,this.pose.matrix); this.mesh.setColorAt(live,c.color);
      this.chips[live++] = c;
    }
    this.chips.length = this.mesh.count = live;
    this.mesh.visible = live > 0;
    if (live) { this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor!.needsUpdate = true; }
  }
  reset() { this.chips.length = this.mesh.count = 0; this.mesh.visible = false; }
}
