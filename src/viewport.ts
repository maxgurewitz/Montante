// Install before the renderer loads. The controls use pointer events, so
// cancel browser gestures without consuming either stick's pointer stream.
export function lockGameViewport(game: HTMLElement, view: Window = window) {
  const capture = { capture: true, passive: false };
  const block = (event: Event) => {
    if (event.cancelable) event.preventDefault();
  };
  for (const name of ["gesturestart", "gesturechange", "gestureend", "dblclick"]) {
    view.addEventListener(name, block, capture);
  }
  view.addEventListener("touchstart", event => {
    // Suppress double-tap and tap-and-drag on pointer-driven surfaces.
    // Leave native clicks on menu buttons, pause and dialog controls intact.
    if (event.touches.length > 1 || (event.target instanceof Element &&
      event.target.closest("#field, .pad, #leap, #reward-choices"))) block(event);
  }, capture);
  view.addEventListener("touchmove", event => {
    if (event.touches.length > 1) block(event);
  }, capture);
  view.addEventListener("wheel", event => {
    if (event.ctrlKey || event.metaKey) block(event);
  }, capture);
  view.addEventListener("keydown", event => {
    // Keep the browser's reset shortcut available for existing site zoom.
    const shortcut = (event.ctrlKey || event.metaKey) &&
      (["+", "=", "-", "_"].includes(event.key) || ["NumpadAdd", "NumpadSubtract"].includes(event.code));
    if (shortcut || event.key === "ZoomIn" || event.key === "ZoomOut") block(event);
  }, capture);

  // Some mobile browsers can magnify the visual viewport despite the meta
  // tag and canceled events. Keep the full play area and pause button in
  // view even after a pinch, pan or a return from the back/forward cache.
  const viewport = view.visualViewport;
  if (!viewport) return;
  const fit = () => {
    if (viewport.scale <= 1) {
      game.style.removeProperty("--viewport-correction");
      return;
    }
    const scale = 1 / viewport.scale;
    const x = viewport.offsetLeft + (scale - 1) * game.clientWidth / 2;
    const y = viewport.offsetTop + (scale - 1) * game.clientHeight / 2;
    game.style.setProperty("--viewport-correction", `translate(${x}px, ${y}px) scale(${scale})`);
  };
  viewport.addEventListener("resize", fit);
  viewport.addEventListener("scroll", fit);
  view.addEventListener("resize", fit);
  view.addEventListener("pageshow", fit);
  fit();
}
