import * as THREE from "three";

export const groundY = -0.035;

export function createGround(scene: THREE.Scene) {
  // Wider than the camera's far clip, and centered on the player each frame.
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(512, 512),
    new THREE.MeshBasicMaterial({ color: 0x4d4644 }),
  );
  ground.name = "ground";
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = groundY;
  scene.add(ground);
  return ground;
}
