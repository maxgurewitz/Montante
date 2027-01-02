// Somebody who comes while a new version is being put up can ask for a file that isn't
// there yet. The host marks all of them to be kept for a year (see public/_headers), and
// so the browser keeps that "not found" as well. It never asks again, however often one
// reloads. So if the game can't start, this asks past the cache for what is missing, and
// says whether it is worth loading the page again.
const tries = 5, pause = 3000, most = 3, recent = 120_000, key = "montante-repaired";

export async function repair(files: readonly string[], ask: typeof fetch = fetch, wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms))) {
  const there = (file: string, cache: RequestCache) => ask(file, { cache }).then(({ ok }) => ok, () => false);
  const found = await Promise.all(files.map(file => there(file, "force-cache")));
  let missing = files.filter((_, i) => !found[i]);
  if (!missing.length) return false;
  for (let i = 0; i < tries && missing.length; i++) {
    if (i) await wait(pause);
    const back = await Promise.all(missing.map(file => there(file, "reload")));
    missing = missing.filter((_, i) => !back[i]);
  }
  // What still isn't there may belong to a version that is gone. The page names the new one.
  return true;
}

// The code and the styles that this page has asked for.
export const askedFor = () => [...new Set(performance.getEntriesByType("resource").map(({ name }) => name)
  .filter(name => name.startsWith(location.origin) && /\.(js|css)$/.test(new URL(name).pathname)))];

// Not for ever, if that doesn't help.
export function mayReload(now = Date.now(), store: Pick<Storage, "getItem" | "setItem"> = sessionStorage) {
  try {
    const before = (JSON.parse(store.getItem(key) ?? "[]") as number[]).filter(at => now - at < recent);
    if (before.length >= most) return false;
    store.setItem(key, JSON.stringify([...before, now]));
    return true;
  } catch { return false; }
}
