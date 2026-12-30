// Find worlds that begin the way you want, or tell how a world begins.
//   pnpm seed --item collar --season spring --pond 12
//   pnpm seed 22
// It asks the game's own rules, so it is right as long as they are.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { openRules } from "../tests/rules.support.mjs";

const help = `Usage: pnpm seed [number...] [options]

With numbers, tells how those worlds begin. Otherwise finds worlds that match:
  -i, --item <gift>          on the first fighter's cloth (repeat for more)
  -w, --without <gift>       not on it
  -p, --partner-item <gift>  on the second fighter's cloth, in a run for two
  -s, --season <name>        the season it begins in
      --pond <metres>        water this close to where the first fighter starts
  -n, --count <number>       how many to find (3)
      --from <seed>          where to start looking (1)
Part of a name is enough: "collar" is the dog-collar.`;

export async function openSeeds() {
  const rules = await openRules(), { load, Lift: { offers } } = rules;
  const { seasonOf, seasonNames } = await load("/src/season.ts"), { PondLayout } = await load("/src/pondField.ts");
  const { giftIds, pausedGifts, complexGifts } = await load("/src/keeperVisit.ts");
  const start = [0, 3], reach = 40;
  const gifts = (seed, players) => {
    new rules.Game().enter();
    rules.setInputs([rules.idle()]);
    rules.layRun({ seed, players });
    rules.begin();
    const lift = rules.liftOf(rules.fighterAt(players - 1));
    return Array.from({ length: offers.count[lift] }, (_, k) => offers.gift.of(lift * offers.room + k));
  };
  // Metres to the nearest water, or Infinity when there is none within reach.
  const pond = seed => {
    const ponds = new PondLayout(seed);
    for (let far = 0; far <= reach; far += .5) for (let i = 0, n = Math.max(1, Math.ceil(far * 6)); i < n; i++) {
      const turn = 2 * Math.PI * i / n;
      if (ponds.depth(start[0] + far * Math.sin(turn), start[1] + far * Math.cos(turn)) > 0) return far;
    }
    return Infinity;
  };
  const describe = seed => ({ seed, season: seasonOf(seed, 1), items: gifts(seed, 1), partnerItems: gifts(seed, 2), pond: pond(seed) });
  const matches = (seed, { items = [], without = [], partnerItems = [], season, pond: near }) => {
    if (season && seasonOf(seed, 1) !== season) return false;
    if (items.length || without.length) {
      const own = gifts(seed, 1);
      if (!items.every(gift => own.includes(gift)) || without.some(gift => own.includes(gift))) return false;
    }
    if (partnerItems.length) {
      const own = gifts(seed, 2);
      if (!partnerItems.every(gift => own.includes(gift))) return false;
    }
    return near === undefined || pond(seed) <= near;
  };
  const find = (wish, { count = 3, from = 1, tries = 4000 } = {}) => {
    const found = [];
    for (let seed = from; seed < from + tries && found.length < count; seed++) if (matches(seed, wish)) found.push(seed);
    return found;
  };
  // What the keeper can bring before the first wave.
  const opening = giftIds.filter(gift => !pausedGifts.has(gift) && !complexGifts.has(gift));
  return { describe, find, opening, seasons: seasonNames, close: rules.close };
}

// The one name that this is a part of.
export function pick(names, part, what) {
  const some = names.includes(part) ? [part] : names.filter(name => name.includes(part.toLowerCase()));
  if (some.length === 1) return some[0];
  throw Error(`${some.length ? `"${part}" could be ${some.join(" or ")}` : `No ${what} "${part}"`}. Choose from: ${names.join(", ")}.`);
}
const number = (text, what) => {
  if (!text.trim() || !Number.isFinite(Number(text)) || Number(text) < 0) throw Error(`${what} has to be a number, not "${text}".`);
  return Number(text);
};

async function main() {
  const many = short => ({ type: "string", short, multiple: true, default: [] });
  const { values: ask, positionals } = parseArgs({ allowPositionals: true, options: { item: many("i"), without: many("w"), "partner-item": many("p"),
    season: { type: "string", short: "s" }, pond: { type: "string" }, count: { type: "string", short: "n", default: "3" }, from: { type: "string", default: "1" }, help: { type: "boolean", short: "h" } } });
  if (ask.help) { console.log(help); return; }
  const seeds = await openSeeds();
  try {
    const gifts = parts => parts.map(part => pick(seeds.opening, part, "gift at the start called"));
    let found = positionals.map(text => number(text, "A seed"));
    if (!found.length) {
      const wish = { items: gifts(ask.item), without: gifts(ask.without), partnerItems: gifts(ask["partner-item"]),
        season: ask.season && pick(seeds.seasons, ask.season, "season"), pond: ask.pond && number(ask.pond, "--pond") };
      found = seeds.find(wish, { count: number(ask.count, "--count"), from: number(ask.from, "--from") });
      if (!found.length) throw Error("No such world among 4000. The keeper always brings the sanguine-amethyst and two more, so some wishes can't come true together.");
    }
    for (const seed of found) {
      const { season, items, partnerItems, pond } = seeds.describe(seed);
      console.log(`Seed ${seed}: ${season}, ${pond === Infinity ? "no water near" : `water ${pond} m away${season === "winter" ? ", frozen" : ""}`}
  first fighter   ${items.join(", ")}
  second fighter  ${partnerItems.join(", ")}
  https://maxgurewitz.github.io/Montante/?seed=${seed}`);
    }
  } finally { await seeds.close(); }
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
