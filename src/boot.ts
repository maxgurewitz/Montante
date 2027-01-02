import "./moveIn";
import { listenDuringLoad, finishLoadingAudio } from "./audioStart";
import { lockGameViewport } from "./viewport";
import { fetchModels } from "./modelPack";
import { bindMenus } from "./book/book";
import { askedFor, mayReload, repair } from "./repair";
import { loadingProgress, paintLoadingProgress } from "./loading";

const game = document.getElementById("game")!;
const status = document.getElementById("subtitle")!;
lockGameViewport(game);
listenDuringLoad();
bindMenus();

async function start() {
  try {
    loadingProgress(3);
    // The models are most of what there is to download.
    fetchModels(done => loadingProgress(3 + 45 * done, 200));
    const { combatReady, shown } = await import("./main");
    await combatReady;
    await paintLoadingProgress(100, 120);
    shown();
  } catch (error) {
    if (await repair(askedFor()).catch(() => false) && mayReload()) {
      location.reload();
      return;
    }
    game.dataset.boot = "failed";
    status.textContent = error instanceof Error && error.name === "WebGLStartupError"
      ? "Your browser could not start WebGL 2."
      : "The battlefield could not load.";
    console.error("Game startup failed", error);
  } finally {
    finishLoadingAudio();
  }
}

// Give the HTML a paint before allocating geometry or compiling shaders on iOS.
requestAnimationFrame(() => requestAnimationFrame(start));

export {};
