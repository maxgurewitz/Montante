import { listenDuringLoad, finishLoadingAudio } from "./audioStart";
import { lockGameViewport } from "./viewport";
import { loadingProgress, paintLoadingProgress } from "./loading";

const game = document.getElementById("game")!;
const status = document.getElementById("subtitle")!;
lockGameViewport(game);
listenDuringLoad();

async function start() {
  try {
    loadingProgress(20, 3200);
    const {combatReady} = await import("./main");
    await combatReady;
    await paintLoadingProgress(100, 120);
    delete game.dataset.boot;
  } catch (error) {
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
