import { cell, clamp, coordinates, count, distance, footprint, frame, grid, lerp, mix, point, seeds, stream } from "./prototype-spatial.js";
import { motifPaths } from "./prototype-model.js";
import { weightedRidges } from "./prototype-network.js";
import { foundation, modes } from "./comparison-foundations.js";

export { modes };
export const comparisonSeeds = Object.freeze(seeds.slice(0, 6));
export const palette = Object.freeze({
  paper: "#f2e9d6", chalk: "#e4d3af", ochre: "#bd955b", rust: "#a3523a", clay: "#bd7751",
  slate: "#506267", moss: "#797955", ink: "#393629", pale: "#f0ddae",
});
const pigments = ["rust", "slate", "ochre", "moss", "clay"];

// Marching squares with the centre-value saddle rule. Neighbouring
// segments use the same lattice edge key, including at the canvas edge.
function contours(values) {
  const segments = new Map(), visited = new Set(), coordinates = new Map();
  const w = grid.width, h = grid.height, unit = grid.step;
  const value = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? -0.26 : values[y * w + x];
  const edge = (x, y, j, v) => {
    const horizontal = j === 0 || j === 2;
    const xx = x + Number(j === 1), yy = y + Number(j === 2);
    const key = ((yy + 1) * (w + 2) + xx + 1) * 2 + Number(horizontal);
    if (!coordinates.has(key)) {
      const [a, b] = [[0, 1], [1, 2], [3, 2], [0, 3]][j];
      const t = v[a] / (v[a] - v[b]);
      coordinates.set(key, { x: (xx + 0.5 + (horizontal ? t : 0)) * unit, y: (yy + 0.5 + (horizontal ? 0 : t)) * unit });
    }
    return key;
  };
  const join = (a, b) => {
    if (!segments.has(a)) segments.set(a, []);
    if (!segments.has(b)) segments.set(b, []);
    segments.get(a).push(b); segments.get(b).push(a);
  };
  for (let y = -1; y < h; y++) for (let x = -1; x < w; x++) {
    const v = [value(x, y), value(x + 1, y), value(x + 1, y + 1), value(x, y + 1)];
    const cross = v.map((z, j) => (z > 0) !== (v[(j + 1) % 4] > 0) ? j : -1).filter((j) => j >= 0);
    if (cross.length === 2) join(edge(x, y, cross[0], v), edge(x, y, cross[1], v));
    if (cross.length === 4) {
      const adjacent = (v.reduce((a, b) => a + b, 0) > 0) === (v[0] > 0);
      for (const [a, b] of (adjacent ? [[0, 1], [2, 3]] : [[0, 3], [1, 2]])) join(edge(x, y, a, v), edge(x, y, b, v));
    }
  }
  const paths = [];
  for (const start of segments.keys()) {
    if (visited.has(start)) continue;
    let at = start;
    const path = [];
    while (!visited.has(at)) {
      visited.add(at);
      path.push(coordinates.get(at));
      const next = segments.get(at).find((key) => !visited.has(key));
      if (next === undefined) break;
      at = next;
    }
    if (path.length >= 5) paths.push(path);
  }
  return paths;
}

const layer = (system, type, geometry, color, opacity, width) => ({ system, type, geometry, color, opacity, width });
const shape = (system, geometry, color, opacity) => layer(system, "fill", geometry, color, opacity);
const lines = (system, geometry, color, opacity, width) => layer(system, "stroke", geometry, color, opacity, width);

function subdividePanel(box, w, h, levels, r) {
  if (!levels) return [box];
  const [x, y, a, b] = box;
  const vertical = (a - x) * w * mix(0.72, 1.26, r()) > (b - y) * h;
  const t = mix(0.28, 0.68, r()), edge = vertical ? mix(x, a, t) : mix(y, b, t);
  const children = vertical ? [[x, y, edge, b], [edge, y, a, b]] : [[x, y, a, edge], [x, edge, a, b]];
  return children.flatMap((child) => subdividePanel(child, w, h, levels - 1, r));
}

