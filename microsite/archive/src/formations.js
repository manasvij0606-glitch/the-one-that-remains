import { generateComparison, methods, seeds } from "./spatial-organisation.js";

export { methods, seeds };
export const grid = Object.freeze({ width: 192, height: 128, unit: 1 / 128 });
export const operations = Object.freeze([
  { id: "source", label: "Original partitions" },
  { id: "merge", label: "Merge only" },
  { id: "deform", label: "Deform only" },
  { id: "retain", label: "Merge + retained edges" },
  { id: "topology", label: "Close gaps" },
  { id: "erode", label: "Interior erosion" },
  { id: "formed", label: "Merge + deformation" },
  { id: "combined", label: "All operations" },
]);
const { width, height, unit } = grid;
const count = width * height;
const epsilon = 1e-9;
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const pointAt = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function stream(seed, name) {
  let state = 2166136261;
  for (const letter of JSON.stringify([seed, name])) state = Math.imul(state ^ letter.codePointAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let bits = Math.imul(state ^ (state >>> 15), state | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 4294967296;
  };
}

function sourceRaster(regions, includeQuiet = false) {
  const labels = new Uint16Array(count);
  for (const [index, region] of regions.entries()) {
    if (!includeQuiet && !region.occupied) continue;
    const xs = region.polygon.map((point) => point.x / unit);
    const ys = region.polygon.map((point) => point.y / unit);
    const top = clamp(Math.floor(Math.min(...ys)), 0, height);
    const bottom = clamp(Math.ceil(Math.max(...ys)), 0, height);
    const left = clamp(Math.floor(Math.min(...xs)), 0, width);
    const right = clamp(Math.ceil(Math.max(...xs)), 0, width);
    for (let row = top; row < bottom; row++) {
      for (let col = left; col < right; col++) {
        const inside = xs.every((x, i) => {
          const j = (i + 1) % xs.length;
          return (xs[j] - x) * (row + 0.5 - ys[i]) - (ys[j] - ys[i]) * (col + 0.5 - x) >= -epsilon;
        });
        if (inside) labels[row * width + col] = index + 1;
      }
    }
  }
  return labels;
}

function groupRegions(seed, run) {
  const byId = new Map(run.regions.map((region, index) => [region.id, { ...region, index: index + 1 }]));
  const boundaryByPair = new Map();
  const boundaries = run.edges.map((edge, index) => ({ ...edge, id: `edge-${index + 1}` }));
  for (const edge of boundaries) {
    const key = JSON.stringify(edge.ids);
    const pair = boundaryByPair.get(key) ?? { ids: edge.ids, length: 0 };
    pair.length += edge.length;
    boundaryByPair.set(key, pair);
  }
  const parent = new Map([...byId.keys()].map((id) => [id, id]));
  function root(id) {
    while (parent.get(id) !== id) id = parent.get(id);
    return id;
  }
  const weights = new Map(run.regions.map(({ id, area }) => [id, area]));
  const members = new Map(run.regions.map(({ id }) => [id, 1]));
  const random = stream(seed, "merge");
  const maxArea = 0.24 + 0.37 * random();
  const ranked = [];
  for (const pair of boundaryByPair.values()) {
    const [a, b] = pair.ids.map((id) => byId.get(id));
    if (!a.occupied || !b.occupied) continue;
    const small = Math.min(a.area, b.area);
    const ratio = small / Math.max(a.area, b.area);
    const contact = clamp(pair.length / Math.sqrt(small), 0, 1);
    const continuity = 1 - Math.abs(a.quietMean - b.quietMean);
    const priority = 0.56 * contact + 0.12 * Math.sqrt(ratio) + 0.14 * continuity + 0.18 * random();
    ranked.push({ ...pair, priority });
  }
  for (const { ids, priority } of ranked.sort((a, b) => b.priority - a.priority)) {
    const [a, b] = ids.map(root);
    if (a === b || priority < 0.43 || weights.get(a) + weights.get(b) > maxArea || members.get(a) + members.get(b) > 6) continue;
    parent.set(b, a);
    weights.set(a, weights.get(a) + weights.get(b));
    members.set(a, members.get(a) + members.get(b));
  }
  const byRoot = new Map();
  for (const entry of byId.values()) {
    if (!entry.occupied) continue;
    const id = root(entry.id);
    if (!byRoot.has(id)) byRoot.set(id, { id: `F-${id}`, regionIds: [], label: byRoot.size + 1 });
    byRoot.get(id).regionIds.push(entry.id);
  }
  const labels = new Uint16Array(run.regions.length + 1);
  for (const entry of byId.values()) if (entry.occupied) labels[entry.index] = byRoot.get(root(entry.id)).label;
  const internal = boundaries.filter((edge) => {
    const [a, b] = edge.ids.map((id) => byId.get(id));
    return a.occupied && b.occupied && root(a.id) === root(b.id);
  }).map((edge) => ({ ...edge, formationLabel: byRoot.get(root(edge.ids[0])).label }));
  return { labels, groups: [...byRoot.values()], internal, boundaries };
}

function retainedEdges(seed, internal) {
  const random = stream(seed, "retention");
  const probability = 0.34 + random() * 0.34;
  return internal.flatMap((edge) => {
    if (edge.length < 0.035 || random() > probability) return [];
    const extent = 0.36 + random() * 0.57;
    const start = random() * (1 - extent);
    return [{ boundaryId: edge.id, formationLabel: edge.formationLabel,
      a: pointAt(edge.a, edge.b, start), b: pointAt(edge.a, edge.b, start + extent), length: edge.length * extent }];
  });
}

function sampleArray(field, x, y) {
  const col = clamp(x, 0, width - 1);
  const row = clamp(y, 0, height - 1);
  const a = Math.floor(col);
  const b = Math.floor(row);
  const nextA = Math.min(a + 1, width - 1);
  const nextB = Math.min(b + 1, height - 1);
  const t = col - a;
  const s = row - b;
  const low = field[b * width + a] * (1 - t) + field[b * width + nextA] * t;
  const high = field[nextB * width + a] * (1 - t) + field[nextB * width + nextA] * t;
  return low * (1 - s) + high * s;
}

function makeDeformation(seed, fields) {
  const random = stream(seed, "deformation");
  const phase = Array.from({ length: 8 }, () => random() * 2 * Math.PI);
  const scale = (2.5 + random() * 3.8) * (random() < 0.17 ? 0.20 : 1);
  const dx = new Float32Array(count);
  const dy = new Float32Array(count);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const x = (col + 0.5) / width;
      const y = (row + 0.5) / height;
      const index = Math.floor(y * fields.rows) * fields.columns + Math.floor(x * fields.columns);
      const activity = fields.activity[index];
      const envelope = Math.sin(Math.PI * x) * Math.sin(Math.PI * y)
        * (0.20 + 0.80 * activity) * (0.52 + 0.48 * Math.sin(7 * x + 5 * y + phase[0]) ** 2);
      dx[row * width + col] = scale * envelope * (Math.sin(9 * y + 4 * x + phase[1])
        + 0.43 * Math.sin(21 * x - 16 * y + phase[2]) + 0.16 * Math.sin(56 * y + 27 * x + phase[3]));
      dy[row * width + col] = scale * envelope * (Math.sin(8 * x - 5 * y + phase[4])
        + 0.39 * Math.sin(18 * y + 14 * x + phase[5]) + 0.16 * Math.sin(48 * x - 22 * y + phase[6]));
    }
  }
  let gradient = 0;
  for (let row = 0; row < height - 1; row++) {
    for (let col = 0; col < width - 1; col++) {
      const i = row * width + col;
      const difference = (a, b) => Math.hypot(dx[a] - dx[b], dy[a] - dy[b]);
      const horizontal = Math.max(difference(i, i + 1), difference(i + width, i + width + 1));
      const vertical = Math.max(difference(i, i + width), difference(i + 1, i + width + 1));
      gradient = Math.max(gradient, Math.hypot(horizontal, vertical));
    }
  }
  const gain = gradient > 0.66 ? 0.66 / gradient : 1;
  const mapping = new Uint32Array(count);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      let x = col;
      let y = row;
      for (let pass = 0; pass < 7; pass++) {
        const previousX = x;
        x = col - gain * sampleArray(dx, x, y);
        y = row - gain * sampleArray(dy, previousX, y);
      }
      mapping[row * width + col] = clamp(Math.round(y), 0, height - 1) * width + clamp(Math.round(x), 0, width - 1);
    }
  }
  return { mapping, dx, dy, gain };
}

