import * as T from "three";
import { dayNight } from "./dayNight";
import { FairyFigure } from "./fairyFigure";

// Two separately hinged membranes share the same wing root in the drawing.
// The forewing has a long leading edge; the rounder hindwing ends in a swallowtail.
function wingMaterial(hind: boolean) {
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=512;
  const ctx=canvas.getContext("2d")!;
  ctx.scale(2,2);
  const shape=new Path2D(hind
    ? "M 8 128 C 48 127 100 125 164 114 C 179 129 196 146 182 159 Q 193 179 170 184 Q 175 201 151 204 C 149 225 150 242 140 249 Q 133 247 129 213 Q 102 223 93 208 Q 68 217 63 194 Q 43 200 34 177 Q 19 165 8 128 Z"
    : "M 8 135 C 18 98 71 41 133 21 C 163 11 212 4 245 8 C 242 27 233 53 219 63 Q 223 75 202 89 Q 203 105 179 113 Q 174 131 146 135 Q 127 150 106 142 C 68 152 31 140 8 135 Z");
  ctx.save();ctx.clip(shape);
  const g=ctx.createLinearGradient(10,138,202,hind?219:15);
  g.addColorStop(0,"#456c9f");g.addColorStop(.25,"#8ec9e9");g.addColorStop(.53,hind?"#8ebade":"#c6f5ff");
  g.addColorStop(.81,"#76a9d9");g.addColorStop(.95,"#47618e");g.addColorStop(1,"#abccf4");
  ctx.fillStyle=g;ctx.fillRect(0,0,256,256);
  const veins = hind ? [
    "M9 130 Q43 150 70 171 T95 211", "M9 130 Q67 166 115 185 L139 233",
    "M10 131 Q81 153 121 159 Q143 162 170 184", "M10 131 Q69 141 125 138 L184 155",
    "M67 155 Q95 161 113 181", "M117 159 Q144 162 164 177",
  ] : [
    "M7 135 Q50 84 123 52 T243 9","M8 135 Q49 97 101 85 Q142 75 218 58",
    "M8 135 Q59 109 105 108 Q135 107 178 114","M8 135 Q63 124 106 142",
    "M63 100 Q81 68 132 23","M100 85 Q123 70 146 44","M103 108 Q141 94 201 88",
    "M135 105 Q155 112 157 131",
  ];
  ctx.strokeStyle="#477caa";ctx.lineWidth=2.8;
  for(const v of veins) ctx.stroke(new Path2D(v));
  ctx.strokeStyle="#45618b";ctx.lineWidth=9;ctx.stroke(shape);
  const spots=hind?[[164,153,7],[157,176,5],[137,194,6],[110,199,4],[83,190,3]]
    :[[225,27,8],[213,45,5],[199,63,7],[184,78,5],[170,91,4],[145,119,4]];
  for(const [x,y,r] of spots) {
    ctx.fillStyle="#defaff";ctx.beginPath();ctx.ellipse(x,y,r,r*.53,-.64,0,Math.PI*2);ctx.fill();
  }
  ctx.strokeStyle="#ccf4ff";ctx.lineWidth=2.4;ctx.stroke(shape);
  ctx.restore();
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  return new T.MeshBasicMaterial({map,side:T.DoubleSide,transparent:true,opacity:.9,depthWrite:false,alphaTest:.04,forceSinglePass:true});
}

function aura() {
  const canvas=document.createElement("canvas"); canvas.width=canvas.height=128;
  const ctx=canvas.getContext("2d")!, g=ctx.createRadialGradient(64,64,0,64,64,64);
  g.addColorStop(0,"rgba(215,244,255,.55)"); g.addColorStop(.13,"rgba(184,230,255,.44)");
  g.addColorStop(.32,"rgba(145,205,255,.25)"); g.addColorStop(.53,"rgba(117,184,255,.115)");
  g.addColorStop(.75,"rgba(98,167,252,.036)"); g.addColorStop(1,"rgba(90,158,250,0)");
  ctx.fillStyle=g;ctx.fillRect(0,0,128,128);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  const sprite=new T.Sprite(new T.SpriteMaterial({map,blending:T.AdditiveBlending,depthWrite:false}));
  // Keep the additive halo behind the whole figure. A billboard through the
  // waist used to bleach whichever limbs happened to swing behind its plane.
  sprite.material.onBeforeCompile = shader => {
    shader.vertexShader=shader.vertexShader.replace("#include <logdepthbuf_vertex>", `
      vec4 rear=projectionMatrix*(mvPosition-vec4(0.,0.,.26,0.));
      gl_Position.z=rear.z/rear.w*gl_Position.w;
      #include <logdepthbuf_vertex>
    `);
  };
  return sprite;
}