function masses(seed, base, mode) {
  const { land, density, pigments: values, noise } = base;
  const r = stream(seed, "pigment order"), result = [];
  const border = Float32Array.from(land, (_, i) => {
    const p = point(i);
    return noise(p.x * 31, p.y * 31, 18) * 0.052 + noise(p.x * 83, p.y * 83, 25) * 0.043;
  });
  const threshold = mode === "field" ? 0.42 : 0.39;
  const footprint = land.map((v, i) => v + border[i] - threshold + 0.017);
  result.push(shape("formations", contours(land.map((v, i) => v + border[i] - threshold + 0.074)), "chalk", 0.76));
  result.push(shape("formations", contours(footprint), "ochre", 0.46));
  const order = pigments.map((color, i) => ({ color, i, t: r() })).sort((a, b) => a.t - b.t);
  for (const { color, i } of order) {
    const level = mix(0.44, 0.60, r());
    const mass = land.map((value, k) => Math.min(value + border[k] - threshold + 0.024,
      values[i][k] + 0.08 * density[k] + 1.3 * border[k] - level));
    result.push(shape("formations", contours(mass), color, color === "slate" ? 0.83 : 0.75));
    const trace = mass.map((value, k) => value - 0.11 + border[k] * 0.94);
    result.push(shape("formations", contours(trace), color, 0.33));
  }
  // A second scale of pale exposure breaks up accumulated colour. The
  // openings follow the same local field and nearest pigment boundaries.
  if (!base.macro) {
    const exposure = land.map((v, i) => {
      const p = point(i);
      return Math.min(v - threshold - 0.025, noise(p.x * 13, p.y * 13, 31)
        + 0.38 * noise(p.x * 29, p.y * 29, 37) + 0.20 * border[i] - 0.59);
    });
    result.push(shape("formations", contours(exposure), "paper", 0.78));
  }
  return { result, threshold, footprint };
}

function plateLayer(seed, base, threshold) {
  const r = stream(seed, "division details");
  const lower = [], covers = [], framework = [], barrier = new Uint8Array(count), material = new Uint8Array(count);
  const { plates, land, noise } = base;
  for (const [j, plate] of plates.entries()) {
    const { center, angle, width: w, height: h, polygon } = plate;
    const at = (x, y) => frame(center, angle, x * w, y * h);
    const cells = footprint(polygon).filter((i) => !plate.attach || plate.attach[i] > threshold);
    const start = lower.length, coverStart = covers.length;
    const solid = j % 4 !== 2;
    for (const i of cells) {
      material[i] = 1;
      if (solid && land[i] > threshold - 0.15) barrier[i] = 1;
    }
    const color = pigments[plate.pigment];
    lower.push(shape("geometry", [polygon], color, mix(0.21, 0.54, r())));
    const subdivided = subdividePanel([-0.5, -0.5, 0.5, 0.5], w, h, j % 4 === 0 ? 3 : 2,
      stream(seed, "recursive panel", plate.id));
    for (const [k, [x, y, a, b]] of subdivided.entries()) if ((k + j) % 3 !== 1) {
      lower.push(shape("geometry", [[at(x,y), at(a,y), at(a,b), at(x,b)]], k % 2 ? color : "chalk", 0.19));
    }
    for (let k = 0; k < 5; k++) {
      const x = mix(-0.49, 0.21, r()), y = mix(-0.49, 0.20, r());
      const sx = Math.min(0.5, x + mix(0.16, 0.49, r())), sy = Math.min(0.5, y + mix(0.18, 0.44, r()));
      lower.push(shape("geometry", [[at(x,y), at(sx,y), at(sx,sy), at(x,sy)]],
        k % 3 === 0 ? "chalk" : k % 3 === 1 ? color : "slate", mix(0.12, 0.41, r())));
    }
    const shell = new Float32Array(count).fill(-0.2);
    for (const i of cells) {
      const p = point(i);
      shell[i] = land[i] - threshold * 0.76 + noise(p.x * 35, p.y * 35, j + 61) * 0.31 - 0.055;
    }
    lower.push(shape("geometry", contours(shell), color, mix(0.33, 0.75, r())));
    if (j % 3 === 0) {
      const a = mix(-0.46, 0.12, r()), b = mix(-0.5, -0.23, r());
      const c = Math.min(a + mix(0.20, 0.40, r()), 0.49), d = Math.min(b + mix(0.31, 0.54, r()), 0.49);
      covers.push(shape("geometry", [[at(a,b), at(c,b), at(c,d), at(a,d)]], j % 2 ? "chalk" : "paper", mix(0.60, 0.94, r())));
    }
    if (j % 3 === 1 || (j % 3 === 0 && w > h)) {
      const steps = 4 + Math.floor(r() * 7), side = r() < 0.5 ? 1 : -1;
      const row = [];
      for (let k = 0; k <= steps; k++) {
        const x = mix(-0.50, 0.50, k / steps);
        row.push([at(x, side * -0.46), at(x, side * mix(-0.09, 0.55, r()))]);
      }
      for (let k = 0; k < 4; k++) {
        const y = mix(-0.45, 0.38, k / 3);
        row.push([at(-0.51,y), at(mix(-0.16, 0.54, r()),y)]);
      }
      framework.push(lines("construction", row, j % 2 ? "ink" : "pale", 0.61, 0.00063));
    }
    if (j % 2 === 0 && j < 12) {
      const radius = Math.max(w, h) * mix(0.58, 1.30, r());
      const origin = at(mix(-0.45, 0.48, r()), mix(-0.43, 0.45, r()));
      const start = r() * 6.28, span = mix(0.8, 2.9, r()), arcs = [];
      for (let k = 0; k < (j % 4 ? 1 : 3); k++) {
        const rr = radius + k * 0.009;
        arcs.push(Array.from({ length: 55 }, (_, i) => {
          const t = start + span * i / 54;
          return frame(origin, angle, Math.cos(t) * rr, Math.sin(t) * rr);
        }));
      }
      arcs.push([at(-0.71, 0.48), at(0.82, 0.48)], [at(-0.49, -0.73), at(-0.49, 0.71)]);
      framework.push(lines("construction", arcs, "ink", mix(0.40, 0.68, r()), 0.00067));
    }
    if (plate.attach) {
      const clipGeometry = contours(plate.attach.map((v) => v - threshold));
      for (const item of [...lower.slice(start), ...covers.slice(coverStart)]) item.clipGeometry = clipGeometry;
    }
  }
  return { lower, covers, framework, barrier, material };
}

