import * as THREE from "three";
import type { Figure } from "./figures";

// Flatten each posed bone along the eclipse light. A soft capsule covers the
// projected joint span, including the blade as it swings over the ground.
export class FigureShadows {
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly pose = new THREE.Object3D();
  private readonly mesh: THREE.InstancedMesh;
  private count = 0;

  constructor(scene: THREE.Scene) {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 local;
        void main(){local=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 local;
        void main(){
          float fade=1.-smoothstep(.18,1.,dot(local,local));
          gl_FragColor=vec4(.017,.012,.025,.35*fade);
        }`,
    });
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(plane, material, 320);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = -1;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  private project(p: THREE.Vector3) {
    p.x -= this.mesh.position.x + 0.57 * p.y;
    p.z -= this.mesh.position.z - 1.37 * p.y;
  }

  private segment(radius: number) {
    if (this.count >= this.mesh.instanceMatrix.count) return;
    this.project(this.a);
    this.project(this.b);
    const dx = this.b.x - this.a.x,
      dz = this.b.z - this.a.z;
    this.pose.position.set(
      (this.a.x + this.b.x) / 2,
      0.028,
      (this.a.z + this.b.z) / 2,
    );
    this.pose.rotation.y = Math.atan2(dx, dz);
    this.pose.scale.set(radius * 2, 1, Math.hypot(dx, dz) + radius * 1.75);
    this.pose.updateMatrix();
    this.mesh.setMatrixAt(this.count++, this.pose.matrix);
  }

  private figure(fig: Figure) {
    fig.root.updateWorldMatrix(true, true);
    for (const bone of fig.bones) {
      this.a.setFromMatrixPosition(bone.node.matrixWorld);
      this.b.fromArray(bone.tip).applyMatrix4(bone.node.matrixWorld);
      if (fig.beast && bone.node.name.startsWith("foot-")) {
        // The foot bone starts at the ankle. Project the heel and toe pads
        // so the contact shadow meets the ground underneath the loaded paw.
        this.a.set(0, -0.05, 0.05).applyMatrix4(bone.node.matrixWorld);
        this.b.set(0, -0.19, -0.23).applyMatrix4(bone.node.matrixWorld);
      }
      const radius = Math.min(
        0.34,
        Math.max(0.11, this.a.distanceTo(this.b) * 0.5),
      );
      this.segment(radius);
    }
    if (!fig.beast) {
      this.a.setFromMatrixPosition(fig.bladeHeel.matrixWorld);
      this.b.setFromMatrixPosition(fig.bladeTip.matrixWorld);
      this.segment(0.23);
    }
  }

  update(hero: Figure, enemies: ReadonlyArray<{ fig: Figure }>) {
    this.count = 0;
    this.mesh.position.set(hero.root.position.x, 0, hero.root.position.z);
    this.figure(hero);
    for (const enemy of enemies) this.figure(enemy.fig);
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
