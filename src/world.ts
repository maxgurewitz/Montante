import { shadowReceiver } from "./shadowReceiver";
import { canvasPressShader } from "./rewardCanvas";
import * as THREE from "three";

import { dayNight, daylightShader } from "./dayNight";
import { fairyLight, fairyLightShader } from "./fairyLight";
import { grassPigmentShader, groundSurface } from "./groundSurface";
import { referenceSeed, type Clearing } from "./worldSeed";

export const groundY = -0.035;

export interface GrassContacts {
  mesh: THREE.InstancedMesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>;
  contact: THREE.InstancedBufferAttribute;
  time: {value:number};
}

function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function grassTuft() {
  const rand = random(192);
  const positions: number[] = [], blades: number[] = [];
  for (let i = 0; i < 14; i++) {
    const angle = rand() * Math.PI * 2;
    const dx = Math.sin(angle), dz = Math.cos(angle);
    const radius = .105 * Math.sqrt(rand()), x = dx * radius, z = dz * radius;
    const h = .09 + rand() * .15, lean = .025 + rand() * .10;
    const w = .0055 + rand() * .006;
    const left = [x - dz*w, 0, z + dx*w], right = [x + dz*w, 0, z - dx*w];
    const bend = [x + dx*lean*.4, h*.75, z + dz*lean*.4];
    const tip = [x + dx*lean, h, z + dz*lean];
    const midL = [bend[0]-dz*w*.52,bend[1],bend[2]+dx*w*.52];
    const midR = [bend[0]+dz*w*.52,bend[1],bend[2]-dx*w*.52];
    positions.push(...left,...right,...midR,...left,...midR,...midL,...midL,...midR,...tip);
    const tone = rand();
    for (const light of [.32,.32,.79,.32,.79,.72,.72,.79,1])
      blades.push(tone,light);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute("bladePigment",new THREE.Float32BufferAttribute(blades,2));
  g.computeVertexNormals();
  return g;
}

export function createGround(scene: THREE.Scene, seed = referenceSeed, fairyPosition=new THREE.Vector3(0,-1000,0), hatch = new THREE.Vector4(0,0,0,0), canvasClearing = new THREE.Vector3()) {
  const { material, cover, undergrowth, understory, samplePatches, sampleSurface, lampUniforms } = groundSurface(seed,fairyPosition,hatch);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(512, 512), material);
  ground.rotation.x = -Math.PI / 2;
  ground.name = "ground";

  const cell = 8, reach = 4, patchRows = 4, maxPerPatch = 5;
  const capacity = (2*reach+1)**2 * patchRows**2 * maxPerPatch;
  const grass = new THREE.InstancedMesh(grassTuft(), new THREE.MeshBasicMaterial({side:THREE.DoubleSide}), capacity);
  const habitat = new THREE.InstancedBufferAttribute(new Float32Array(capacity*2),2);
  habitat.setUsage(THREE.DynamicDrawUsage);
  grass.geometry.setAttribute("grassSite",habitat);
  const turf:GrassContacts={mesh:grass,time:{value:0},
    contact:new THREE.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(THREE.DynamicDrawUsage)};
  grass.geometry.setAttribute("grassContact",turf.contact);
  const rootField = new THREE.Vector4(), stand = new THREE.Vector3();
  grass.material.onBeforeCompile = shader => {
    shader.uniforms.daylight=dayNight.uniform;
    shader.uniforms.imprintTime=turf.time;
    shader.uniforms.fairyPosition={value:fairyPosition};shader.uniforms.amberPosition={value:fairyLight.value.amber};
    shader.uniforms.vigilHalo={value:fairyLight.value.halo};shader.uniforms.vigilBend={value:fairyLight.value.bend};
    // The tuft geometry has baked crease shading. Use its blade orientation
    // for two-sided transmission as the light passes across the field.
    shader.fragmentShader=daylightShader+shadowReceiver+'\nvarying vec3 tuftNormal, tuftGlow, tuftPigment;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb*=tuftPigment*(daylight.ambient+daylight.direct*projectedKeyVisibility()*(.20+.60*skyDiffuse(abs(dot(normalize(tuftNormal),daylight.direction))))+tuftGlow);`);
    shader.vertexShader=grassPigmentShader+daylightShader+fairyLightShader+'attribute vec2 bladePigment,grassSite; attribute vec4 grassContact;\nuniform float imprintTime; uniform vec3 fairyPosition,amberPosition; uniform vec4 vigilHalo,vigilBend; varying vec3 tuftNormal, tuftGlow, tuftPigment;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      // The oldest outer blades bleach first, particularly in a thinning clump.
      float tone=clamp(bladePigment.x+.28*(bladePigment.y-.65),0.,1.);
      vec2 leaf=grassSite;
      leaf.x-=(1.-smoothstep(.26,.80,grassSite.x))*(.18+.30*bladePigment.x)*bladePigment.y;
      tuftPigment=grassPigment(leaf,tone)*bladePigment.y*1.12;
      mat3 basis=mat3(instanceMatrix);
      vec3 scaleSq=vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
      tuftNormal=normalize(mix(normalize(basis*(normal/scaleSq)),vec3(0.,1.,0.),.78*bent));
      vec3 leafAt=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
      tuftGlow=fairyIrradiance(fairyPosition-leafAt,tuftNormal)+amberIrradiance(amberPosition-leafAt,tuftNormal)
        +haloIrradiance(vigilHalo,vigilBend,leafAt.xz-vigilHalo.xy,leafAt.y);
      #include <project_vertex>`);
    shader.uniforms.liftOpening={value:hatch};shader.uniforms.canvasClearing={value:canvasClearing};
    // Keep tuft origins, orientation and scale in their seeded instances.
    // A tuft rooted inside the cut rides the same vertical stroke as the soil.
    shader.vertexShader=canvasPressShader+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      // A planted boot folds blades forward. Each tuft recovers on the same
      // clock as its contact in the ground, without uploading it every frame.
      float age=(imprintTime-grassContact.z)/max(.01,grassContact.w);
      vec2 push=grassContact.xy*(1.-smoothstep(.28,1.,age));
      float bent=length(push), height=transformed.y*instanceMatrix[1].y;
      vec2 side=instanceMatrix[0].xz, forward=instanceMatrix[2].xz;
      transformed.xz+=height*.86*vec2(dot(push,side)/dot(side,side),dot(push,forward)/dot(forward,forward));
      transformed.y*=1.-.86*bent;
      vec2 rootXZ=instanceMatrix[3].xz;
      if(liftOpening.w>0. && distance(rootXZ,liftOpening.xy)<liftOpening.z){
        transformed.y+=liftOpening.w/length(instanceMatrix[1].xyz);
      }else if(canvasClearing.z>0.){
        transformed.y=mix(transformed.y,-.035,canvasPress(rootXZ,.12));
      }
    `);
  };
  grass.name = "dead grass";
  grass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  grass.frustumCulled = false;
  scene.add(ground, grass);
  let lastX = Infinity, lastZ = Infinity;
  const tuft = new THREE.Object3D();
  let clearing:Clearing|undefined;
  const retained:{matrix:THREE.Matrix4; growth:number; gold:number}[]=[];
  function update(x: number, z: number) {
    const cx = Math.floor(x/cell), cz = Math.floor(z/cell);
    if (cx === lastX && cz === lastZ) return;
    lastX = cx; lastZ = cz;
    ground.position.set(cx*cell, groundY, cz*cell);
    cover.update(cx*cell,cz*cell);
    let count = 0;
    if(clearing && Math.abs(clearing.x-x)<reach*cell && Math.abs(clearing.z-z)<reach*cell){
      for(const {matrix,growth,gold} of retained){
        habitat.setXY(count,growth,gold);
        grass.setMatrixAt(count++,matrix);
      }
    }
    for (let b = cz-reach; b <= cz+reach; b++) {
      for (let a = cx-reach; a <= cx+reach; a++) {
        const rand = random(Math.imul(a,73856093) ^ Math.imul(b,19349663) ^ seed ^ 271883);
        rand();
        for (let p = 0; p < patchRows**2; p++) {
          const px=(a+(p%patchRows+rand())/patchRows)*cell;
          const pz=(b+(Math.floor(p/patchRows)+rand())/patchRows)*cell;
          if (rand() > cover.tuftDensity(px,pz)) continue;
          cover.sample(px,pz,rootField);
          samplePatches(px,pz,rootField,stand);
          const spread=.34+rand()*.64, angle=rand()*Math.PI;
          const tufts=1+Math.round((maxPerPatch-1)*stand.x);
          for (let i = 0; i < tufts; i++) {
            const u = (rand()-rand())*spread*1.6, v = (rand()-rand())*spread*.7;
            tuft.position.set(px+u*Math.cos(angle)-v*Math.sin(angle), groundY,
              pz+u*Math.sin(angle)+v*Math.cos(angle));
            tuft.rotation.y = rand()*Math.PI*2;
            const size=.58+rand()*.8;
            if(clearing?.contains(tuft.position.x,tuft.position.z) || count===capacity)continue;
            if(cover.pondDepth && cover.pondDepth(tuft.position.x,tuft.position.z)>-.85)continue;
            cover.sample(tuft.position.x,tuft.position.z,rootField);
            samplePatches(tuft.position.x,tuft.position.z,rootField,stand);
            // Green hummocks stand up; the same blades lie flatter and
            // expose their straw ends around a worn patch.
            const width=size*(.86+.32*stand.x);
            tuft.scale.set(width,size*(.38+1.02*stand.x),width);
            tuft.updateMatrix();
            habitat.setXY(count,stand.x,stand.y);
            grass.setMatrixAt(count++,tuft.matrix);
          }
        }
      }
    }
    grass.count = count;
    grass.instanceMatrix.needsUpdate = true;
    habitat.needsUpdate = true;
  }
  function setSeed(next:number,area?:Clearing){
    if(next===seed && !clearing && !area)return;
    clearing=area;
    retained.length=0;
    if(area){
      const m=new THREE.Matrix4();
      for(let i=0;i<grass.count;i++){
        grass.getMatrixAt(i,m);
        if(area.contains(m.elements[12],m.elements[14]))
          retained.push({matrix:m.clone(),growth:habitat.getX(i),gold:habitat.getY(i)});
      }
    }
    // Refill the current cell in place. Footsteps, shadows and the lift
    // still refer to these same samplers, textures and grass instances.
    seed=next;
    cover.setSeed(seed,area);
    lastX=lastZ=Infinity;
  }
  function setPonds(depth?: (x:number,z:number)=>number){
    if(!depth && !cover.pondDepth)return;
    cover.setPonds(depth);
    lastX=lastZ=Infinity;
  }
  return {update,setSeed,setPonds,sampleSurface,lampUniforms,material,turf,undergrowth,understory,cover,samplePatches,hatch,canvasClearing};
}
