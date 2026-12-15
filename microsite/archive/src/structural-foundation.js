import { noiseFor } from "./comparison-foundations.js";
import { diagnoseMacro } from "./refined-foundation.js";
import { cell, clamp, clearance, coordinates, count, distance, frame, grid, mix, neighbours, point, stream } from "./prototype-spatial.js";

export const raster = (fn) => Float32Array.from({ length: count }, (_, i) => fn(i, point(i)));
export const read = (values, p, fallback = 0) => values[cell(p)] ?? fallback;

function initialLandscape(seed, noise) {
  const r = stream(seed, "connected landscape");
  const landscape = [], reserve = [];
  const total = 3 + Math.floor(r() * 3);
  for (let j = 0; j < total; j++) {
    let best;
    for (let t = 0; t < 75; t++) {
      const p = { x: mix(0.14, 1.36, r()), y: mix(0.13, 0.87, r()) };
      const room = Math.min(p.x, 1.5 - p.x, p.y, 1 - p.y);
      const gap = landscape.length ? Math.min(...landscape.map((hill) => distance(p, hill.p))) : 0.30;
      if (gap < 0.21 || gap > 0.53) continue;
      const score = noise(p.x * 3, p.y * 3.7, 601) * 0.41 + r() * 0.24
        + clamp(room * 3) * (j ? 0.16 : 0.30) - Math.abs(gap - 0.34) * 0.56;
      if (score > (best?.score ?? -Infinity)) best = { p, score };
    }
    if (!best) continue;
    const radius = (j === 0 ? 1.13 : mix(0.55, 0.97, r())) * mix(0.195, 0.29, r());
    landscape.push({ id: j + 1, p: best.p, radius, heading: r() * Math.PI, ratio: mix(0.60, 0.94, r()),
      mass: j === 0 ? 1 : mix(0.49, 0.83, r()), pigment: Math.floor(r() * 5) });
  }
  for (let j = 0, n = 1 + Math.floor(r() * 3); j < n; j++) {
    const hill = landscape[Math.floor(r() * landscape.length)];
    const angle = hill.heading + mix(-1.7, 1.7, r());
    const p = frame(hill.p, angle, mix(0.10, 0.38, r()), 0);
    if (cell(p) >= 0) reserve.push({ p, angle, width: mix(0.09, 0.24, r()), height: mix(0.034, 0.10, r()), strength: mix(0.16, 0.40, r()) });
  }
  return { landscape, reserve, coverage: mix(0.40, 0.51, r()), fragments: Math.floor(r() * 3) };
}

function openPassage(seed, raw, noise) {
  const r = stream(seed, "negative space against shore");
  const draw = r();
  if (draw < 0.16) return { field: raw, passage: null };
  const enclosed = draw > 0.70, mask = Uint8Array.from(raw, (v) => Number(v > 0));
  const inward = clearance(mask), width = mix(0.065, 0.113, r());
  const depth = mix(0.17, 0.32, r());
  const dominant = diagnoseMacro(raw).mass.groups[0].area;
  const choices = [];
  for (let t = 0; t < 450; t++) {
    const i = Math.floor(r() * count), p = point(i), d = inward[i];
    if (enclosed ? d < width * 0.95 || d > 0.195 : d < 0.020 || d > 0.038) continue;
    const angle = r() * 2 * Math.PI;
    const end = frame(p, angle, depth * (enclosed ? 0.27 : 0.66), 0);
    const mouth = frame(p, angle, -0.067, 0);
    const inside = read(inward, end), outside = read(inward, mouth);
    if (inside < width * 0.67 || (!enclosed && outside > 0.009)) continue;
    const rank = inside * 1.8 + r() * 0.23 + noise(p.x * 4, p.y * 5, 622) * 0.14;
    choices.push({ p, angle, rank });
  }
  choices.sort((a, b) => b.rank - a.rank);
  for (const choice of choices.slice(0, 9)) {
    const origin = frame(choice.p, choice.angle, enclosed ? 0.015 : depth * 0.24, 0);
    const aspect = enclosed ? 0.69 : 0.99;
    const clipped = raster((i, p) => {
      const q = coordinates(p, origin, choice.angle);
      const bend = Math.sin(q.x * 13) * (enclosed ? 0.013 : 0.025);
      const tapered = width * mix(1.12, 0.78, clamp((q.x / depth + 0.7) * 0.7));
      const rough = noise(p.x * 29, p.y * 31, 623) * 0.14 + noise(p.x * 65, p.y * 63, 624) * 0.058;
      const well = Math.hypot(q.x / (depth * aspect * 0.52), (q.y + bend) / tapered) - 1 + rough;
      return Math.min(raw[i], well * 0.28);
    });
    const shape = diagnoseMacro(clipped);
    const loss = dominant - (shape.mass.groups[0]?.area ?? 0);
    const removed = mask.reduce((n, on, i) => n + Number(on && clipped[i] <= 0), 0);
    if (loss < dominant * 0.24 && removed > count * 0.010 && (!enclosed || shape.holes > 0)) {
      return { field: clipped, passage: { origin, angle: choice.angle, enclosed, width, depth } };
    }
  }
  return { field: raw, passage: null };
}