interface HealingTouch {
  surface:T.Mesh;
  torso:T.Object3D;
  side:number;
  offset:T.Vector3;
  start:T.Vector3;
  duration:number;
  age:number;
}

// On her way round to the front of somebody, and then with her hands on them.
interface Shove { angle:number; radius:number; height:number }

const vHover=new T.Vector3();
export class Fairy {
  readonly root=new T.Group();
  private readonly body=new T.Group();
  private readonly figure=new FairyFigure();
  private readonly halo=aura();
  private acceleration=0;
  private readonly wings: {pivot:T.Group;side:number;hind:boolean}[]=[];
  private readonly speed=new T.Vector3();
  private readonly target=new T.Vector3();
  private time=0;
  private wingPhase=0;
  private yaw=0;
  private touch?:HealingTouch;
  private shove?:Shove;
  readonly contactPoint=new T.Vector3();
  private readonly hand=new T.Vector3();
  private readonly outward=new T.Vector3();
  private readonly previous=new T.Vector3();

  // Grows while the fairy watches over a fallen fighter who is being revived.
  glow=1;
  constructor(readonly amber=false) {
    this.root.name="Fairy companion";
    this.root.scale.setScalar(.70);
    this.root.add(this.body,this.halo);
    this.body.add(this.figure.mesh);
    // Narrow the leading edge at the wing joint so the downstroke clears
    // the shoulders. Ease back into the full butterfly outline past the arms.
    const wingPlane=(u:number,v:number)=>new T.PlaneGeometry(.46,.51,u,v)
      .rotateX(-Math.PI/2).translate(.46*(.5-8/256),0,0);
    const forewing=wingPlane(24,12),hindwing=wingPlane(1,1);
    const wing=forewing.getAttribute("position");
    for(let i=0;i<wing.count;i++){
      const x=wing.getX(i),z=wing.getZ(i);
      if(z<0)wing.setZ(i,z*(.21+.79*T.MathUtils.smoothstep(x,.01,.20)));
    }
    for(const hind of [true,false]) {
      const material=wingMaterial(hind),plane=hind?hindwing:forewing;
      for(const side of [-1,1]) {
        const pivot=new T.Group(), mesh=new T.Mesh(plane,material);
        mesh.scale.x=side;
        mesh.renderOrder=hind?1:2;
        pivot.position.set(side*.017,hind?.082:.097,.024);
        pivot.add(mesh);this.body.add(pivot);
        this.wings.push({pivot,side,hind});
      }
    }
    if(amber)this.root.traverse(part=>{
      if(!(part instanceof T.Mesh || part instanceof T.Sprite))return;
      const material=part.material as T.Material;
      if(material.userData.amber)return;
      material.userData.amber=true;
      const base=material.onBeforeCompile, key=material.customProgramCacheKey();
      material.customProgramCacheKey=()=>key+"|amber";
      // Trading red for blue turns every cool tone to its amber counterpart.
      // Her skin is already warm, so only the cool dyes trade places.
      const figure=part===this.figure.mesh;
      material.onBeforeCompile=(shader,renderer)=>{
        base.call(material,shader,renderer);
        shader.fragmentShader=shader.fragmentShader.replace("#include <tonemapping_fragment>",
          (figure ? "if(gl_FragColor.b>gl_FragColor.r)" : "")+`gl_FragColor.rgb=gl_FragColor.bgr*vec3(1.08,.80,.62);
          #include <tonemapping_fragment>`);
      };
    });
  }

  reset(player: T.Vector3) {
    this.endHealing();
    this.shove=undefined;
    this.time=this.wingPhase=this.yaw=0;
    this.root.position.copy(player).add(new T.Vector3(1.42,1.71,-.30));
    this.speed.set(0,0,0);
    this.root.rotation.y=this.acceleration=0;
    this.body.rotation.set(0,0,0);
    this.figure.pose(0,0,0,0,0,0,false,1);
  }