// One-dimensional squared Euclidean distance via the lower envelope of parabolas.
function distanceLine(values, length, output, locations, starts, breakpoint) {
  let top = -1;
  for (let q = 0; q < length; q++) {
    if (!Number.isFinite(values[q])) continue;
    let intersection = -Infinity;
    while (top >= 0) {
      const at = starts[top];
      intersection = (values[q] + q * q - values[at] - at * at) / (2 * (q - at));
      if (intersection > breakpoint[top]) break;
      top--;
    }
    top++;
    starts[top] = q;
    breakpoint[top] = top === 0 ? -Infinity : intersection;
  }
  if (top < 0) {
    output.fill(Infinity, 0, length);
    locations.fill(-1, 0, length);
    return;
  }
  breakpoint[top + 1] = Infinity;
  let active = 0;
  for (let q = 0; q < length; q++) {
    while (breakpoint[active + 1] < q) active++;
    const best = starts[active];
    output[q] = values[best] + (q - best) ** 2;
    locations[q] = best;
  }
}

function distanceTransform(mask, w, h, target) {
  const longest = Math.max(w, h);
  const values = new Float64Array(longest);
  const output = new Float64Array(longest);
  const indices = new Int32Array(longest);
  const starts = new Int32Array(longest);
  const breakpoint = new Float64Array(longest + 1);
  const horizontal = new Float64Array(mask.length);
  const columns = new Int32Array(mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) values[x] = Boolean(mask[y * w + x]) === target ? 0 : Infinity;
    distanceLine(values, w, output, indices, starts, breakpoint);
    horizontal.set(output.subarray(0, w), y * w);
    columns.set(indices.subarray(0, w), y * w);
  }
  const distance = new Float64Array(mask.length);
  const nearest = new Int32Array(mask.length);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) values[y] = horizontal[y * w + x];
    distanceLine(values, h, output, indices, starts, breakpoint);
    for (let y = 0; y < h; y++) {
      const q = y * w + x;
      distance[q] = output[y];
      nearest[q] = indices[y] < 0 ? -1 : indices[y] * w + columns[indices[y] * w + x];
    }
  }
  return { distance, nearest };
}

