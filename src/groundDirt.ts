import * as T from "three";
import { seasonShader, snowCovers, winter } from "./season";
import { groundY } from "./world";
import { greatbow } from "./bestiary";
import { dayNight, daylightShader } from "./dayNight";
import { stanceFraction, sprintSpeed, type RunPose } from "./motion";

const capacity = 384;
const tau = Math.PI * 2;

// World-space launches keep old dust hanging over the ground when the player turns.
export type PawContact = "step" | "push" | "land";

export class GroundDirt {
  wet?: (x:number,z:number)=>boolean;
  // How high a stone stands here, and whether snow lies on it.
  stone?: (x:number,z:number)=>{high:number;snowy:boolean}|undefined;
  readonly mesh: T.Mesh;
  private launch = new T.InstancedBufferAttribute(
    new Float32Array(capacity * 4),
    4,
  ).setUsage(T.DynamicDrawUsage);
  private velocity = new T.InstancedBufferAttribute(
    new Float32Array(capacity * 4),
    4,
  ).setUsage(T.DynamicDrawUsage);
  private shape = new T.InstancedBufferAttribute(
    new Float32Array(capacity * 4),
    4,
  ).setUsage(T.DynamicDrawUsage);
  private index = 0;
  private readonly sweepCarry = [0, 0, 0];
  private readonly from = new T.Vector3();
  private readonly to = new T.Vector3();
  private time = 0;
  private drawnUntil = 0;
  private wasPushing = [false, false];
  private wasPlanting = false;
  private plantFired = false;
  private plumeDistance = 0;
  private nextScrapeAt = 0;
  private shear = new T.Vector2();
  private prevV = new T.Vector2();
  private reaction = new T.Vector2();
  private direction = new T.Vector2();
  private toe = new T.Vector3();
  readonly boots: readonly T.Object3D[];
  constructor(root: T.Group) {
    this.boots = ["foot-left", "foot-right"].map(
      (name) => root.getObjectByName(name)!,
    );
    const geom = new T.InstancedBufferGeometry();
    geom.setIndex([0, 1, 2, 0, 2, 3]);
    geom.setAttribute(
      "position",
      new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
    );
    geom.setAttribute("launch", this.launch);
    geom.setAttribute("v0", this.velocity);
    geom.setAttribute("shape", this.shape);
    geom.instanceCount = capacity;
    const material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { daylight:dayNight.uniform, now: { value: 0 }, floorY: { value: groundY }, snowCover: winter.cover, seasonTurn: winter.turn },
      vertexShader: `
        ${daylightShader}
        ${seasonShader}
        attribute vec4 launch,shape,v0; // v0.w tells whether it came out of snow
        uniform float now,floorY;
        varying vec2 uvD;varying vec3 tone;varying float dust,alpha,eddy;
        void main(){
          float t=now-launch.w;dust=step(.5,shape.z);float life=mix(.48+.24*shape.y,.58+.35*shape.y,dust);
          if(t<0.||t>life){gl_Position=vec4(2.,2.,2.,1.);return;}
          vec3 p=launch.xyz;
          float drag=mix(1.5,4.2,dust);
          vec2 drift=v0.xz*(1.-exp(-drag*t))/drag;
          eddy=min(1.,abs(shape.w));
          if(shape.w!=0.){
            float turn=shape.w*t;
            drift=cos(turn)*drift+sin(turn)*vec2(drift.y,-drift.x);
          }
          p.xz+=drift;
          p.y+=mix(v0.y*t-6.3*t*t,v0.y*(1.-exp(-3.3*t))/3.3+.05*t,dust);
          if(shape.z>1.5)p.y-=.48*t*t;
          float size=shape.x*mix(1.-.25*t/life,1.+2.5*t/life,dust);
          // A large puff rolls over the ground, which would cut it in half.
          p.y=max(p.y,floorY+(shape.z>2.5 ? .72*size : .008));
          vec4 eye=viewMatrix*vec4(p,1.);
          float a=shape.y*13.+t*(1.-dust)*7.;
          uvD=position.xy;eye.xy+=mat2(cos(a),sin(a),-sin(a),cos(a))*(uvD*vec2(1.,mix(.63,.85,dust))*size);
          gl_Position=projectionMatrix*eye;
          tone=mix(vec3(.040,.018,.009),vec3(.15,.079,.039),shape.y*.75+.24*dust);
          tone+=abs(shape.w)*vec3(.066,.054,.038)*dust;
          if(shape.z>2.5)tone+=vec3(.132,.096,.058);
          // Where snow lies, boots throw up powder instead of soil.
          if(snowCover*v0.w>0.)tone=mix(tone,mix(vec3(.27,.285,.30),vec3(.34,.375,.42),dust)+.07*shape.y,winterPart(seasonTurn.w==0. ? 0. : seasonAge(launch.xz),vec2(1.6,2.),vec2(.4,.9)));
          tone*=daylight.ambient+daylight.direct*(.25+.50*daylight.direction.y);
          alpha=(1.-smoothstep(life*.34,life,t))*mix(.98,.42,dust);
          if(shape.z<0.){
            // Reuse airborne grit slots for backlit spray. Retire each bead
            // as it hits the surface rather than leaving it on the bottom.
            tone=mix(daylight.zenith,daylight.ambient,.57)+daylight.direct*(.18+.52*shape.y);
            alpha*=.76*smoothstep(floorY+.09,floorY+.16,p.y);
          }
        }`,
      fragmentShader: `
        varying vec2 uvD;varying vec3 tone;varying float dust,alpha,eddy;
        void main(){
          float r=length(uvD);
          if(eddy>0.)r+=eddy*.11*sin(7.*uvD.x+3.*uvD.y)*sin(5.*uvD.y-2.*uvD.x);
          float w=mix(1.-smoothstep(.68,.93,r+.12*uvD.x*uvD.y),exp(-3.4*r*r)*(1.-smoothstep(.68,1.,r)),dust);
          if(w*alpha<.014)discard;
          gl_FragColor=vec4(tone*mix(.84+.26*(uvD.y-uvD.x),1.,dust),alpha*w);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new T.Mesh(geom, material);
    this.mesh.frustumCulled = false;
    this.reset();
  }
  reset() {
    for (let i = 0; i < capacity; i++) this.launch.setW(i, -10);
    this.launch.needsUpdate = true;
    this.index = 0;
    this.time = 0;
    this.drawnUntil = 0;
    this.wasPushing.fill(false);
    this.sweepCarry.fill(0);
    this.wasPlanting = false;
    this.plumeDistance=0;
    this.plantFired = false;
    this.prevV.set(0, 0);
    this.reaction.set(0, 0);
    this.mesh.visible = false;
  }
  bootContact(foot:number){
    return this.boots[foot].localToWorld(this.toe.set(0,-.045,-.11));
  }
  private burst(foot: number, dir: T.Vector2, strength: number, skid: boolean) {
    this.bootContact(foot);
    if (this.toe.y > groundY + 0.22 + (this.stone?.(this.toe.x, this.toe.z)?.high ?? 0)) return false;
    this.stepDust(dir,strength,skid);
    return true;
  }
  private stepDust(dir: T.Vector2, strength: number, skid: boolean, scale = 1) {
    const count = Math.round(2 + strength * (skid ? 17 : 10));
    for (let n = 0; n < count; n++) {
      const dust = n % 3 === 0,
        seed = Math.random(),
        side = (Math.random() - 0.5) * (skid ? 1.9 : 1.25);
      const speed = (0.23 + strength * 2.9) * (0.5 + seed * 0.75);
      this.scatter(
        this.toe.x + (Math.random() - 0.5) * 0.08,
        this.toe.z + (Math.random() - 0.5) * 0.08,
        (dir.x - dir.y * side) * speed,
        (dust ? 0.36 : 0.74) +
          strength * (dust ? 0.95 : 2) * (0.45 + Math.random() * 0.7),
        (dir.y + dir.x * side) * speed,
        (dust ? 0.047 : 0.019) * scale * (1 + strength) * (0.68 + seed * 0.7),
        seed,
        dust ? 1 : 0,
      );
    }
  }
  catchStep(foot: number, direction: T.Vector2, weight: number) {
    this.burst(foot,direction,.19+.40*weight,false);
  }
  pushOff(foot: number, vx: number, vz: number) {
    this.bootContact(foot);
    this.leapDust(vx, vz, false);
    return this.toe;
  }
  land(vx: number, vz: number) {
    // The backstep catches on its rear boot; a running leap can land on either.
    this.boots[0].localToWorld(this.toe.set(0, -0.045, -0.11));
    this.boots[1].localToWorld(this.to.set(0, -0.045, -0.11));
    if (this.to.y < this.toe.y) this.toe.copy(this.to);
    this.leapDust(vx, vz, true);
    return this.toe;
  }
  pawContact(point: T.Vector3, kind: PawContact, yaw: number, pace: number) {
    this.toe.copy(point);
    const x = Math.sin(yaw), z = Math.cos(yaw);
    if (kind === "step") {
      this.direction.set(x,z);
      this.stepDust(this.direction,0.44+0.55*Math.min(1,pace/6),false,1.75);
    } else {
      // Each planted paw gets its own burst from the shared particle pool.
      this.leapDust(-x*pace,-z*pace,kind === "land",1.65);
    }
  }
  // Many contacts share the particle budget. A palm knocks one small
  // clod loose, while the abdomen rolls dirt out along both edges.
  crawl(point:T.Vector3,direction:T.Vector3,pace:number,scale:number,hand:boolean) {
    const force=Math.min(1.25,pace/10);
    const {x,z}=direction;
    for(let i=0;i<(hand?1:2);i++) {
      const seed=Math.random(), side=i*2-1;
      const offset=hand ? 0 : side*scale*(.58+.22*seed);
      const drift=hand ? 1.1*(seed-.5) : side*(.8+force*(1.75+seed));
      const drag=(.45+force*1.84)*(.7+.5*seed);
      const clod=hand && seed<.45;
      this.scatter(point.x+z*offset,point.z-x*offset,
        z*drift-x*drag,(clod ? 1.68 : 1.14)*(.36+force)*(.66+.86*seed),-x*drift-z*drag,
        (clod ? .038 : hand ? .176 : .289)*scale*(.58+.68*force)*(.77+.48*seed),
        seed,clod ? 0 : 3,clod ? 0 : side*.79);
    }
  }
  arrowPass(from:T.Vector3, to:T.Vector3, start:number, end:number) {
    const spacing=.38, reach=1.9, distance=end-start;
    if(distance<=0 || Math.min(from.y,to.y)>=groundY+reach)return;
    const dx=to.x-from.x, dz=to.z-from.z, tx=dx/distance, tz=dz/distance;
    // Sample by distance so each arrow leaves its own continuous track at any frame rate.
    for(let i=Math.floor(start/spacing)+1;i<=Math.floor(end/spacing);i++){
      const t=(i*spacing-start)/distance;
      const height=T.MathUtils.lerp(from.y,to.y,t)-groundY;
      const pressure=1-T.MathUtils.smoothstep(height,.24,reach);
      if(pressure<.07)continue;
      for(const side of [-1,1]){
        const seed=Math.random(), spread=side*(.06+.15*seed);
        const lateral=side*(.7+1.8*pressure)*(.7+.5*seed);
        const dust=(i+side)%5!==0;
        this.scatter(from.x+t*dx-tz*spread,from.z+t*dz+tx*spread,
          tx*1.25-tz*lateral,(.45+seed)*pressure, tz*1.25+tx*lateral,
          (dust ? .14 : .034)*pressure*(.85+.4*seed),seed,dust ? 2 : 0);
      }
    }
  }
  projectileImpact(point:T.Vector3, travel:T.Vector3, arrow:boolean) {
    if(arrow){
      // The broadhead excavates a forward fan of heavy spoil. Fine soil
      // rolls out lower and wider around the same point of penetration.
      this.direction.set(travel.x,travel.z).normalize();
      const steepness = Math.min(1, Math.max(0, -travel.y)/Math.max(1,travel.length()));
      const turn = Math.random()*tau;
      for (let i=0; i<76; i++) {
        const seed=Math.random(), angle=turn+i*2.39996+.28*Math.random();
        const x=Math.cos(angle), z=Math.sin(angle), clod=i%3===0, column=i%3===1;
        const lowDust = !clod && !column;
        const radius=lowDust ? greatbow.blastRadius*(.12+.63*Math.sqrt(seed)) : .025+.14*seed;
        const spread=(column ? 1.1 : clod ? 3.2 : 3.6)*(.52+seed);
        const throwAlong=(clod ? 3.5 : column ? 2.0 : 1.35)*(1-.65*steepness);
        const rise=(clod ? 4.1 : column ? 4.9 : 1.35)*(.59+.78*seed)+steepness;
        this.scatter(point.x+radius*x,point.z+radius*z,
          spread*x+throwAlong*this.direction.x,rise,spread*z+throwAlong*this.direction.y,
          (clod ? .066 : column ? .26 : .32)*(.65+.72*seed),seed,clod ? 0 : 2, clod ? 0 : .85*z);
      }
      return;
    }
    // A blunt landing lifts earth around the contact patch and carries it downrange.
    const fall=T.MathUtils.clamp(-travel.y/8,0,1);
    const count=14+Math.round(6*fall), turn=Math.random()*tau;
    for(let i=0;i<count;i++){
      const seed=Math.random(), angle=turn+tau*(i+Math.random()*.6)/count;
      const x=Math.cos(angle), z=Math.sin(angle), dust=i%3!==0;
      const radius=.025+.085*seed, spread=(.85+1.2*fall)*(.6+.8*seed);
      this.scatter(point.x+x*radius,point.z+z*radius,
        x*spread+travel.x*.09,(dust ? 1.05 : 1.8)+fall*(.75+seed),z*spread+travel.z*.09,
        dust ? .14+.075*seed : .027+.018*seed,seed,dust ? 2 : 0,dust ? .8*z : 0);
    }
  }
  fangStrike(at:T.Vector3, previous:T.Vector3){
    this.toe.copy(at);
    this.direction.set(at.x-previous.x,at.z-previous.z).normalize();
    this.stepDust(this.direction,.98,true,1.7);
  }
  private leapDust(vx: number, vz: number, landing: boolean, scale = 1) {
    const strength =
      0.75 + 0.35 * Math.min(1, Math.hypot(vx, vz) / sprintSpeed);
    this.direction.set(vx, vz).normalize();
    const count = landing ? 42 : 28;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * tau,
        x = Math.cos(angle),
        z = Math.sin(angle);
      const seed = Math.random(),
        dust = i % 4 !== 0,
        radius = scale*(0.05 + seed * (landing ? 0.29 : 0.14));
      const spread =
        (landing ? 3.8 : 1.65) * (0.35 + Math.random() * 0.8) * strength;
      const drift = (landing ? 0.8 : -3.0) * strength;
      this.scatter(
        this.toe.x + x * radius,
        this.toe.z + z * radius,
        x * spread + this.direction.x * drift,
        (dust ? 0.85 : 1.6) + Math.random() * (landing ? 2.0 : 1.55),
        z * spread + this.direction.y * drift,
        (dust ? 0.085 : 0.022) * (0.8 + seed * 0.7) * strength * scale,
        seed,
        dust ? 2 : 0,
      );
    }
  }
  bodyImpact(point:T.Vector3,velocity:T.Vector3,strength:number){
    const drift=Math.min(.48,2/Math.max(1,Math.hypot(velocity.x,velocity.z)));
    for(let i=0;i<6+strength*23;i++){
      const angle=Math.random()*tau, x=Math.cos(angle), z=Math.sin(angle);
      const seed=Math.random(), dust=i%5!==0;
      const radius=(.12+.31*seed)*strength;
      const spread=(.35+2.6*seed)*strength;
      this.scatter(point.x+x*radius,point.z+z*radius,
        x*spread+velocity.x*drift,(.46+1.45*Math.random())*strength,z*spread+velocity.z*drift,
        (dust?.15:.025)*(.55+.65*strength)*(.65+seed*.72),seed,dust?2:0);
    }
  }
  slam(point: T.Vector3, damageRadius = 0) {
    for (let i = 0; i < 80; i++) {
      const az = Math.random() * tau,
        power = Math.random(),
        r = damageRadius > 0 && i % 3 === 0 ? damageRadius * Math.sqrt(power) : 0.04 + 0.25 * power;
      const x = Math.cos(az),
        z = Math.sin(az),
        dust = i % 3 !== 0;
      this.scatter(
        point.x + x * r,
        point.z + z * r,
        x * (1.8 + 6 * power),
        1.4 + Math.random() * (dust ? 3.8 : 5.2),
        z * (1.8 + 6 * power),
        dust ? 0.11 + 0.1 * power : 0.025 + 0.025 * power,
        Math.random(),
        dust ? 2 : 0,
      );
    }
  }
  // Something light goes along with the air.
  waft(x: number, z: number, vx: number, vz: number, force: number) {
    const seed = Math.random(), dust = seed > .22;
    this.scatter(x, z, vx, (dust ? .35 + .5 * seed : 1.1 + 4 * seed) * force, vz, (dust ? .09 + .13 * seed : .025 + .02 * Math.random()) * (.6 + .4 * force), seed, dust ? 2 : 0, 0);
  }
  // Dry dust that shaken or breaking ground lets go, in soft pale puffs.
  puff(x: number, z: number, vx: number, vz: number, force: number) {
    const seed = Math.random();
    this.scatter(x, z, vx, (.5 + 1.1 * seed) * force, vz, (.13 + .20 * Math.random()) * (.4 + force), seed, 3, .8 * (Math.random() - .5));
  }
  bombBurst(center: T.Vector3, damageRadius: number, staggerRadius: number) {
    this.waveCrest(center, .4 * damageRadius, damageRadius);
    this.waveCrest(center, staggerRadius, staggerRadius);
    this.toe.copy(center);
    this.leapDust(0, -4, true, 1.1 * damageRadius);
  }
  waveCrest(center: T.Vector3, radius: number, limit: number) {
    const count = Math.ceil(6 + 2.4 * radius), turn = Math.random() * tau;
    for (let i=0;i<count;i++) {
      const az = turn + (i + Math.random()*.55)*tau/count, x=Math.cos(az), z=Math.sin(az);
      const speed = 1.2 + 2.6 * (1-radius/limit) + Math.random();
      const grit = i%4===0, r = radius + (Math.random()-.5)*.16;
      this.scatter(center.x+x*r,center.z+z*r,x*speed,.40+Math.random()*1.85,z*speed,
        grit ? .027 : .12+.13*Math.random(), Math.random(),grit ? 0 : 2);
    }
  }
  private scatter(
    x: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    seed: number,
    kind: number,
    curl = 0,
  ) {
    const stone=this.stone?.(x,z), high=stone?.high ?? 0;
    // A bare stone gives little but what the sole brought along.
    if(high>.03 && !stone!.snowy && seed>.3)return;
    const i = this.index;
    this.index = (i + 1) % capacity;
    if(this.wet?.(x,z)){
      size=Math.min(.055,size*(kind>0 ? .29 : .88));
      vy=Math.max(1,vy*1.15);
      kind=-1;
    }
    this.launch.setXYZW(i, x, groundY + high + (kind<0 ? .112 : .03), z, this.time);
    this.velocity.setXYZW(i, vx, vy, vz, Number(high>.03 ? stone!.snowy : snowCovers(x, z)));
    this.shape.setXYZW(i, size, seed, kind, curl);
    this.launch.needsUpdate =
      this.velocity.needsUpdate =
      this.shape.needsUpdate =
        true;
    this.drawnUntil = this.time + 1.2;
    this.mesh.visible = true;
  }
  // Project the moving blade onto the ground. Accumulate swept distance so
  // faster frame rates produce the same amount of grit along the same arc.
  bladeSweep(
    oldHeel: T.Vector3,
    oldTip: T.Vector3,
    heel: T.Vector3,
    tip: T.Vector3,
    dt: number,
    spin = 0,
    carry=this.sweepCarry,
    scale=1,
  ) {
    const gale = Math.abs(spin);
    // The revolving edge draws soil along its path and fans it away from the grip.
    const radialX = tip.x - heel.x, radialZ = tip.z - heel.z;
    const outward = gale / Math.max(.01, Math.hypot(radialX, radialZ));
    for (let lane = 0; lane < carry.length; lane++) {
      const along = 0.48 + 0.25 * lane;
      const a = this.from.lerpVectors(oldHeel, oldTip, along);
      const b = this.to.lerpVectors(heel, tip, along);
      const dx = b.x - a.x,
        dz = b.z - a.z,
        travel = Math.hypot(dx, dz);
      if (travel < 0.0001) continue;
      const height = Math.max(0, (a.y + b.y) * 0.5 - groundY);
      const pressure =
        (1 - T.MathUtils.smoothstep(height, 0.35*scale + gale, 1.95*scale + 1.3*gale)) *
        T.MathUtils.smoothstep(travel / dt, 2.2, 14);
      const swept = travel * pressure * scale;
      // Reserve room in the shared pool for footfalls and simultaneous impacts.
      const density = T.MathUtils.lerp(swept * 5.5, Math.min(swept * 10.5, 120 * dt), gale);
      if (density <= 0) continue;
      const carried = carry[lane],
        count = Math.floor(carried + density);
      carry[lane] = carried + density - count;
      const tx = dx / travel,
        tz = dz / travel;
      for (let j = 0; j < count; j++) {
        const u = (1 - carried + j) / density;
        const seed = Math.random(),
          cross = (Math.random() - 0.5) * (0.3 + 0.34 * pressure + .9 * gale);
        const x = a.x + dx * u - tz * cross,
          z = a.z + dz * u + tx * cross;
        const speed = (0.75 + 2.5 * pressure + 2.8 * gale) * (0.62 + 0.65 * seed);
        const dust = Math.random() < 0.56 + .18 * gale;
        const fan = outward * (1.4 + 2.4 * seed);
        this.scatter(
          x,
          z,
          (tx - tz * cross) * speed + radialX * fan,
          (dust ? 0.55 : 0.9) + pressure * (0.85 + seed) + gale * (1.2 + 2.3 * seed),
          (tz + tx * cross) * speed + radialZ * fan,
          (dust ? 0.085 + .12 * gale : 0.023 + .008 * gale) * (0.65 + 0.75 * seed) * (1 + 0.5 * pressure),
          seed,
          dust ? 2 : 0,
          dust ? spin * (.7 + .55 * seed) : 0,
        );
      }
    }
  }
  // Snow that something ploughs up: lumps that fall back, and a veil of powder.
  powder(x: number, z: number, dx: number, dz: number, force: number, count: number) {
    for (let i = 0; i < count; i++) {
      const seed = Math.random(), side = 2 * Math.random() - 1, lump = i % 3 === 0;
      const along = (1.1 + 3.6 * force) * (.5 + .8 * seed), aside = side * (.35 + 1.5 * force);
      this.scatter(x + .12 * side * dz, z - .12 * side * dx, dx * along - dz * aside, (lump ? 2.1 : 1.8) * (.5 + 1.5 * force) * (.6 + .8 * Math.random()),
        dz * along + dx * aside, (lump ? .036 : .15) * (.6 + .8 * seed) * (.6 + .8 * force), seed, lump ? 0 : 2);
    }
  }
  beginCut() {
    this.sweepCarry.fill(0);
  }
  update(dt: number, v: T.Vector2, input: T.Vector2, gait: RunPose, grounded = true, winged = false) {
    this.time += dt;
    const pace = v.length() / sprintSpeed;
    const speed = Math.min(1, pace),
      plant = gait.plant;
    // Soil gets the opposite impulse to the runner. Keep the incoming
    // heading until the outside boot has actually taken the turn's load.
    if (plant && !this.wasPlanting) {
      this.shear
        .copy(this.prevV)
        .normalize()
        .sub(this.direction.copy(input).normalize())
        .normalize();
      this.plantFired = false;
      this.nextScrapeAt = 0;
    }
    if (grounded && plant) {
      const entryPace = plant.entrySpeed / sprintSpeed;
      const spacing = .32 / Math.max(.65,entryPace);
      const strength = .55*entryPace + .45*pace + .12*Math.min(plant.distance,8);
      if (!this.plantFired && plant.weight > .7*plant.load) {
        this.plantFired = this.burst(plant.foot,this.shear,strength*plant.load,true);
        this.nextScrapeAt = plant.distance + spacing;
      } else if (this.plantFired && (gait.skid ?? 0) > .12 && plant.distance >= this.nextScrapeAt) {
        this.burst(plant.foot,this.shear,.65*strength*(gait.skid ?? 0),false);
        this.nextScrapeAt = plant.distance + spacing;
      }
    }
    this.reaction.lerp(
      this.direction
        .copy(this.prevV)
        .sub(v)
        .multiplyScalar(1 / Math.max(0.001, dt)),
      1 - Math.exp(-dt * 12),
    );
    for (let foot = 0; foot < 2; foot++) {
      const cycle = (gait.phase / tau + foot * 0.5) % 1;
      const contact = stanceFraction(speed);
      const pushing = cycle >= contact * 0.74 && cycle < contact;
      if (grounded && pushing && !this.wasPushing[foot] && !plant && speed > 0.055) {
        this.direction
          .copy(v)
          .multiplyScalar(-1)
          .addScaledVector(this.reaction, 0.35)
          .normalize();
        const sprint = T.MathUtils.smoothstep(pace,.70,1);
        const excess = T.MathUtils.smoothstep(pace,1,1.40);
        this.burst(foot, this.direction, speed + .43*sprint + .69*excess, false);
      }
      this.wasPushing[foot] = pushing;
    }
    const overdrive=winged && grounded && !plant ? T.MathUtils.smootherstep(pace,1.04,1.4) : 0;
    if(overdrive){
      this.plumeDistance+=v.length()*dt*overdrive;
      if(this.plumeDistance>=.24){
        this.plumeDistance%=.24;
        const foot=(gait.phase%tau)<Math.PI?0:1;
        this.bootContact(foot);
        const dx=v.x/v.length(),dz=v.y/v.length();
        for(let i=0;i<4;i++){
          const seed=Math.random(),spread=(Math.random()-.5)*1.7;
          this.scatter(this.toe.x-.12*dx,this.toe.z-.12*dz,
            -dx*(1.6+2.6*seed)+dz*spread,.43+.83*seed,
            -dz*(1.6+2.6*seed)-dx*spread,(.08+.067*seed)*overdrive,seed,1);
        }
      }
    } else this.plumeDistance=0;
    this.wasPlanting = !!plant;
    this.prevV.copy(v);
    (this.mesh.material as T.ShaderMaterial).uniforms.now.value = this.time;
    this.mesh.visible = this.time < this.drawnUntil;
  }
}
