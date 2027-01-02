// The rig and combat hull keep their original dimensions. The visible
// cross-sections below are independent of the forgiving strike volume.
export const greatsword = {
  pommel: -.32, heel: .295, taperStart: 1.96, tip: 2.4,
  heelHalfWidth: .228, taperHalfWidth: .219, tipHalfWidth: .0006, tipOffset: .035,
} as const;
export const bladeLength = greatsword.tip - greatsword.heel;
export const swordPoint = {
  socket: 2.075,
  taperStart: 2.93,
  halfWidth: .169,
  tip: greatsword.heel + 1.5 * bladeLength,
} as const;

export type BladeSection = readonly [height: number, halfWidth: number, thickness: number, fuller: number];
export const montanteSections: readonly BladeSection[] = [
  [greatsword.heel, .039, .013, 1], [.62, .038, .0125, 1],
  [1.27, .033, .0105, 1], [1.39, .032, .010, 0],
  [1.98, .026, .008, 0], [2.28, .018, .006, 0], [greatsword.tip, .0006, .0008, 0],
];
// The sleeve overlaps the original point. The short, raised lip is visible on the cloth.
export const graftSections: readonly BladeSection[] = [
  [swordPoint.socket, .029, .0115, 0], [swordPoint.socket+.033, .029, .0115, 0],
  [swordPoint.socket+.054, .026, .009, 0], [swordPoint.taperStart, .022, .007, 0],
  [swordPoint.tip-.12, .015, .005, 0], [swordPoint.tip, .0006, .0008, 0],
];

export function bladeHalfWidthAt(y: number, extended: boolean) {
  const sections = extended && y >= swordPoint.socket ? graftSections : montanteSections;
  for (let i=1; i<sections.length; i++) {
    const [end, width] = sections[i], [start, previousWidth] = sections[i-1];
    if (y <= end) return previousWidth + (width-previousWidth)*Math.max(0,(y-start)/(end-start));
  }
  return sections[sections.length-1][1];
}

export const pointCenter = (swordPoint.socket + swordPoint.tip) / 2;
// A level blade seats into the sleeve with the fighter crouched behind the grip.
export const pointStandZ = .98 + pointCenter + .55;

// The light of the sanguine amethyst, and of the whole sword once it has drunk.
export const amethystLight = "vec3(.49,.022,1.)";
