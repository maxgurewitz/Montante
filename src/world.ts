import * as THREE from "three";

export const groundY = -0.035;

function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// A mipmapped soil tile keeps the fine grit stable as the camera moves.
function soil() {
  const rand = random(7189);
  const n = 512;
  const pixels = new Uint8Array(n * n * 4);
  const layers = [4, 16, 64].map(size => {
    const grid = Float32Array.from({ length: size * size }, rand);
    return (x: number, y: number) => {
      const u = x * size / n, v = y * size / n;
      const ix = Math.floor(u), iy = Math.floor(v);
      const at = (a: number, b: number) => grid[(b % size) * size + a % size];
      const s = THREE.MathUtils.smoothstep(u - ix, 0, 1);
      const t = THREE.MathUtils.smoothstep(v - iy, 0, 1);
      return THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(at(ix, iy), at(ix + 1, iy), s),
        THREE.MathUtils.lerp(at(ix, iy + 1), at(ix + 1, iy + 1), s), t);
    };
  });
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const grit = rand();
      const shade = 37 * layers[0](x,y) + 24 * layers[1](x,y) +
        19 * layers[2](x,y) + 22 * grit + (grit > .978 ? 21 : 0);
      const i = 4 * (n * y + x);
      pixels[i] = 22 + shade * .80;
      pixels[i+1] = 12 + shade * .56;
      pixels[i+2] = 8 + shade * .38;
      pixels[i+3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, n, n);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function grassTuft() {
  const rand = random(192);
  const positions: number[] = [], colors: number[] = [];
  const color = new THREE.Color();
  for (let i = 0; i < 14; i++) {
    const angle = rand() * Math.PI * 2;
    const dx = Math.sin(angle), dz = Math.cos(angle);
    const radius = .105 * Math.sqrt(rand()), x = dx * radius, z = dz * radius;
    const h = .09 + rand() * .18, lean = .04 + rand() * .15;
    const w = .011 + rand() * .009;
    const left = [x - dz*w, 0, z + dx*w], right = [x + dz*w, 0, z - dx*w];
    const bend = [x + dx*lean*.4, h*.75, z + dz*lean*.4];
    const tip = [x + dx*lean, h, z + dz*lean];
    const mid = [bend[0]+dz*w*.75, bend[1], bend[2]-dx*w*.75];
    positions.push(...left,...right,...mid,...left,...mid,...bend,...bend,...mid,...tip);
    const straw = color.setHex(rand() > .5 ? 0xb19b6d : 0x96815d);
    for (const light of [.28,.28,.75,.28,.75,.7,.7,.75,1])
      colors.push(straw.r*light, straw.g*light, straw.b*light);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  return g;
}

export function createGround(scene: THREE.Scene) {
  const map = soil();
  const tile = 9;
  map.repeat.setScalar(512 / tile);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(512, 512),
    new THREE.MeshBasicMaterial({ map }));
  ground.rotation.x = -Math.PI / 2;
  ground.name = "ground";

  const cell = 8, reach = 4, maxTufts = 32;
  const grass = new THREE.InstancedMesh(grassTuft(), new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide,
  }), (2*reach+1)**2 * maxTufts);
  grass.name = "dead grass";
  grass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  grass.frustumCulled = false;
  scene.add(ground, grass);
  let lastX = Infinity, lastZ = Infinity;
  const tuft = new THREE.Object3D();
  return (x: number, z: number) => {
    const cx = Math.floor(x/cell), cz = Math.floor(z/cell);
    if (cx === lastX && cz === lastZ) return;
    lastX = cx; lastZ = cz;
    ground.position.set(cx*cell, groundY, cz*cell);
    map.offset.set(cx*cell/tile % 1, -cz*cell/tile % 1);
    let count = 0;
    for (let b = cz-reach; b <= cz+reach; b++) {
      for (let a = cx-reach; a <= cx+reach; a++) {
        const rand = random(Math.imul(a,73856093) ^ Math.imul(b,19349663) ^ 271883);
        rand();
        const patches = Math.floor(rand()*3);
        for (let p = 0; p < patches; p++) {
          const px = (a+rand())*cell, pz = (b+rand())*cell;
          const spread = .45 + rand()*1.15, angle = rand()*Math.PI;
          const tufts = 5 + Math.floor(rand()*12);
          for (let i = 0; i < tufts; i++) {
            const u = (rand()-rand())*spread*1.6, v = (rand()-rand())*spread*.7;
            tuft.position.set(px+u*Math.cos(angle)-v*Math.sin(angle), groundY,
              pz+u*Math.sin(angle)+v*Math.cos(angle));
            tuft.rotation.y = rand()*Math.PI*2;
            tuft.scale.setScalar(.58 + rand()*.8);
            tuft.updateMatrix();
            grass.setMatrixAt(count++,tuft.matrix);
          }
        }
      }
    }
    grass.count = count;
    grass.instanceMatrix.needsUpdate = true;
  };
}
