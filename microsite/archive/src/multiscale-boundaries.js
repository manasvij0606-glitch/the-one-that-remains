import { generateFormations, methods, seeds } from "./formations.js";

export { methods, seeds };
export const grid = Object.freeze({ width: 240, height: 160, unit: 1 / 160 });
export const tests = Object.freeze([
  { id: "control", label: "Control · original" },
  { id: "low", label: "01 · Low-frequency fBm" },
  { id: "multi", label: "02 · Multiscale fBm" },
  { id: "warp", label: "03 · Domain warp" },
  { id: "sdf", label: "04 · Multiscale SDF" },
  { id: "sdfWarp", label: "05 · SDF domain warp" },
]);
export const settings = Object.freeze({
  frequency: 2.1, lacunarity: 2.08, persistence: 0.52, lowOctaves: 2, multiscaleOctaves: 5,
  boundaryAmplitude: 0.177, warpFrequency: 2.4, warpAmplitude: 0.192, warpLevels: 2, warpGain: 0.46,
  protectionCore: 0.019, protectionFeather: 0.067, frameFeather: 0.066, curvatureStep: 0.04,
});

const { width, height, unit } = grid;
const count = width * height;
const artworkWidth = width * unit;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const fade = (t) => t ** 3 * (t * (t * 6 - 15) + 10);