function closeGaps(labels, radius) {
  const padding = radius + 2;
  const w = width + 2 * padding;
  const h = height + 2 * padding;
  const source = new Uint16Array(w * h);
  for (let y = 0; y < height; y++) {
    source.set(labels.subarray(y * width, (y + 1) * width), (y + padding) * w + padding);
  }
  const squared = radius ** 2;
  const foreground = distanceTransform(source, w, h, true);
  const expanded = Uint8Array.from(foreground.distance, (value) => Number(value <= squared));
  const exterior = distanceTransform(expanded, w, h, false);
  const result = labels.slice();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const padded = (y + padding) * w + x + padding;
      if (!result[i] && exterior.distance[padded] > squared) result[i] = source[foreground.nearest[padded]];
    }
  }
  return result;
}

function erodeInteriors(labels, fields, radius, threshold) {
  // Pad with empty cells so the artwork frame also counts as an outer edge.
  const w = width + 2;
  const h = height + 2;
  const padded = new Uint16Array(w * h);
  for (let y = 0; y < height; y++) {
    padded.set(labels.subarray(y * width, (y + 1) * width), (y + 1) * w + 1);
  }
  const { distance } = distanceTransform(padded, w, h, false);
  const result = labels.slice();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = y * width + x;
      if (!labels[cell]) continue;
      const col = Math.floor((x + 0.5) / width * fields.columns);
      const row = Math.floor((y + 0.5) / height * fields.rows);
      const depth = Math.sqrt(distance[(y + 1) * w + x + 1]);
      const interior = clamp((depth - radius) / 8, 0, 1);
      if (fields.quiet[row * fields.columns + col] * interior > threshold) result[cell] = 0;
    }
  }
  return result;
}

const steps = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

function topology(labels) {
  const seen = new Uint8Array(count);
  const voidLabels = new Uint16Array(count);
  const occupiedParts = [];
  const openParts = [];
  for (let start = 0; start < count; start++) {
    if (seen[start]) continue;
    const occupied = Boolean(labels[start]);
    const neighbours = occupied ? 4 : 8;
    const queue = [start];
    seen[start] = 1;
    let touchesFrame = false;
    for (const cell of queue) {
      const x = cell % width;
      const y = Math.floor(cell / width);
      if (x === 0 || x === width - 1 || y === 0 || y === height - 1) touchesFrame = true;
      for (let j = 0; j < neighbours; j++) {
        const [dx, dy] = steps[j];
        if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
        const next = cell + dx + dy * width;
        if (seen[next] || Boolean(labels[next]) !== occupied) continue;
        seen[next] = 1;
        queue.push(next);
      }
    }
    if (occupied) occupiedParts.push(queue.length / count);
    else {
      const id = openParts.length + 1;
      for (const cell of queue) voidLabels[cell] = id;
      openParts.push({ id, area: queue.length / count, touchesFrame });
    }
  }
  return { occupiedParts, openParts, voidLabels };
}