  // `duration` is how long she takes to reach the nearer shoulder.
  beginHealing(shoulders: T.Object3D[], duration: number) {
    let nearest = Infinity;
    for (const shoulder of shoulders) {
      const side = shoulder.name === "arm-left" ? -1 : 1;
      const mesh = shoulder.children[0] as T.Mesh;
      const centers = mesh.geometry.getAttribute("center");
      const offset = new T.Vector3();
      // Find the outer surface of the pauldron in its own moving frame.
      let outer = -Infinity;
      for (let i = 0; i < centers.count; i++) {
        const y = centers.getY(i);
        if (y < -.06) continue;
        const score = side * centers.getX(i) + .65 * y;
        if (score > outer) { outer = score; offset.fromBufferAttribute(centers, i); }
      }
      offset.x += side * .014;
      mesh.localToWorld(this.contactPoint.copy(offset));
      const start = this.root.position.clone().sub(this.contactPoint);
      const distance = start.length();
      if (distance >= nearest) continue;
      nearest = distance;
      this.touch = { surface: mesh, torso: shoulder.parent!, side, offset, start, duration, age: 0 };
    }
  }

  endHealing() { this.touch = undefined; }

  // She flies round in front of a fighter at `around`, who faces `facing`, and
  // pushes at `mark` with both hands. `arrived` goes from 0 to 1 on the way.
  push(dt: number, mark: T.Vector3, around: T.Vector3, facing: number, arrived: number, heave: number) {
    const { root, body, figure } = this, { lerp, damp, smootherstep, smoothstep } = T.MathUtils, front = Math.atan2(-Math.sin(facing), -Math.cos(facing));
    const x = root.position.x - around.x, z = root.position.z - around.z;
    const shove = this.shove ??= { angle: Math.atan2(x, z), radius: Math.hypot(x, z), height: root.position.y - around.y };
    this.time += dt;
    const flown = smootherstep(arrived, 0, 1), pushing = smoothstep(arrived, .55, 1);
    this.previous.copy(root.position);
    // Head first into it, eye to eye.
    const turn = Math.atan2(Math.sin(facing + Math.PI - this.yaw), Math.cos(facing + Math.PI - this.yaw));
    this.yaw += turn * lerp(-Math.expm1(-dt * 9), 1, smoothstep(arrived, .6, 1));
    root.rotation.y = this.yaw;
    body.rotation.x = damp(body.rotation.x, lerp(-.75, -1.30 - .12 * heave, pushing), 14, dt);
    body.rotation.z = damp(body.rotation.z, lerp(.4 * turn, .07 * Math.sin(this.time * 19), pushing), 14, dt);
    figure.pose(this.time, lerp(6, 0, pushing), 0, turn, 0, 0, false, dt, false, 0, pushing, heave);
    // Where she has to be for both palms to lie on the mark.
    figure.palms(this.hand).sub(root.position).negate().add(mark);
    // Round the shoulder and not through it, then straight in from the front.
    const lead = Math.atan2(Math.sin(front - shove.angle), Math.cos(front - shove.angle));
    const angle = shove.angle + lead * smootherstep(arrived, 0, .72);
    const near = Math.hypot(this.hand.x - around.x, this.hand.z - around.z);
    const radius = lerp(shove.radius, near, flown) + .85 * Math.sin(Math.PI * smoothstep(arrived, 0, 1)) ** 2;
    root.position.set(around.x + Math.sin(angle) * radius, lerp(around.y + shove.height, this.hand.y, flown), around.z + Math.cos(angle) * radius);
    if (arrived >= 1) root.position.copy(this.hand);
    if (dt > 0) this.speed.subVectors(root.position, this.previous).divideScalar(dt).clampLength(0, 9);
    this.acceleration = 0;
    this.wingPhase += dt * 26 * pushing;
    this.flap(dt, 1, turn, pushing);
  }

  private touchShoulder(dt: number) {
    const touch = this.touch!;
    const before = touch.age;
    touch.age += dt;
    const progress = T.MathUtils.smootherstep(touch.age, 0, touch.duration);
    touch.surface.localToWorld(this.contactPoint.copy(touch.offset));
    this.outward.setFromMatrixColumn(touch.torso.matrixWorld, 0).multiplyScalar(touch.side);
    const heading = Math.atan2(this.outward.x, this.outward.z);
    const turn = Math.atan2(Math.sin(heading - this.yaw), Math.cos(heading - this.yaw));
    this.yaw += turn * (-Math.expm1(-dt * 12));
    this.root.rotation.y = this.yaw;
    this.body.rotation.x = T.MathUtils.damp(this.body.rotation.x, -.12, 10, dt);
    this.body.rotation.z = T.MathUtils.damp(this.body.rotation.z, 0, 10, dt);
    this.figure.pose(this.time, 0, 0, 0, 0, 0, false, dt, false, progress);
    // Solve the flight position around the posed fingertips so the hand stays
    // planted even as the fighter runs, turns, or raises the sword.
    this.figure.fingertips(this.hand).sub(this.root.position).negate();
    this.previous.copy(this.root.position);
    this.root.position.copy(touch.start).lerp(this.hand, progress).add(this.contactPoint);
    this.root.position.y += .19 * Math.sin(Math.PI * progress);
    if (dt > 0) this.speed.subVectors(this.root.position, this.previous).divideScalar(dt).clampLength(0, 18);
    this.acceleration = 0;
    this.flap(dt, 0, turn);
    return Math.max(0, touch.age - touch.duration) - Math.max(0, before - touch.duration);
  }

