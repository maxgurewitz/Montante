// Daylight enters the car along +Z. The lining and the keeper sample the
// same falloff so a hand can reach the light while the face stays in shadow.
export const liftLighting = /* glsl */ `
uniform float liftDoorOpen;
float liftDaylight(vec3 p) {
  float towardDoor = smoothstep(.04, 1., p.z);
  float aperture = 1. - smoothstep(.08, .60, abs(p.x));
  float belowLintel = 1. - smoothstep(1.25, 1.84, p.y);
  float spill = towardDoor * towardDoor * mix(.14, .72, aperture * belowLintel);
  float interior = .020 + liftDoorOpen * (.064 + spill);
  return mix(interior, 1., smoothstep(.78, 1.16, p.z));
}
`;