function stream(seed, name) {
  let state = 2166136261;
  for (const char of JSON.stringify([seed, name])) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function gradientNoise(seed, name) {
  const random = stream(seed, name);
  const order = Uint8Array.from({ length: 256 }, (_, index) => index);
  for (let index = 255; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [order[index], order[other]] = [order[other], order[index]];
  }
  const gradients = Array.from({ length: 8 }, (_, index) => [
    Math.cos(index * Math.PI / 4), Math.sin(index * Math.PI / 4),
  ]);
  const dot = (x, y, a, b) => {
    const [dx, dy] = gradients[order[(order[x & 255] + y) & 255] & 7];
    return dx * a + dy * b;
  };
  return (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const a = x - i;
    const b = y - j;
    return mix(mix(dot(i, j, a, b), dot(i + 1, j, a - 1, b), fade(a)),
      mix(dot(i, j + 1, a, b - 1), dot(i + 1, j + 1, a - 1, b - 1), fade(a)), fade(b));
  };
}

function fbm(noise, x, y, octaves, config, strength) {
  let frequency = config.frequency;
  let weight = 1;
  let total = 0;
  for (let octave = 0; octave < octaves; octave++) {
    total += weight * noise(x * frequency + 19.1 * octave, y * frequency + 7.4 * octave)
      * (octave < 2 ? 1 : strength);
    frequency *= config.lacunarity;
    weight *= config.persistence;
  }
  return total;
}

function rasterise(run) {
  const labels = new Uint16Array(count);
  const formationLookup = new Map(run.groups.flatMap((group) => group.regionIds.map((id) => [id, group.label])));
  for (const region of run.regions) {
    const id = formationLookup.get(region.id);
    if (!id) continue;
    const polygon = region.polygon;
    const xs = polygon.map((point) => point.x / unit);
    const ys = polygon.map((point) => point.y / unit);
    const left = clamp(Math.floor(Math.min(...xs)), 0, width);
    const right = clamp(Math.ceil(Math.max(...xs)), 0, width);
    const top = clamp(Math.floor(Math.min(...ys)), 0, height);
    const bottom = clamp(Math.ceil(Math.max(...ys)), 0, height);
    for (let row = top; row < bottom; row++) {
      for (let col = left; col < right; col++) {
        if (xs.every((x, i) => {
          const j = (i + 1) % xs.length;
          return (xs[j] - x) * (row + 0.5 - ys[i]) - (ys[j] - ys[i]) * (col + 0.5 - x) >= -1e-8;
        })) labels[row * width + col] = id;
      }
    }
  }
  return labels;
}

function distanceTo(labels, accept) {
  const max = Math.max(width, height);
  const f = new Float64Array(max);
  const envelope = new Int32Array(max);
  const start = new Float64Array(max + 1);
  const rowResult = new Float64Array(count);
  const result = new Float64Array(count);
  // Squared Euclidean distances via separable lower envelopes of parabolas.
  function sweep(length, save) {
    let end = -1;
    for (let q = 0; q < length; q++) {
      if (!Number.isFinite(f[q])) continue;
      let crossing = -Infinity;
      while (end >= 0) {
        const p = envelope[end];
        crossing = (f[q] + q * q - f[p] - p * p) / (2 * (q - p));
        if (crossing > start[end]) break;
        end--;
      }
      end++;
      envelope[end] = q;
      start[end] = end === 0 ? -Infinity : crossing;
    }
    if (end < 0) {
      for (let q = 0; q < length; q++) save(q, Infinity);
      return;
    }
    start[end + 1] = Infinity;
    let i = 0;
    for (let q = 0; q < length; q++) {
      while (start[i + 1] < q) i++;
      const p = envelope[i];
      save(q, f[p] + (q - p) ** 2);
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) f[x] = accept(labels[y * width + x]) ? 0 : Infinity;
    sweep(width, (x, value) => { rowResult[y * width + x] = value; });
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = rowResult[y * width + x];
    sweep(height, (y, value) => { result[y * width + x] = value; });
  }
  return result;
}

function signedDistance(labels, accept) {
  const inside = distanceTo(labels, accept);
  const outside = distanceTo(labels, (id) => !accept(id));
  return Float32Array.from(labels, (id, i) => {
    const d = Math.min(Math.hypot(width, height), Math.sqrt(accept(id) ? outside[i] : inside[i]));
    return (accept(id) ? 1 : -1) * (d - 0.5) * unit;
  });
}

function discrete(labels, x, y) {
  const a = clamp(Math.floor(x / unit), 0, width - 1);
  const b = clamp(Math.floor(y / unit), 0, height - 1);
  return labels[b * width + a];
}

function protectedEdges(seed, run, labels) {
  const random = stream(seed, "protected boundary sections");
  const candidates = [];
  for (const region of run.regions) {
    if (!region.occupied) continue;
    const { polygon } = region;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i];
      const b = polygon[(i + 1) % polygon.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length < 0.13) continue;
      const x = (a.x + b.x) / 2;
      const y = (a.y + b.y) / 2;
      if (Math.min(x, artworkWidth - x, y, 1 - y) < 2 * unit) continue;
      const r = 2 * unit / length;
      const first = discrete(labels, x + r * dy, y - r * dx);
      const second = discrete(labels, x - r * dy, y + r * dx);
      if (first === second) continue;
      const t = 0.12 + 0.17 * random();
      const end = 0.72 + 0.16 * random();
      candidates.push({ a: { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) },
        b: { x: mix(a.x, b.x, end), y: mix(a.y, b.y, end) }, x, y, rank: length * (0.35 + 0.65 * random()) });
    }
  }
  const segments = [];
  for (const candidate of candidates.sort((a, b) => b.rank - a.rank)) {
    if (segments.some((edge) => Math.hypot(edge.x - candidate.x, edge.y - candidate.y) < 0.17)) continue;
    segments.push(candidate);
    if (segments.length >= Math.ceil(candidates.length * 0.20) || segments.length >= 4) break;
  }
  return segments;
}

function segmentDistance(x, y, { a, b }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
}

function bilinear(field, x, y) {
  const a = clamp(x / unit - 0.5, 0, width - 1);
  const b = clamp(y / unit - 0.5, 0, height - 1);
  const c = Math.floor(a);
  const r = Math.floor(b);
  const next = Math.min(c + 1, width - 1);
  const row = Math.min(r + 1, height - 1);
  return mix(mix(field[r * width + c], field[r * width + next], a - c),
    mix(field[row * width + c], field[row * width + next], a - c), b - r);
}

