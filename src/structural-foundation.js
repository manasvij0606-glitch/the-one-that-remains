// Shared definitions extracted from the local research module of the same name.

import { cell, count, point } from "./prototype-spatial.js";

export const raster = (fn) => Float32Array.from({ length: count }, (_, i) => fn(i, point(i)));
export const read = (values, p, fallback = 0) => values[cell(p)] ?? fallback;