function networks(seed, base, architectural, threshold) {
  const { land, density, noise } = base;
  // A shared undulating band permits crossing between pigment masses.
  // Solid construction cells locally interrupt the band and the ridges.
  const mask = new Uint8Array(count), cells = [], owner = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const p = point(i), b = land[i];
    const frequency = noise(p.x * 5.4, p.y * 5.4, 84) * 0.32 + noise(p.x * 12, p.y * 12, 85) * 0.09;
    const near = b > threshold - 0.18 && b < threshold + 0.24 + frequency;
    if ((near || (b > threshold && density[i] > 0.58 + frequency)) && (!architectural.barrier[i] || frequency > 0.11)) {
      mask[i] = 1; owner[i] = 1; cells.push(i);
    }
  }
  const canStep = (a, b) => Boolean(mask[a] && mask[b]);
  const net = weightedRidges(seed + "/comparison foam", { mask, owner, cells, canStep }, { capacity: density }, Math.min(26, cells.length * 0.0041));
  const dark = [], light = [], trace = new Uint8Array(count);
  const r = stream(seed, "warped cellular traces");
  const branches = [];
  for (const path of net.paths) {
    const [a, b] = path.points;
    const len = distance(a, b), steps = Math.ceil(len / 0.0037);
    let points = [];
    const tone = land[cell(lerp(a, b, 0.5))] > threshold + 0.13;
    const list = tone ? light : dark, rendered = [];
    const flush = () => {
      if (points.length > 2) { list.push(points); rendered.push(points); }
      points = [];
    };
    for (let j = 0; j <= steps; j++) {
      const p = lerp(a, b, j / steps);
      const q = { x: p.x + 0.023 * noise(p.x * 18, p.y * 18, 103) + 0.003 * noise(p.x * 72, p.y * 72, 107),
        y: p.y + 0.022 * noise(p.x * 18, p.y * 18, 104) + 0.003 * noise(p.x * 72, p.y * 72, 108) };
      const i = cell(q);
      if (i < 0 || !mask[i]) { flush(); continue; }
      trace[i] = 1; points.push(q);
    }
    flush();
    if (rendered.length && len > 0.037 && r() < 0.32) {
      const run = rendered.reduce((a, b) => b.length > a.length ? b : a);
      const p = run[Math.floor((run.length - 1) * mix(0.19, 0.81, r()))];
      const i = cell(p);
      if (i < 0 || !mask[i]) continue;
      const axis = base.orientation[i] + mix(-0.91, 0.91, r());
      const q = [p];
      let tip = p;
      for (let k = 0; k < 8; k++) {
        const a0 = axis + noise(tip.x * 20, tip.y * 20, 111) * 0.83;
        const next = frame(tip, a0, mix(0.003, 0.008, r()), 0);
        const n = cell(next);
        if (n < 0 || !mask[n]) break;
        q.push(next); trace[n] = 1; tip = next;
      }
      if (q.length > 2) branches.push(q);
    }
  }
  const growthTraces = base.branches.filter((_, i) => i % 3 !== 1).map((branch) => branch.points);
  return { mask, trace, metrics: net.metrics, layers: [
    lines("cellular", dark, "ink", 0.82, 0.00146), lines("cellular", light, "pale", 0.79, 0.00148),
    lines("cellular", branches, "ink", 0.58, 0.00074),
    lines("cellular", growthTraces, "pale", 0.42, 0.00074),
  ] };
}

