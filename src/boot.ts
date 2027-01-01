import "./moveIn";
import { listenDuringLoad, finishLoadingAudio } from "./audioStart";
import { lockGameViewport } from "./viewport";
import { fetchModels } from "./modelPack";
import { loadingProgress, paintLoadingProgress } from "./loading";

const game = document.getElementById("game")!;
const status = document.getElementById("subtitle")!;
lockGameViewport(game);
listenDuringLoad();

// The fixture with the book shows it from the first picture on.
async function bind() {
  const asked = new URLSearchParams(location.search), overlay = document.getElementById("overlay")!;
  if (!(import.meta.env.DEV || import.meta.env.MODE === "qa") || asked.get("fixture") !== "book" && asked.get("look") !== "book") return;
  overlay.style.visibility = "hidden";
  try {
    const { wearBook } = await import("./book/book");
    wearBook();
  } finally { overlay.style.visibility = ""; }
}

async function start() {
  try {
    await bind();
    loadingProgress(3);
    // The models are most of what there is to download.
    fetchModels(done => loadingProgress(3 + 45 * done, 200));
    const { combatReady, shown } = await import("./main");
    await combatReady;
    await paintLoadingProgress(100, 120);
    shown();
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