export function broadFoundation(seed) {
  const noise = noiseFor(seed);
  const { landscape, reserve, coverage, fragments } = initialLandscape(seed, noise);
  const score = new Float32Array(count), quiet = new Float32Array(count), orientation = new Float32Array(count);
  const owner = new Uint8Array(count);
  const shares = landscape.map(() => new Float32Array(count));
  for (let i = 0; i < count; i++) {
    const p = point(i);
    const q = { x: p.x + 0.094 * noise(p.x * 3.8, p.y * 4.5, 610), y: p.y + 0.09 * noise(p.x * 4.3, p.y * 3.9, 611) };
    let high = 0, accumulated = 0, x = 0, y = 0;
    for (const [j, hill] of landscape.entries()) {
      const z = coordinates(q, hill.p, hill.heading);
      const e = hill.mass * Math.exp(-0.53 * ((z.x / hill.radius) ** 2 + (z.y / (hill.radius * hill.ratio)) ** 2));
      if (e > high) { high = e; owner[i] = j + 1; }
      shares[j][i] = e;
      accumulated += e;
      x += Math.cos(2 * hill.heading) * e;
      y += Math.sin(2 * hill.heading) * e;
    }
    quiet[i] = Math.max(0, ...reserve.map((hole) => {
      const z = coordinates(q, hole.p, hole.angle);
      return hole.strength * Math.exp(-0.55 * ((z.x / hole.width) ** 2 + (z.y / hole.height) ** 2));
    }));
    const room = Math.min(p.x, 1.5 - p.x, p.y, 1 - p.y);
    const detail = noise(q.x * 10, q.y * 13, 615) * 0.13 + noise(q.x * 32, q.y * 33, 616) * 0.058;
    score[i] = 0.63 * high + 0.32 * accumulated + detail - quiet[i] - 0.22 * (1 - clamp(room / 0.108));
    orientation[i] = 0.5 * Math.atan2(y, x) + 0.42 * noise(p.x * 6, p.y * 5, 617);
  }
  const ranked = Array.from(score).sort((a, b) => b - a);
  const target = ranked[Math.floor(count * coverage)];
  const falloff = raster((i) => score[i] - target);
  const parts = diagnoseMacro(falloff).mass.groups;
  const allowed = new Uint8Array(count);
  const main = parts[0];
  for (const i of main.cells) allowed[i] = 1;
  const beside = clearance(allowed.map((v) => 1 - v));
  const satellites = parts.slice(1).filter((part) => part.area > 48 && part.area < main.area * 0.21
    && part.cells.some((i) => beside[i] < 0.085)).slice(0, fragments);
  for (const part of satellites) for (const i of part.cells) allowed[i] = 1;
  const connected = raster((i) => falloff[i] > 0 && !allowed[i] ? -falloff[i] - 0.02 : falloff[i]);
  const { field: raw, passage } = openPassage(seed, connected, noise);
  const activity = raster((i, p) => clamp(0.46 + falloff[i] * 0.55 + 0.34 * noise(p.x * 6.1, p.y * 6.8, 619)
    + 0.14 * noise(p.x * 15, p.y * 15, 620) - 0.67 * quiet[i]));
  return { seed, noise, landscape, reserve, raw, passage, owner, shares, activity, orientation, quiet };
}

// Short constrained expansion from the current shore. The feedback signal
// comes from actual ridge segments and from the signed construction shapes.
export function settleFoundation(base, structures, ridges, enabled) {
  const { raw, quiet, noise, activity } = base;
  const original = Uint8Array.from(raw, (v) => Number(v > 0));
  const inside = clearance(original), outside = clearance(original.map((v) => 1 - v));
  const trace = new Uint8Array(count);
  for (const path of ridges.paths) for (const p of path.points) {
    const i = cell(p);
    if (i >= 0) trace[i] = 1;
  }
  const ridgeDistance = clearance(trace.map((v) => 1 - v));
  const adjusted = raw.slice(), cuts = new Uint8Array(count);
  const district = new Uint8Array(count);
  const geometry = raster((i, p) => {
    let influence = -0.08;
    for (const structure of structures) {
      const q = coordinates(p, structure.origin, structure.angle);
      const half = Math.min(structure.length * 0.5 - Math.abs(q.x), q.y + structure.depth, -q.y);
      const rag = Math.abs(q.x) > structure.length * 0.36 ? noise(p.x * 45, p.y * 48, 628 + structure.id) * 0.018 : 0;
      const signed = half + rag;
      const supported = inside[i] > 0 || (outside[i] < 0.051 && quiet[i] < 0.17 && raw[i] > -0.065);
      if (!supported) continue;
      influence = Math.max(influence, signed);
      if (!enabled || signed <= 0) continue;
      district[i] = structure.id + 1;
      if (structure.role === "erode" && quiet[i] > 0.07 && raw[i] < 0.16) {
        adjusted[i] -= Math.min(0.116, signed * 2.5);
        if (adjusted[i] <= 0) cuts[i] = 1;
      } else if (structure.role === "join") adjusted[i] = Math.max(adjusted[i], Math.min(signed * 2.2, raw[i] + 0.061));
    }
    const d = inside[i] - outside[i];
    if (enabled && Math.abs(d) < 0.055 && !district[i]) {
      const grip = Math.exp(-ridgeDistance[i] * 64), flow = noise(p.x * 23, p.y * 23, 630);
      adjusted[i] += grip * clamp(1 - Math.abs(d) / 0.055)
        * (0.098 * flow + 0.113 * (activity[i] - 0.4) - 0.105 * quiet[i]);
    }
    return influence;
  });
  const mask = Uint8Array.from(adjusted, (v) => Number(v > 0));
  const inward = clearance(mask), outward = clearance(mask.map((v) => 1 - v));
  const shore = raster((i) => inward[i] - outward[i]);
  const coast = raster((i, p) => {
    const erosion = noise(p.x * 39, p.y * 45, 635) * 0.012 + noise(p.x * 85, p.y * 80, 636) * 0.004;
    return 0.74 * shore[i] + 0.26 * clamp(adjusted[i] * 0.27, -0.07, 0.07) + erosion * (district[i] ? 0.21 : 1);
  });
  return { adjusted, shore, coast, geometry, district, cuts, ridgeDistance };
}
