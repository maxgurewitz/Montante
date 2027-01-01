import { forwardTo } from "../src/moving";

// All that is left at the old address. See src/moving.ts.
let shelf: Storage | undefined;
try { shelf = localStorage; } catch { /* Then there is nothing to take along. */ }
const to = forwardTo(new URL(location.href), shelf);
document.querySelector("a")!.href = to;
location.replace(to);
