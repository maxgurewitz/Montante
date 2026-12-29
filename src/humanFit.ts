// MakeHuman HM08 male. Apply the additive male target before measuring the
// body-group OBJ vertices and averaging each skeleton joint's vertex list.
// The source sole and crown are -8.181 and 9.3003 on Y. The game faces -Z.
export const humanFit = {
  sourceScale: 1.9 / (9.3003 + 8.181),
  skullY: 1.9,
  chinY: 1.6515,
  chinZ: -0.055,
  shoulderY: 1.5212,
  shoulderZ: -0.0233,
  shoulderHalfWidth: 0.2045,
  spineY: 1.1158,
  spineZ: 0.0275,
  pelvisY: 1.0144,
  pelvisZ: 0.0042,
  hipHalfWidth: 0.1193,
  kneeY: 0.5513,
  ankleY: 0.0786,
  upperArm: 0.276423,
  forearm: 0.285192,
  thigh: 0.466945,
  shin: 0.475263,
  // The sword is carried in the palm, distal to the anatomical wrist joint.
  gripBelowElbow: 0.343,
  gripForward: -0.012,
} as const;

// Rotation from the scanned forearm frame into the humerus frame at rest.
export const elbowBind = (side: number): [number, number, number, number] =>
  [.39134139, side*.01789636, side*.04305523, .91906359];

// The relaxed thumb faces obliquely forward beside the hip.
export const gloveBindYaw = (side:number) => side * 1.88;

// Upper steel lip in spine space. Its back sits slightly above its front.
export const gorgetLip = { y:.529, z:-.067, width:.083, depth:.072, rise:.010 } as const;

// How many joints of a fighter are kept from tick to tick, the hip first.
export const heroJoints = 16;
