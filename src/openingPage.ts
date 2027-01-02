import { opening } from "./opening";

let shelf: Storage | undefined;
try { shelf = localStorage; } catch { /* Optional storage. */ }
const { seed, season } = opening(location.search, shelf), { dataset } = document.documentElement;
if (season) dataset.season = season;
if (seed !== undefined) dataset.seed = String(seed);