  update(dt: number, player: T.Vector3, travel: T.Vector2, fallen: boolean, gift?:T.Vector3, hover?:T.Vector3) {
    this.halo.scale.setScalar(2.5 * this.glow * dayNight.uniform.value.fairyGlowScale);
    this.time+=dt;
    if(this.touch)return this.touchShoulder(dt);
    this.shove=undefined;
    const t=this.time, stride=fallen?0:Math.min(travel.length()/8,1);
    const a=t*.76+.57*Math.sin(t*.43);
    this.target.set(player.x+1.45*Math.cos(a)+travel.x*.17,
      player.y+(fallen?.92:1.67)+.21*Math.sin(t*2.9)+.12*Math.sin(t*1.33+.4),
      player.z+.93*Math.sin(a)-.30+travel.y*.17);
    if (hover) this.target.copy(hover).add(vHover.set(.075*Math.sin(t*2.3),.070*Math.sin(t*3.3),.052*Math.cos(t*2.3)));
    // An analytic damped spring makes the fairy trail a turn and catch up without teleporting.
    const pos=this.root.position, k=4.1+stride*.9, decay=Math.exp(-k*dt);
    const previousSpeed=Math.hypot(this.speed.x,this.speed.z);
    this.target.sub(pos);
    pos.addScaledVector(this.target,1-(1+k*dt)*decay).addScaledVector(this.speed,dt*decay);
    this.speed.multiplyScalar((1-k*dt)*decay).addScaledVector(this.target,k*k*dt*decay);
    const dx=this.speed.x, dz=this.speed.z;
    const pace=Math.hypot(dx,dz);
    const heading=gift?Math.atan2(pos.x-gift.x,pos.z-gift.z):pace>.14?Math.atan2(-dx,-dz):this.yaw;
    const turn=Math.atan2(Math.sin(heading-this.yaw),Math.cos(heading-this.yaw));
    this.yaw+=turn*(-Math.expm1(-dt*4.4));
    this.acceleration=T.MathUtils.damp(this.acceleration,(pace-previousSpeed)/Math.max(dt,.001),6,dt);
    const cruise=T.MathUtils.smoothstep(pace,.7,6.2);
    const toPlayer=Math.atan2(pos.x-player.x,pos.z-player.z)-this.yaw;
    const look=Math.atan2(Math.sin(toPlayer),Math.cos(toPlayer));
    this.root.rotation.y=this.yaw;
    this.body.rotation.z=T.MathUtils.damp(this.body.rotation.z,T.MathUtils.clamp(turn*.53,-.72,.72),6,dt);
    this.body.rotation.x=T.MathUtils.damp(this.body.rotation.x,-.08-.77*cruise-.014*this.acceleration+.10*this.speed.y,7,dt);
    this.figure.pose(t,pace,this.speed.y,turn,this.acceleration,look,fallen,dt,!!gift);
    this.flap(dt,cruise,turn);
    return 0;
  }

  // Behind a push the wings stand across her back, and drive the air away.
  private flap(dt:number,cruise:number,turn:number,pushing=0) {
    this.wingPhase+=dt*(22+5*cruise+2.4*Math.max(0,this.speed.y)+1.5*Math.sin(this.time*1.7));
    for(const {pivot,side,hind} of this.wings) {
      const beat=Math.sin(this.wingPhase-(hind?.45:0));
      pivot.rotation.z=side*(.43+(.61+.10*side*Math.sin(turn))*beat);
      pivot.rotation.x=(hind?.16:.06) + .12*Math.cos(this.wingPhase) + (1.62 + .16*beat)*pushing;
    }
  }
}
