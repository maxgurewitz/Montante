// What winter does to the land. The materials that are there all year read
// these too, so that no shader has to be built again when the season turns.
export const winter = {
  // One while snow lies, or none.
  cover: { value: 0 },
  // Metres of untrodden snow where it is neither thin nor drifted.
  depth: { value: .09 },
  // The share of the flakes that are in the air.
  fall: { value: .5 },
};
