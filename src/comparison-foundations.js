// Shared definitions extracted from the local research module of the same name.

import { mix, stream } from "./prototype-spatial.js";

export function noiseFor(seed) {
  const key = Math.floor(stream(seed, "noise lattice")() * 4294967296);
  const sample = (x, y, z) => {
    let h = key ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b9);
    h = Math.imul(h ^ h >>> 16, 0x21f0aaad);
    h = Math.imul(h ^ h >>> 15, 0x735a2d97);
    return ((h ^ h >>> 15) >>> 0) / 2147483648 - 1;
  };
  return (x, y, z = 0) => {
    const a = Math.floor(x), b = Math.floor(y);
    const u = x - a, v = y - b;
    const s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
    return mix(mix(sample(a, b, z), sample(a + 1, b, z), s),
      mix(sample(a, b + 1, z), sample(a + 1, b + 1, z), s), t);
  };
}
