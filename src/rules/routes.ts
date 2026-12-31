import { Navigation } from "../navigation";
import { type Country, land } from "./land";
import { Scarred, scarred } from "./schema";
import { wood } from "./wood";

type Spot = { readonly x: number; readonly z: number };
// Between the trees, and around the open shaft of a lift if there is one. A
// route is only kept to save time: the same clearing and the same goal always
// give the same one.
const routes: { key: string; country: Country; way: Navigation }[] = [];
export function routeTo({ x, z }: Spot, goal: Spot, shaft?: Spot) {
  const country = land();
  let key = [shaft?.x, shaft?.z, goal.x, goal.z].join();
  for (const e of scarred) if (Scarred.felled.on[e]) key += `;${Scarred.column[e]},${Scarred.row[e]}`;
  let route = routes.find(known => known.key === key && known.country === country);
  if (!route) {
    const hole = shaft && { x: shaft.x, z: shaft.z };
    const way = new Navigation((x, z, r) => (!hole || Math.hypot(x - hole.x, z - hole.z) > 1.16 + r) && wood.open(x, z, r), .47);
    routes.unshift(route = { key, country, way });
    if (routes.length > 8) routes.pop();
  }
  return route.way.direction(x, z, goal.x, goal.z);
}