function rasterComponents(labels) {
  const visited = new Uint8Array(count);
  const voids = new Uint8Array(count);
  const positive = [];
  const holes = [];
  let open = 0;
  const neighbours = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];
  for (let start = 0; start < count; start++) {
    if (visited[start]) continue;
    const solid = Boolean(labels[start]);
    const cells = [start];
    visited[start] = 1;
    let edge = false;
    for (const i of cells) {
      const x = i % width;
      const y = Math.floor(i / width);
      edge ||= x === 0 || x === width - 1 || y === 0 || y === height - 1;
      for (let n = 0; n < (solid ? 4 : 8); n++) {
        const [dx, dy] = neighbours[n];
        if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
        const next = i + dx + dy * width;
        if (visited[next] || Boolean(labels[next]) !== solid) continue;
        cells.push(next);
        visited[next] = 1;
      }
    }
    if (solid) positive.push(cells);
    else {
      if (edge) open++;
      else holes.push(cells.length / count);
      for (const i of cells) voids[i] = edge ? 1 : 2;
    }
  }
  return { positive, holes, open, voids };
}

function contours(values, outside = -1) {
  const stride = width + 2;
  const value = (x, y) => x === 0 || y === 0 || x > width || y > height
    ? outside : values[(y - 1) * width + x - 1];
  const vertices = new Map();
  const links = [];
  for (let y = 0; y <= height; y++) {
    for (let x = 0; x <= width; x++) {
      const corners = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]];
      const samples = corners.map(([a, b]) => value(a, b));
      if (samples.every((v) => v > 0) || samples.every((v) => v <= 0)) continue;
      const crossings = [];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        if ((samples[i] > 0) === (samples[j] > 0)) continue;
        const [a, b] = corners[i];
        const [c, d] = corners[j];
        const key = (Math.min(a, c) + Math.min(b, d) * stride) * 2 + Number(a === c);
        if (!vertices.has(key)) {
          const t = samples[i] / (samples[i] - samples[j]);
          vertices.set(key, { x: clamp((mix(a, c, t) - 0.5) * unit, 0, artworkWidth),
            y: clamp((mix(b, d, t) - 0.5) * unit, 0, 1), edges: [] });
        }
        crossings.push(vertices.get(key));
      }
      const pairs = crossings.length === 2 ? [[0, 1]]
        : samples[0] > 0 ? [[3, 0], [1, 2]] : [[0, 1], [2, 3]];
      for (const [a, b] of pairs) {
        const link = { start: crossings[a], end: crossings[b], seen: false };
        links.push(link);
        link.start.edges.push(link);
        link.end.edges.push(link);
      }
    }
  }
  const rings = [];
  for (const link of links) {
    if (link.seen) continue;
    const ring = [];
    const head = link.start;
    let point = head;
    let next = link;
    do {
      ring.push({ x: point.x, y: point.y });
      next.seen = true;
      point = next.start === point ? next.end : next.start;
      next = point.edges.find((edge) => !edge.seen);
    } while (point !== head && next);
    if (point === head && ring.length > 2) rings.push(ring);
  }
  return rings;
}

function outlineStats(rings, step) {
  let length = 0;
  let squareTurns = 0;
  let turns = 0;
  for (const ring of rings) {
    const ends = [0];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      ends.push(ends.at(-1) + Math.hypot(b.x - a.x, b.y - a.y));
    }
    const perimeter = ends.at(-1);
    length += perimeter;
    const samples = Math.floor(perimeter / step);
    if (samples < 4) continue;
    const points = [];
    let segment = 0;
    for (let i = 0; i < samples; i++) {
      const at = i * perimeter / samples;
      while (ends[segment + 1] <= at) segment++;
      const t = (at - ends[segment]) / (ends[segment + 1] - ends[segment]);
      const a = ring[segment];
      const b = ring[(segment + 1) % ring.length];
      points.push({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) });
    }
    for (let i = 0; i < samples; i++) {
      const a = points[i];
      const b = points[(i + 1) % samples];
      const c = points[(i + 2) % samples];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const ex = c.x - b.x;
      const ey = c.y - b.y;
      const turn = Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey);
      squareTurns += turn ** 2;
      turns++;
    }
  }
  return { length, curvature: turns ? Math.sqrt(squareTurns / turns) * 180 / Math.PI : 0 };
}

