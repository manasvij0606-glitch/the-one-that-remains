export const studySeeds = [
  "lintel", "threshold", "alcove", "abutment", "partition", "sill",
  "jamb", "pier", "return", "bay", "setback", "recess",
];

const width = 1.5;
const height = 1;
const columns = 120;
const rows = 80;
const cellSize = width / columns;
const cellCount = columns * rows;
const crossingResistance = 0.31;
const studyCache = new Map();
export const grid = Object.freeze({ width, height, columns, rows, cellSize });

function randomStream(seed, name) {
  let state = 2166136261;
  for (const character of JSON.stringify([seed, name])) {
    state = Math.imul(state ^ character.codePointAt(0), 16777619);
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let bits = Math.imul(state ^ (state >>> 15), state | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (random, low, high) => low + random() * (high - low);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const cellX = (index) => (index % columns + 0.5) * cellSize;
const cellY = (index) => (Math.floor(index / columns) + 0.5) * cellSize;

function kernel(x, y, influence) {
  const dx = x - influence.x;
  const dy = y - influence.y;
  const u = (dx * influence.cosine + dy * influence.sine) / influence.length;
  const v = (dy * influence.cosine - dx * influence.sine) / influence.breadth;
  return influence.weight * Math.max(0, 1 - u * u - v * v) ** 2;
}

function makeInfluence(random, scale, weight) {
  const angle = random() * Math.PI;
  return {
    x: between(random, 0.02, width - 0.02), y: between(random, 0.02, height - 0.02),
    length: between(random, 0.44, 0.86) * scale, breadth: between(random, 0.24, 0.48) * scale,
    cosine: Math.cos(angle), sine: Math.sin(angle), weight,
  };
}

function makeFields(seed) {
  const random = randomStream(seed, "fields");
  const active = Array.from({ length: 2 + Math.floor(random() * 3) }, (_, index) =>
    makeInfluence(random, 1, index === 0 ? 1 : between(random, 0.42, 0.91)));
  const quiet = Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
    makeInfluence(random, between(random, 0.65, 1.18), between(random, 0.45, 1)));
  const variation = Array.from({ length: 9 }, () =>
    makeInfluence(random, between(random, 0.3, 0.72), between(random, 0.12, 0.85)));
  const activity = new Float32Array(cellCount);
  const restraint = new Float32Array(cellCount);
  const baseCost = new Float32Array(cellCount);
  for (let cell = 0; cell < cellCount; cell++) {
    const x = cellX(cell);
    const y = cellY(cell);
    const energy = active.reduce((sum, item) => sum + kernel(x, y, item), 0);
    const reserve = quiet.reduce((sum, item) => sum + kernel(x, y, item), 0);
    const modulation = variation.reduce((sum, item) => sum + kernel(x, y, item), 0);
    activity[cell] = clamp(0.06 + energy - 0.58 * reserve, 0.015, 1);
    restraint[cell] = clamp(reserve, 0, 1);
    baseCost[cell] = 0.82 + 1.75 * restraint[cell] + 0.75 * (1 - activity[cell]) + 0.67 * modulation;
  }
  return { activity, restraint, baseCost };
}

function weightedLocations(activity, exponent) {
  let total = 0;
  const weights = activity.map((value) => (total += value ** exponent));
  return (random) => {
    const target = random() * total;
    let low = 0;
    let high = weights.length - 1;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (target < weights[middle]) high = middle;
      else low = middle + 1;
    }
    return low;
  };
}

function makeSources(seed, activity) {
  const random = randomStream(seed, "sources");
  const sample = weightedLocations(activity, between(random, 0.70, 1.90));
  const spacing = between(random, 0.13, 0.25);
  const count = 3 + Math.floor(random() * 4);
  const dominantScale = between(random, 0.85, 1.18);
  const sources = [];
  for (let attempt = 0; attempt < count * 140 && sources.length < count; attempt++) {
    const cell = sample(random);
    const x = cellX(cell);
    const y = cellY(cell);
    if (sources.some((source) => Math.hypot(x - source.x, y - source.y) < spacing)) continue;
    const budget = sources.length === 0
      ? between(random, 0.49, 0.68) * dominantScale
      : between(random, 0.14, sources.length < 3 ? 0.55 : 0.35) * dominantScale;
    sources.push({ id: sources.length + 1, cell, x, y, budget });
  }
  return sources;
}

function makeConstruction(seed, activity) {
  const random = randomStream(seed, "construction");
  const sample = weightedLocations(activity, between(random, 0.32, 0.95));
  const arrangement = ["Parallel spans", "Local junctions", "Independent spans"][Math.floor(random() * 3)];
  const direction = random() * Math.PI;
  const groups = arrangement === "Independent spans" ? 3 + Math.floor(random() * 3) : 1 + Math.floor(random() * 3);
  const centers = [];
  const spans = [];
  for (let group = 0; group < groups; group++) {
    let center;
    for (let attempt = 0; attempt < 24; attempt++) {
      const cell = sample(random);
      const candidate = { x: cellX(cell), y: cellY(cell) };
      if (centers.every((other) => Math.hypot(candidate.x - other.x, candidate.y - other.y) > 0.22)) {
        center = candidate;
        centers.push(center);
        break;
      }
    }
    if (!center) continue;
    const angle = arrangement === "Parallel spans" ? direction + between(random, -0.28, 0.28) : random() * Math.PI;
    const count = arrangement === "Independent spans" ? 1 : 2 + Math.floor(random() * 3);
    const spacing = between(random, 0.067, 0.21);
    for (let index = 0; index < count; index++) {
      const offset = (index - (count - 1) / 2) * spacing;
      const swing = arrangement === "Local junctions" && index % 2 ? Math.PI / 2 : 0;
      const turn = angle + swing + between(random, -0.12, 0.12);
      const length = between(random, count === 1 ? 0.24 : 0.20, count === 1 ? 0.92 : 0.76);
      const x = center.x - Math.sin(angle) * offset;
      const y = center.y + Math.cos(angle) * offset;
      const dx = Math.cos(turn) * length;
      const dy = Math.sin(turn) * length;
      const gaps = [];
      if (random() < 0.73) {
        const half = between(random, 0.055, 0.18);
        const middle = between(random, 0.20, 0.80);
        gaps.push([middle - half, middle + half]);
      }
      if (length > 0.56 && random() < 0.23) {
        const start = between(random, 0.13, 0.81);
        gaps.push([start, Math.min(start + between(random, 0.07, 0.15), 0.94)]);
      }
      spans.push({
        id: spans.length + 1, x: x - dx / 2, y: y - dy / 2, dx, dy, gaps,
        strength: between(random, 0.58, 1.24),
      });
    }
  }
  return { arrangement, spans };
}

function crossingAt(span, x, y, dx, dy) {
  const divisor = dx * span.dy - dy * span.dx;
  if (Math.abs(divisor) < 1e-12) return -1;
  const rx = span.x - x;
  const ry = span.y - y;
  const t = (rx * span.dy - ry * span.dx) / divisor;
  const u = (rx * dy - ry * dx) / divisor;
  return t > 0 && t <= 1 && u >= 0 && u <= 1 ? u : -1;
}

const steps = [[1, 0], [0, 1], [1, 1], [-1, 1], [-1, 0], [0, -1], [-1, -1], [1, -1]];
const offsets = steps.map(([x, y]) => x + y * columns);

function buildGraph(baseCost, spans) {
  const base = new Float64Array(cellCount * 8).fill(Infinity);
  const extra = new Float64Array(cellCount * 8);
  const crossings = [];
  for (let cell = 0; cell < cellCount; cell++) {
    const col = cell % columns;
    const row = Math.floor(cell / columns);
    const x = cellX(cell);
    const y = cellY(cell);
    for (let direction = 0; direction < 4; direction++) {
      const [dc, dr] = steps[direction];
      if (col + dc < 0 || col + dc >= columns || row + dr >= rows) continue;
      const next = cell + offsets[direction];
      const dx = dc * cellSize;
      const dy = dr * cellSize;
      const cost = Math.hypot(dx, dy) * (baseCost[cell] + baseCost[next]) / 2;
      const out = cell * 8 + direction;
      const back = next * 8 + direction + 4;
      base[out] = base[back] = cost;
      for (const span of spans) {
        const u = crossingAt(span, x, y, dx, dy);
        if (u < 0 || span.gaps.some(([start, end]) => u >= start && u <= end)) continue;
        const penalty = crossingResistance * span.strength;
        extra[out] += penalty;
        crossings.push({ spanId: span.id, x: span.x + u * span.dx, y: span.y + u * span.dy, penalty });
      }
      extra[back] = extra[out];
    }
  }
  return { base, extra, crossings };
}

class MinHeap {
  items = [];

  push(entry) {
    const items = this.items;
    let index = items.length;
    items.push(entry);
    while (index > 0) {
      const parent = (index - 1) >>> 1;
      if (items[parent].cost <= entry.cost) break;
      items[index] = items[parent];
      index = parent;
    }
    items[index] = entry;
  }

  pop() {
    const items = this.items;
    const minimum = items[0];
    const last = items.pop();
    if (!items.length) return minimum;
    let index = 0;
    while (index * 2 + 1 < items.length) {
      let child = index * 2 + 1;
      if (child + 1 < items.length && items[child + 1].cost < items[child].cost) child++;
      if (items[child].cost >= last.cost) break;
      items[index] = items[child];
      index = child;
    }
    items[index] = last;
    return minimum;
  }
}

function solve(graph, source, resistance) {
  const distance = new Float64Array(cellCount).fill(Infinity);
  const previous = new Int32Array(cellCount).fill(-1);
  const heap = new MinHeap();
  distance[source.cell] = 0;
  heap.push({ cell: source.cell, cost: 0 });
  while (heap.items.length) {
    const entry = heap.pop();
    if (entry.cost !== distance[entry.cell]) continue;
    for (let direction = 0; direction < 8; direction++) {
      const edge = entry.cell * 8 + direction;
      if (!Number.isFinite(graph.base[edge])) continue;
      const next = entry.cell + offsets[direction];
      const cost = entry.cost + graph.base[edge] + resistance * graph.extra[edge];
      if (cost >= distance[next]) continue;
      distance[next] = cost;
      previous[next] = entry.cell;
      heap.push({ cell: next, cost });
    }
  }
  return { source, distance, previous };
}

function floodMetrics(mask, target) {
  const visited = new Uint8Array(cellCount);
  let components = 0;
  let openings = 0;
  let openingCells = 0;
  for (let cell = 0; cell < cellCount; cell++) {
    if (visited[cell] || Boolean(mask[cell]) !== target) continue;
    const queue = [cell];
    visited[cell] = 1;
    let touchesEdge = false;
    for (let index = 0; index < queue.length; index++) {
      const current = queue[index];
      const col = current % columns;
      const row = Math.floor(current / columns);
      if (col === 0 || row === 0 || col === columns - 1 || row === rows - 1) touchesEdge = true;
      // Side-connected foreground and corner-connected background give a consistent digital topology.
      const directions = target ? [0, 1, 4, 5] : [0, 1, 2, 3, 4, 5, 6, 7];
      for (const direction of directions) {
        const [dx, dy] = steps[direction];
        if (col + dx < 0 || col + dx >= columns || row + dy < 0 || row + dy >= rows) continue;
        const next = current + offsets[direction];
        if (visited[next] || Boolean(mask[next]) !== target) continue;
        visited[next] = 1;
        queue.push(next);
      }
    }
    components++;
    if (!touchesEdge) {
      openings++;
      openingCells += queue.length;
    }
  }
  return { components, openings, openingCells };
}

function makeVariant(graph, sources, resistance) {
  const regions = sources.map((source) => solve(graph, source, resistance));
  const coverage = new Uint8Array(cellCount);
  for (const { source, distance } of regions) {
    for (let cell = 0; cell < cellCount; cell++) if (distance[cell] <= source.budget) coverage[cell]++;
  }
  let occupied = 0;
  let overlap = 0;
  const boundary = new Set();
  for (let cell = 0; cell < cellCount; cell++) {
    if (coverage[cell] === 0) continue;
    occupied++;
    if (coverage[cell] > 1) overlap++;
    const col = cell % columns;
    const row = Math.floor(cell / columns);
    if (col === columns - 1 || !coverage[cell + 1]) boundary.add(cell * 4);
    if (row === rows - 1 || !coverage[cell + columns]) boundary.add(cell * 4 + 1);
    if (col === 0 || !coverage[cell - 1]) boundary.add(cell * 4 + 2);
    if (row === 0 || !coverage[cell - columns]) boundary.add(cell * 4 + 3);
  }
  const empty = floodMetrics(coverage, false);
  const connected = floodMetrics(coverage, true);
  return {
    regions, coverage, boundary,
    metrics: {
      occupied: occupied / cellCount, overlap: overlap / cellCount, components: connected.components,
      openings: empty.openings, openingArea: empty.openingCells / cellCount, perimeter: boundary.size * cellSize,
    },
  };
}

export function compareSeed(seed) {
  const key = String(seed);
  if (studyCache.has(key)) return studyCache.get(key);
  const fields = makeFields(key);
  const sources = makeSources(key, fields.activity);
  const construction = makeConstruction(key, fields.activity);
  const graph = buildGraph(fields.baseCost, construction.spans);
  const off = makeVariant(graph, sources, 0);
  const on = makeVariant(graph, sources, 1);
  const boundaryDelta = [...off.boundary].filter((edge) => !on.boundary.has(edge)).length
    + [...on.boundary].filter((edge) => !off.boundary.has(edge)).length;
  const result = {
    seed: key, grid, fields, sources, construction, crossings: graph.crossings, off, on,
    boundaryChange: boundaryDelta / new Set([...off.boundary, ...on.boundary]).size,
  };
  if (studySeeds.includes(key)) studyCache.set(key, result);
  return result;
}
