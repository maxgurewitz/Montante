import * as T from "three";

// A phone's driver finishes a shader only when something is first drawn with
// it, however long ago it was linked. So everything that a run can put in the
// picture is drawn once behind the loading screen. These show what is hidden
// or empty for that one draw.

// Show everything under this object. Returns the way back.
export function reveal(root: T.Object3D): () => void {
  const undo: (() => void)[] = [];
  root.traverse(object => {
    const { visible, frustumCulled } = object;
    undo.push(() => { object.visible = visible; object.frustumCulled = frustumCulled; });
    object.visible = true;
    object.frustumCulled = false;
    if (object instanceof T.InstancedMesh && !object.count) {
      object.count = 1;
      undo.push(() => { object.count = 0; });
    }
    const geometry = (object as Partial<T.Mesh>).geometry;
    if (!geometry) return;
    const { start, count } = geometry.drawRange;
    if (!count) {
      geometry.setDrawRange(0, Infinity);
      undo.push(() => geometry.setDrawRange(start, count));
    }
    if (geometry instanceof T.InstancedBufferGeometry && geometry.instanceCount === 0) {
      geometry.instanceCount = 1;
      undo.push(() => { geometry.instanceCount = 0; });
    }
  });
  // The same geometry can hang in several places. Go back in reverse.
  return () => { for (const step of undo.reverse()) step(); };
}

// Everything under this object that is drawn, and a way to draw only a few of
// it. What stands above them, and the lights, stay as they are.
export function castOf(root: T.Object3D) {
  const cast: T.Object3D[] = [], masks: number[] = [];
  root.traverse(object => { if ((object as Partial<T.Mesh>).geometry) { cast.push(object); masks.push(object.layers.mask); } });
  return {
    cast,
    only(few: readonly T.Object3D[]) {
      const shown = new Set(few);
      cast.forEach((object, i) => { object.layers.mask = shown.has(object) ? masks[i] : 0; });
    },
    all() { cast.forEach((object, i) => { object.layers.mask = masks[i]; }); },
  };
}

// A bare stage with the light and air of the real one. Three builds another
// program for another number of lights, so an unlit draw prepares nothing.
export function understudy(scene: T.Scene) {
  const stage = new T.Scene();
  stage.fog = scene.fog;
  scene.traverseVisible(object => { if (object instanceof T.Light) stage.add(object.clone()); });
  return stage;
}
