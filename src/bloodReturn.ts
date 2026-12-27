// The sanguine amethyst calls four jets out of a fatal wound. Each turns in the
// air and flies back to the fighter's chest, and its first drop heals them.
export const returningJets = 4;
export const vitalityPerJet = 3 / returningJets;
export const jetTurnsAt = (jet: number, drop = 0) => .14 + .022 * jet + .014 * drop;
export const jetFlight = (jet: number, drop = 0) => .54 + .091 * jet + .027 * drop;
// How much has come back this long after the kill.
export function vitalityReturned(age: number) {
  let jets = 0;
  while (jets < returningJets && age >= jetTurnsAt(jets) + jetFlight(jets)) jets++;
  return jets * vitalityPerJet;
}
export const vitalityPerKill = returningJets * vitalityPerJet;