function interfacePairs(labels) {
  const pairs = new Map();
  for (let i = 0; i < count; i++) {
    if (!labels[i]) continue;
    const a = labels[i];
    const next = [i % width + 1 < width ? labels[i + 1] : 0, i + width < count ? labels[i + width] : 0];
    for (const b of next) {
      if (!b || a === b) continue;
      const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
  }
  return new Set([...pairs].filter(([, length]) => length >= 3).map(([key]) => key));
}

function normal(field, i) {
  const col = i % width;
  const row = Math.floor(i / width);
  const dx = field[col === width - 1 ? i : i + 1] - field[col === 0 ? i : i - 1];
  const dy = field[row === height - 1 ? i : i + width] - field[row === 0 ? i : i - width];
  const length = Math.hypot(dx, dy);
  return length ? [dx / length, dy / length] : [0, 0];
}

function shapeWinner(fields, x, y, index, offset = 0) {
  let best = -Infinity;
  let id = 0;
  let candidates = 0;
  for (const field of fields) {
    const value = index === null ? bilinear(field.values, x, y) : field.values[index];
    if (value + offset > 0) candidates++;
    if (value > best) {
      best = value;
      id = field.id;
    }
  }
  return { id, candidates };
}

function result(source, config, target, original, protection) {
  const { labels, implicit, dx, dy, levelOffset, potentialGaps, potentialOverlap } = target;
  const mask = rasterComponents(labels);
  const outline = contours(Int8Array.from(labels, (id) => id ? 1 : -1));
  const paths = implicit ? contours(implicit, -unit / 2) : outline;
  const shape = outlineStats(outline, config.curvatureStep);
  const pairs = interfacePairs(labels);
  const present = new Set(labels);
  const lostSmall = original.smallParts.filter((part) => part.every((cell) => {
    const x = cell % width;
    const y = Math.floor(cell / width);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
        if (labels[(y + dy) * width + x + dx] === source[cell]) return false;
      }
    }
    return true;
  })).length;
  const changed = { added: 0, removed: 0, protected: 0, protectedChanged: 0, folds: 0 };
  for (let i = 0; i < count; i++) {
    const a = Boolean(source[i]);
    const b = Boolean(labels[i]);
    if (a !== b) changed[b ? "added" : "removed"]++;
    if (protection[i] === 0) {
      changed.protected++;
      if (a !== b) changed.protectedChanged++;
    }
    if (dx && !levelOffset && i % width < width - 1 && i + width < count) {
      const xx = 1 + (dx[i + 1] - dx[i]) / unit;
      const xy = (dx[i + width] - dx[i]) / unit;
      const yx = (dy[i + 1] - dy[i]) / unit;
      const yy = 1 + (dy[i + width] - dy[i]) / unit;
      if (xx * yy - xy * yx <= 0) changed.folds++;
    }
  }
  return { labels, paths, dx, dy, voids: mask.voids, metrics: {
    occupied: (original.occupied + changed.added - changed.removed) / count,
    added: changed.added / count, removed: changed.removed / count,
    length: shape.length, curvature: shape.curvature, connected: mask.positive.length,
    openings: mask.holes.length, openingArea: mask.holes.reduce((sum, area) => sum + area, 0), frameOpen: mask.open,
    microParts: mask.positive.filter((part) => part.length <= count * 0.001).length,
    lostFormations: [...original.ids].filter((id) => !present.has(id)).length, lostSmall,
    adjacencyLost: [...original.pairs].filter((pair) => !pairs.has(pair)).length,
    adjacencyGained: [...pairs].filter((pair) => !original.pairs.has(pair)).length,
    overlap: potentialOverlap / count, seamGap: potentialGaps / count, folds: dx && !levelOffset ? changed.folds / count : null,
    protectedChanged: changed.protected ? changed.protectedChanged / changed.protected : 0,
  } };
}

