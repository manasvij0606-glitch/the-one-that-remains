// Shared definitions extracted from the local research module of the same name.

import { frame } from "./prototype-spatial.js";

export function motifPaths(p, spacing, angle, style) {
  const at = (x, y) => frame(p, angle, x * spacing, y * spacing);
  if (style === "quadrant") {
    return [[at(-0.32, -0.32), at(0.12, -0.32), at(0.32, -0.12), at(0.32, 0.32), at(-0.12, 0.32), at(-0.32, 0.12), at(-0.32, -0.32)],
      [at(-0.18, 0.18), at(0.18, -0.18)]];
  }
  return [[at(-0.34, 0), at(0, -0.29), at(0.34, 0), at(0, 0.29), at(-0.34, 0)],
    [at(-0.12, 0), at(0, 0.12), at(0.12, 0), at(0, -0.12), at(-0.12, 0)]];
}
