import { moveIn } from "./moving";

// boot.ts loads this before anything else, and so before anyone looks at what
// the browser keeps.
try {
  if (moveIn(location.hash, document.referrer, localStorage)) history.replaceState(history.state, "", location.pathname + location.search);
} catch { /* Optional storage. */ }
