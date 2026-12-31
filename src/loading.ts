// These are estimates of startup work, including GPU preparation. Texture
// upgrades can continue after the first frame and don't block the menu.
export function loadingProgress(percent: number, duration = 400) {
  const bar = document.getElementById("boot-progress")!;
  bar.setAttribute("aria-valuenow", String(Math.round(percent)));
  bar.style.setProperty("--fill-time", duration + "ms");
  bar.style.setProperty("--fill", String(percent / 100));
}

// Commit the transition before the next synchronous chunk occupies the CPU.
export function paintLoadingProgress(percent: number, duration?: number) {
  loadingProgress(percent, duration);
  return new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
}
