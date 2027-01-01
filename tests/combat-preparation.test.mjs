import assert from "node:assert/strict";
import { test } from "node:test";
import { Camera, Mesh, Scene, Texture, TextureLoader } from "three";
import { createServer } from "vite";

test("a fresh pack reuses the staged geometry, wound shaders and cut shadows", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const server = await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const { Figure } = await server.ssrLoadModule("/src/figures.ts");
  const { bestiary } = await server.ssrLoadModule("/src/bestiary.ts");
  const { skinCells } = await server.ssrLoadModule("/src/skinCells.ts");
  const { creatureSurfaces, ImpactPrograms } = await server.ssrLoadModule("/src/impactPrograms.ts");
  const { FigureShadows } = await server.ssrLoadModule("/src/shadows.ts");
  const { enableInjury } = await server.ssrLoadModule("/src/enemyWounds.ts");
  const { CorpseStore } = await server.ssrLoadModule("/src/corpseStore.ts");
  const scene = new Scene();
  const ground = new Mesh();
  ground.name = "ground";
  scene.add(ground);
  const programs = new Set(), shadowPrograms = new Set();
  const capture = set => group => {
    for (const mesh of group.children) set.add(JSON.stringify(mesh.material.defines));
  };
  const impacts = new ImpactPrograms({prepare:capture(programs)},scene,new Camera());
  const shadows = new FigureShadows(scene);
  const renderer = {getRenderTarget:()=>null, setRenderTarget(){}, compileAsync:capture(shadowPrograms)};
  const previews = bestiary.map((_,form)=>new Figure(true,form));
  const staged = previews.flatMap(fig=>creatureSurfaces(fig.bones));
  await impacts.prepareCreatures(staged);
  await shadows.prepareCreatures(renderer,staged);
  const geometry = new Set(staged.map(mesh=>mesh.geometry));
  for (const g of geometry) g.addEventListener("dispose",()=>geometry.delete(g));
  const coats = new Set();
  for (const fig of previews) fig.root.traverse(({name,geometry})=>{ if (name==="hair") coats.add(geometry); });
  // What a cut leaves behind, as it is seen while loading and then in a fight.
  const store = new CorpseStore(new Scene()), looks = ({geometry,material}) => JSON.stringify(material.defines)+Object.keys(geometry.attributes).sort(), halves = new Set();
  for (const half of store.stockSkins(previews.flatMap(fig=>fig.bones.map(({node})=>node.children[0])))) half.traverse(mesh=>halves.add(looks(mesh)));
  for (const fig of previews) fig.dispose();

  // No live actor or corpse bridges the gap between preload and first spawn.
  for (const [form,{species}] of bestiary.entries()) {
    const fig = new Figure(true,form + 23*bestiary.length);
    for (const {node} of fig.bones) {
      const surface = node.children[0];
      if (surface.geometry.getAttribute("center").count >= 256)
        assert.ok(skinCells(surface.geometry),species+" "+node.name);
      store.half(surface).half.traverse(mesh=>assert.ok(halves.has(looks(mesh)),species+" "+node.name+" cut "+mesh.name));
      surface.traverse(mesh=>{
        // Hair has a program of its own, and is the same for all of a kind.
        if (mesh.name==="hair") { assert.ok(coats.has(mesh.geometry),species+" "+node.name+" hair"); return; }
        if (!mesh.isMesh) return;
        const part = species+" "+node.name;
        assert.ok(geometry.has(mesh.geometry),part);
        const skin = mesh.material.clone();
        for (const cut of [false,true]) {
          if (cut) enableInjury(skin);
          assert.ok(programs.has(JSON.stringify(skin.defines)),part+" skin");
          const shadow = shadows.material(skin);
          assert.ok(shadowPrograms.has(JSON.stringify(shadow.defines)),part+" shadow");
        }
      });
    }
    fig.dispose();
  }
});
