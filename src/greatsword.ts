// Weapon-local dimensions in metres, shared by the forged surface, rig and hit detection.
export const greatsword = {
  heel: .295, taperStart: 1.96, tip: 2.4,
  heelHalfWidth: .228, taperHalfWidth: .219, tipHalfWidth: .0006, tipOffset: .035,
} as const;

export const bladeLength = greatsword.tip - greatsword.heel;
export const swordPoint = {
  socket: 2.075,
  taperStart: 2.93,
  halfWidth: .169,
  tip: greatsword.heel + 1.5 * bladeLength,
} as const;
export const pointCenter = (swordPoint.socket + swordPoint.tip) / 2;
// A level blade seats into the sleeve with the fighter crouched behind the grip.
export const pointStandZ = .98 + pointCenter + .55;