export function generateBoundaries(seed, approach, configuration = {}, input = generateFormations(seed)) {
  const config = { ...settings, ...configuration };
  const run = input.methods[approach];
  const source = rasterise(run);
  const protect = protectedEdges(input.seed, run, source);
  const union = signedDistance(source, Boolean);
  const ids = new Set(source);
  ids.delete(0);
  const fields = [...ids].sort((a, b) => a - b).map((id) => ({ id, values: signedDistance(source, (value) => value === id) }));
  const original = {
    ids, pairs: interfacePairs(source),
    occupied: source.reduce((sum, id) => sum + Number(Boolean(id)), 0),
    smallParts: rasterComponents(source).positive.filter((part) => part.length <= count * 0.003),
  };
  const noise = gradientNoise(input.seed, "normal and SDF");
  const fine = gradientNoise(input.seed, "boundary strength");
  const warpX = gradientNoise(input.seed, "warp x");
  const warpY = gradientNoise(input.seed, "warp y");
  const protection = new Float32Array(count);
  const variants = {};
  for (const { id } of tests.slice(1)) variants[id] = { labels: new Uint16Array(count),
    dx: new Float32Array(count), dy: new Float32Array(count), potentialGaps: 0, potentialOverlap: 0 };
  variants.sdf.implicit = new Float32Array(count);
  variants.sdf.levelOffset = true;
  variants.sdfWarp.implicit = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const x = (i % width + 0.5) * unit;
    const y = (Math.floor(i / width) + 0.5) * unit;
    const edge = Math.min(x, artworkWidth - x, y, 1 - y);
    const distance = protect.reduce((min, segment) => Math.min(min, segmentDistance(x, y, segment)), Infinity);
    const envelope = smooth(clamp(edge / config.frameFeather, 0, 1))
      * smooth(clamp((distance - config.protectionCore) / config.protectionFeather, 0, 1));
    protection[i] = envelope;
    const locality = 0.65 + 0.35 * smooth(clamp(0.5 + fine(x * 2.3, y * 2.3), 0, 1));
    const highBands = 0.48 + 0.52 * smooth(clamp(0.5 + fine(x * 3.2 + 11, y * 3.2), 0, 1));
    const scale = envelope * locality;
    const [nx, ny] = normal(union, i);
    const broad = scale * config.boundaryAmplitude * fbm(noise, x, y, config.lowOctaves, config, highBands);
    const multi = scale * config.boundaryAmplitude * fbm(noise, x, y, config.multiscaleOctaves, config, highBands);
    for (const [id, offset] of [["low", broad], ["multi", multi]]) {
      const variant = variants[id];
      // Backtrace through one normal field for the entire labelled partition.
      variant.dx[i] = nx * offset;
      variant.dy[i] = ny * offset;
      variant.labels[i] = discrete(source, x + nx * offset, y + ny * offset);
    }
    // Test 04 modifies the union zero contour, then resolves formation ownership.
    const level = union[i] + multi;
    const offsetWinner = shapeWinner(fields, x, y, i, multi);
    variants.sdf.implicit[i] = level;
    variants.sdf.dx[i] = nx * multi;
    variants.sdf.dy[i] = ny * multi;
    if (offsetWinner.candidates > 1) variants.sdf.potentialOverlap++;
    if (level > 0) {
      variants.sdf.labels[i] = offsetWinner.id;
      if (!offsetWinner.candidates) variants.sdf.potentialGaps++;
    }
    let qx = x;
    let qy = y;
    let amplitude = scale * config.warpAmplitude;
    let frequency = config.warpFrequency;
    for (let layer = 0; layer < config.warpLevels; layer++) {
      const vx = warpX(qx * frequency + layer * 13.8, qy * frequency - 7.1);
      const vy = warpY(qx * frequency - 9.7, qy * frequency + layer * 11.3);
      qx += amplitude * vx;
      qy += amplitude * vy;
      amplitude *= config.warpGain;
      frequency *= config.lacunarity;
    }
    variants.warp.labels[i] = discrete(source, qx, qy);
    variants.warp.dx[i] = variants.sdfWarp.dx[i] = qx - x;
    variants.warp.dy[i] = variants.sdfWarp.dy[i] = qy - y;
    const warpedLevel = bilinear(union, qx, qy);
    variants.sdfWarp.implicit[i] = warpedLevel;
    if (warpedLevel > 0) {
      const winner = shapeWinner(fields, qx, qy, null);
      variants.sdfWarp.labels[i] = winner.id;
      if (winner.candidates > 1) variants.sdfWarp.potentialOverlap++;
      if (!winner.candidates) variants.sdfWarp.potentialGaps++;
    }
  }
  return { seed: input.seed, approach, config, protection, protect,
    variants: Object.fromEntries(Object.entries({
      control: { labels: source, potentialOverlap: 0, potentialGaps: 0 }, ...variants,
    }).map(([id, variant]) => [id, result(source, config, variant, original, protection)])) };
}