function visibleTraces(labelGrid, traces) {
  return traces.flatMap((trace) => {
    const paths = [];
    const steps = Math.ceil(trace.length / (unit * 0.50));
    let start = -1;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const { x, y } = pointAt(trace.a, trace.b, t);
      const cell = clamp(Math.floor(y / unit), 0, height - 1) * width + clamp(Math.floor(x / unit), 0, width - 1);
      const inside = labelGrid[cell] === trace.formationLabel;
      if (inside && start < 0) start = t;
      if (start >= 0 && (!inside || i === steps)) {
        const end = inside ? t : (i - 1) / steps;
        if ((end - start) * trace.length >= unit) {
          paths.push({ ...trace, a: pointAt(trace.a, trace.b, start), b: pointAt(trace.a, trace.b, end), length: (end - start) * trace.length });
        }
        start = -1;
      }
    }
    return paths;
  });
}

function measure(labels, traces, eligibleLength) {
  const { openParts, occupiedParts, voidLabels } = topology(labels);
  const holes = openParts.filter((part) => !part.touchesFrame);
  const areas = new Map();
  let pixels = 0;
  let boundarySteps = 0;
  for (let i = 0; i < labels.length; i++) {
    if (!labels[i]) continue;
    areas.set(labels[i], (areas.get(labels[i]) ?? 0) + 1);
    pixels++;
    if (i % width === 0 || !labels[i - 1]) boundarySteps++;
    if (i % width === width - 1 || !labels[i + 1]) boundarySteps++;
    if (i < width || !labels[i - width]) boundarySteps++;
    if (i >= count - width || !labels[i + width]) boundarySteps++;
  }
  const perimeter = boundarySteps * unit;
  const area = pixels * unit ** 2;
  const formationAreas = [...areas.values()].map((value) => value / count).sort((a, b) => a - b);
  return {
    voidLabels, openParts, occupiedParts, formationAreas,
    metrics: {
      groups: areas.size, connected: occupiedParts.length, open: openParts.length - holes.length,
      holes: holes.length, holeArea: holes.reduce((sum, hole) => sum + hole.area, 0),
      openArea: openParts.reduce((sum, part) => sum + (part.touchesFrame ? part.area : 0), 0),
      occupied: pixels / count, perimeter, boundaryRatio: area ? perimeter / Math.sqrt(4 * Math.PI * area) : 0,
      euler: occupiedParts.length - holes.length, retained: eligibleLength
        ? traces.reduce((sum, path) => sum + path.length, 0) / eligibleLength : null,
    },
  };
}

function buildMethod(study, id, deformation, settings) {
  const { radius, threshold } = settings;
  const run = study.runs[id];
  const raw = sourceRaster(run.regions, true);
  const source = sourceRaster(run.regions);
  const groups = groupRegions(study.seed, run);
  const merged = source.map((value) => groups.labels[value]);
  const warped = Uint16Array.from(deformation.mapping, (cell) => source[cell]);
  const formed = Uint16Array.from(deformation.mapping, (cell) => merged[cell]);
  const closed = closeGaps(source, radius);
  const eroded = erodeInteriors(source, study.fields, radius, threshold);
  const combined = erodeInteriors(closeGaps(formed, radius), study.fields, radius, threshold);
  const proposed = retainedEdges(study.seed, groups.internal);
  const total = groups.internal.reduce((sum, edge) => sum + edge.length, 0);
  const retained = visibleTraces(merged, proposed);
  const combinedTraces = visibleTraces(combined, proposed);
  const variants = {};
  for (const [name, labels, traces] of [
    ["source", source, []], ["merge", merged, []], ["deform", warped, []],
    ["retain", merged, retained], ["topology", closed, []], ["erode", eroded, []], ["formed", formed, []],
    ["combined", combined, combinedTraces],
  ]) {
    variants[name] = { labels, traces, ...measure(labels, traces, name === "retain" || name === "combined" ? total : 0) };
  }
  return {
    raw, regions: run.regions, edges: groups.boundaries, groups: groups.groups, internal: groups.internal,
    settings, variants,
  };
}

export function generateFormations(seed) {
  const input = generateComparison(String(seed));
  const deformation = makeDeformation(input.seed, input.fields);
  const random = stream(input.seed, "topology");
  const settings = { radius: 5 + Math.floor(random() * 10), threshold: 0.53 + 0.13 * random() };
  return {
    seed: input.seed, deformation,
    methods: Object.fromEntries(methods.map(({ id }) => [id, buildMethod(input, id, deformation, settings)])),
  };
}