function ornament(seed, base, architecture, threshold) {
  const r = stream(seed, "ornamental frames"), dark = [], light = [];
  const centers = [];
  for (const [j, plate] of base.plates.entries()) {
    const { center, angle, width, height } = plate;
    if (centers.length >= 7 || centers.some((p) => distance(p, center) < 0.115) || r() < 0.34) continue;
    centers.push(center);
    const spacing = mix(0.019, 0.032, r()), x0 = Math.ceil(width * 0.68 / spacing), y0 = Math.ceil(height * 0.63 / spacing);
    for (let x = -x0; x <= x0; x++) for (let y = -y0; y <= y0; y++) {
      const p = frame(center, angle, x * spacing, y * spacing);
      const i = cell(p);
      if (i < 0 || base.land[i] < threshold - 0.05 || r() < 0.13 || (!architecture.material[i] && r() < 0.70)) continue;
      if (base.noise(p.x * 14, p.y * 14, j + 91) < -0.44) continue;
      const lightInk = j % 3 === 1, target = lightInk ? light : dark;
      if (j % 3) target.push(...motifPaths(p, spacing * mix(0.76, 1.05, r()), angle, j % 2 ? "quadrant" : "diamond"));
      else {
        const radius = spacing * mix(0.27, 0.34, r());
        for (let k = 0; k < 4; k++) {
          const a = angle + (k + 0.5) * Math.PI / 2;
          target.push([p, frame(p, a, radius * 0.72, -radius * 0.24), frame(p, a, radius, 0), frame(p, a, radius * 0.72, radius * 0.24), p]);
        }
      }
    }
  }
  return [lines("repeat", dark, "slate", 0.91, 0.00112), lines("repeat", light, "pale", 0.88, 0.00115)];
}

function deposition(seed, base, net, threshold) {
  const r = stream(seed, "grain clusters"), { land, density, noise } = base;
  const bins = Object.fromEntries(pigments.concat(["pale", "ink"]).map((c) => [c, []]));
  const striae = [];
  for (let j = 0; j < 24500; j++) {
    const p = { x: r() * 1.5, y: r() };
    const i = cell(p), activity = land[i];
    const edge = Math.exp(-Math.abs(activity - threshold + 0.021) / 0.125);
    const film = clamp(0.30 + 0.68 * noise(p.x * 19, p.y * 19, 116) + 0.26 * noise(p.x * 71, p.y * 71, 120));
    const eligible = 0.74 * edge + 0.33 * Number(net.trace[i]) + 0.34 * Number(activity > threshold) * density[i];
    if (r() > eligible * film || activity < threshold - 0.21) continue;
    const c = activity > threshold + 0.07 && r() < 0.44 ? "pale" :
      r() < 0.32 ? "ink" : pigments[Math.floor(r() * pigments.length)];
    const radius = (0.00043 + r() ** 2.4 * 0.0029) * (0.73 + edge * 0.60);
    bins[c].push({ ...p, radius });
    if (j % 7 === 0 && density[i] > 0.53 && r() < 0.58) {
      const angle = base.orientation[i] + Math.PI / 2 + mix(-0.23, 0.23, r());
      striae.push([p, frame(p, angle, mix(0.004, 0.021, r()), 0)]);
    }
  }
  return [
    ...Object.entries(bins).filter(([, all]) => all.length).map(([c, dots]) => layer("grain", "dots", dots, c, c === "pale" ? 0.52 : 0.55)),
    lines("grain", striae, "ink", 0.32, 0.00058),
  ];
}

export function generateComposition(seed, mode) {
  if (!modes.some(({ id }) => id === mode)) throw new RangeError(`Unknown composition mode ${mode}`);
  const key = String(seed);
  return composeFoundation(key, mode, foundation(key, mode));
}

export function composeFoundation(key, mode, base) {
  const mass = masses(key, base, mode);
  const architecture = plateLayer(key, base, mass.threshold);
  const net = networks(key, base, architecture, mass.threshold);
  const repeat = ornament(key, base, architecture, mass.threshold);
  const grain = deposition(key, base, net, mass.threshold);
  const layers = [...mass.result, ...architecture.lower, ...grain, ...net.layers, ...repeat, ...architecture.covers, ...architecture.framework];
  const area = base.land.reduce((sum, v, i) => sum + Number(v > mass.threshold || architecture.material[i]), 0) / count;
  return {
    seed: key, mode, layers, foundation: base, macroFootprint: mass.footprint, networkMask: net.mask, barriers: architecture.barrier,
    metrics: { area, plates: base.plates.length, branches: base.branches.length, joins: base.joins.length,
      obstructions: base.obstructions.length, ridgeLength: net.metrics.length,
      granules: grain.reduce((sum, l) => sum + (l.type === "dots" ? l.geometry.length : 0), 0) },
  };
}
