const game = document.getElementById("game")!;
const status = document.getElementById("subtitle")!;

async function start() {
  try {
    const {combatReady} = await import("./main");
    await combatReady;
    delete game.dataset.boot;
  } catch (error) {
    game.dataset.boot = "failed";
    status.textContent = error instanceof Error && error.name === "WebGLStartupError"
      ? "Your browser could not start WebGL 2."
      : "The battlefield could not load.";
    console.error("Game startup failed", error);
  }
}

// Give the HTML a paint before allocating geometry or compiling shaders on iOS.
requestAnimationFrame(() => requestAnimationFrame(start));

export {};
