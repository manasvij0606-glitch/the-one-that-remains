import { contours } from "./artwork-topology.js";
import { generateHierarchyArtwork } from "./hierarchy-artwork.js";
import { activityWindows } from "./hierarchy-structure.js";
import { diagnoseMacro } from "./refined-foundation.js";
import { seeds, size, clamp } from "./prototype-spatial.js";
import { resolveSeed } from "./seed-values.js";

export const presets = seeds;
export const preview = Object.freeze({ width: 1500, height: 1000 });
export const origin = Object.freeze({ x: size.width / 2, y: size.height / 2 });

export function loadArtwork(seed) {
  const identity = resolveSeed(seed);
  if (!identity) throw new RangeError("Invalid seed");
  const model = generateHierarchyArtwork(identity.key, { version: "final" });
  const { terrain, axes, base, parents, fine } = model;
  const frames = axes.flatMap(({ id }) => contours(terrain.district.map((district) => district === id + 1 ? 1 : 0)));
  const diagnostics = {
    density: activityWindows(base, terrain, parents, fine),
    initialFormation: base.raw,
    centres: base.centres.map(({ p }) => p),
    roots: fine.roots,
    joins: fine.intersections,
    frames,
  };
  return { model, macro: diagnoseMacro(model.macroFootprint), diagnostics, identity };
}

export function camera(width, height, zoom, focus) {
  const base = Math.min(width / size.width, height / size.height);
  const scale = base * zoom;
  const x = clamp(focus.x, size.width / (2 * zoom), size.width - size.width / (2 * zoom));
  const y = clamp(focus.y, size.height / (2 * zoom), size.height - size.height / (2 * zoom));
  return { scale, tx: width / 2 - x * scale, ty: height / 2 - y * scale };
}

export function artworkPoint(x, y, width, height) {
  const { scale, tx, ty } = camera(width, height, 1, origin);
  return { x: clamp((x - tx) / scale, 0, size.width), y: clamp((y - ty) / scale, 0, size.height) };
}
