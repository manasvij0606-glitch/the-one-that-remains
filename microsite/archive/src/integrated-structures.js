import { generateMeso, grid, methods, seeds } from "./meso-structures.js";

export { grid, methods, seeds };
export const configurations = [
  ["macro", "Macro only"], ["branch", "Directional branching"], ["bg", "Branching + geometry"],
  ["bc", "Branching + cells"], ["geometry", "Geometry only"], ["gc", "Geometry + cells"],
  ["control", "Cell feedback off"], ["integrated", "Integrated"],
];
export const settings = Object.freeze({
  iterations: 220, diffusionA: 0.18, diffusionB: 0.085, feed: 0.033, removal: 0.0585,
  contour: 0.205, junctionSeparation: 15, maxDomains: 4, relaxationPasses: 3,
});

const { width, height, unit } = grid;
const count = width * height;
const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
const clamp = (value, a, b) => Math.min(b, Math.max(a, value));
const point = (i) => ({ x: i % width + 0.5, y: Math.floor(i / width) + 0.5 });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const index = (x, y) => x >= 0 && x < width && y >= 0 && y < height ? Math.floor(y) * width + Math.floor(x) : -1;
const cellOf = ({ x, y }) => index(x, y);
const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const pointKey = ({ x, y }) => `${x}/${y}`;

function jitter(seed, stream, id) {
  let hash = 2166136261;
  for (const char of JSON.stringify([seed, stream, id])) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x21f0aaad);
  hash = Math.imul(hash ^ (hash >>> 15), 0x735a2d97);
  return ((hash ^ (hash >>> 15)) >>> 0) / 4294967296;
}

function samplePath(points, visit) {
  for (let j = 1; j < points.length; j++) {
    const a = points[j - 1], b = points[j];
    const steps = Math.max(1, Math.ceil(distance(a, b) * 2));
    for (let k = 0; k <= steps; k++) {
      const cell = cellOf(mix(a, b, k / steps));
      if (cell >= 0) visit(cell);
    }
  }
}

function signedClearance(fields) {
  const out = new Float32Array(count).fill(width + height);
  for (let i = 0; i < count; i++) if (fields.labels[i]) out[i] = 0;
  for (const sign of [1, -1]) {
    for (let i = sign > 0 ? 0 : count - 1; i >= 0 && i < count; i += sign) {
      if (fields.labels[i]) continue;
      const { x, y } = point(i);
      for (const [dx, dy] of [[-sign,0],[0,-sign],[-1,-sign],[1,-sign]]) {
        const j = index(x + dx, y + dy);
        if (j >= 0) out[i] = Math.min(out[i], out[j] + (dx && dy ? Math.SQRT2 : 1));
      }
    }
  }
  return Float32Array.from(fields.labels, (owner, i) => owner ? fields.distance[i] + 0.5 : 0.5 - out[i]);
}

function nearestOnPaths(p, paths, owner, fields) {
  let best = null;
  for (const path of paths) {
    for (let i = 1; i < path.points.length; i++) {
      const a = path.points[i - 1], b = path.points[i];
      const x = b.x - a.x, y = b.y - a.y;
      const t = clamp(((p.x - a.x) * x + (p.y - a.y) * y) / Math.max(1e-9, x * x + y * y), 0, 1);
      const q = mix(a, b, t);
      const d = distance(q, p);
      if (fields.labels[cellOf(q)] !== owner || (best && d >= best.d)) continue;
      best = { q, d, angle: Math.atan2(y, x) };
    }
  }
  return best;
}

function commonModel(study) {
  const fields = study.fields;
  const guidePaths = study.variants.geometry.geometry.paths;
  const free = study.variants.branch.network;
  const guided = study.variants.bg.network;
  const complexity = new Float32Array(count);
  for (const path of [...guidePaths, ...guided.paths]) samplePath(path.points, (i) => {
    if (fields.labels[i]) complexity[i] = 1;
  });
  const available = Float32Array.from(fields.capacity, (value, i) => {
    if (!fields.labels[i]) return 0;
    const { x, y } = point(i);
    let n = 0, marks = 0;
    for (let dy = -4; dy <= 4; dy += 2) for (let dx = -4; dx <= 4; dx += 2) {
      const j = index(x + dx, y + dy);
      if (j < 0 || fields.labels[j] !== fields.labels[i]) continue;
      marks += complexity[j]; n++;
    }
    return value * (1 - 0.4 * marks / Math.max(1, n));
  });
  return { ...fields, signedDistance: signedClearance(fields), available, complexity, guidePaths, free, guided };
}

function staysInOwner(a, b, owner, fields) {
  const steps = Math.max(2, Math.ceil(distance(a, b) * 3));
  for (let step = 0; step <= steps; step++) {
    if (fields.labels[cellOf(mix(a, b, step / steps))] !== owner) return false;
  }
  return true;
}

function relax(network, fields, geometry = []) {
  const anchors = [];
  const junctions = new Set(network.paths.map((path) => pointKey(path.points[0])));
  const paths = network.paths.map((path) => {
    let points = path.points.map((p) => ({ ...p }));
    for (let pass = 0; pass < settings.relaxationPasses; pass++) {
      const previous = points;
      points = previous.map((p, i) => {
        if (i === 0 || i === previous.length - 1 || junctions.has(pointKey(p))) return p;
        const a = previous[i - 1], b = previous[i + 1], owner = fields.labels[cellOf(p)];
        if (!owner || fields.signedDistance[cellOf(p)] < 1.7 || fields.labels[cellOf(a)] !== owner || fields.labels[cellOf(b)] !== owner) return p;
        const q = mix(p, mix(a, b, 0.5), 0.48);
        return staysInOwner(a, q, owner, fields) && staysInOwner(q, b, owner, fields) ? q : p;
      });
    }
    if (geometry.length && path.joined === null && points.length >= 5) {
      const end = points.at(-1);
      const owner = fields.labels[cellOf(end)];
      const contact = nearestOnPaths(end, geometry, owner, fields);
      if (contact?.d < 1.8 && staysInOwner(points.at(-2), contact.q, owner, fields)) {
        points[points.length - 1] = contact.q;
        anchors.push({ ...contact.q, angle: contact.angle, kind: "contact" });
      }
    }
    return { ...path, points };
  });
  return { ...network, paths, anchors };
}

function events(seed, fields, network, geometry, kind) {
  const candidates = [];
  function add(p, angle, strength, source) {
    const i = cellOf(p);
    const owner = fields.labels[i];
    if (!owner || fields.signedDistance[i] < 2.5 || fields.capacity[i] < 0.31) return;
    const key = `${owner}/${i}/${source}`;
    const score = strength * (0.45 + fields.capacity[i]) * (0.88 + 0.24 * jitter(seed, "event priority", key));
    candidates.push({ ...p, owner, angle, score, kind: source, key });
  }
  for (const contact of network?.anchors ?? []) add(contact, contact.angle, 2.1, "contact");
  for (const path of network?.paths ?? []) {
    if (path.points.length < 7) continue;
    const a = path.points.at(-4), b = path.points.at(-1);
    add(b, Math.atan2(b.y - a.y, b.x - a.x), path.joined !== null ? 1.4 : 0.62, "branch");
  }
  for (const path of geometry) {
    if (path.kind !== "division" && path.kind !== "chord") continue;
    const a = path.points[0], b = path.points.at(-1);
    add(path.kind === "division" ? a : mix(a, b, 0.48), Math.atan2(b.y - a.y, b.x - a.x), path.kind === "division" ? 1.35 : 0.75, "geometry");
  }
  const limit = Math.min(settings.maxDomains, 1 + Math.round(fields.labels.reduce((n, id) => n + Number(Boolean(id)), 0) / 2600));
  const chosen = [];
  for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
    if (chosen.length >= limit) break;
    if (chosen.some((other) => distance(other, candidate) < settings.junctionSeparation)) continue;
    if (kind === "integrated" && candidate.kind !== "contact" && jitter(seed, "non-contact domain", candidate.key) < 0.35) continue;
    chosen.push(candidate);
  }
  return chosen;
}

function extractContours(field, concentration, domains) {
  const edges = [];
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const i = y * width + x;
      const corners = [i, i + 1, i + width + 1, i + width];
      const owner = field.labels[i];
      if (!owner || corners.some((cell) => field.labels[cell] !== owner)) continue;
      const crossings = [];
      for (let k = 0; k < 4; k++) {
        const a = corners[k], b = corners[(k + 1) % 4];
        const aValue = concentration[a], bValue = concentration[b];
        if ((aValue > settings.contour) === (bValue > settings.contour)) continue;
        crossings.push(mix(point(a), point(b), (settings.contour - aValue) / (bValue - aValue)));
      }
      if (crossings.length === 2) edges.push(crossings);
      if (crossings.length === 4) {
        if (concentration[i] > settings.contour) edges.push([crossings[3], crossings[0]], [crossings[1], crossings[2]]);
        else edges.push([crossings[0], crossings[1]], [crossings[2], crossings[3]]);
      }
    }
  }
  return { edges, mask: Uint8Array.from(concentration, (v, i) => Number(domains[i] && v > settings.contour)) };
}

function cells(seed, fields, network, geometry, context) {
  const sources = events(seed, fields, network, geometry, context);
  const domains = new Uint8Array(count);
  const active = [];
  const feed = new Float32Array(count), kill = new Float32Array(count);
  let a = new Float32Array(count).fill(1), b = new Float32Array(count);
  let nextA = a.slice(), nextB = b.slice();
  const beams = geometry.length ? fields.guidePaths.filter((path) => path.kind === "chord") : [];
  for (const [j, source] of sources.entries()) {
    const direction = source.angle + (jitter(seed, "cell angle", source.key) - 0.5) * 0.39;
    const cos = Math.cos(direction), sin = Math.sin(direction);
    const span = 9 + 8 * jitter(seed, "cell length", source.key);
    const band = 3.6 + 2.6 * jitter(seed, "cell width", source.key);
    const r = fields.regions.get(source.owner);
    for (const i of r.cells) {
      const p = point(i), dx = p.x - source.x, dy = p.y - source.y;
      const u = dx * cos + dy * sin, v = -dx * sin + dy * cos;
      const offset = 1.5 + 0.08 * u;
      const side = v - offset;
      if (domains[i] || fields.signedDistance[i] < 1 || fields.capacity[i] < 0.18) continue;
      if (((u - 2.8) / span) ** 2 + (side / band) ** 2 > 1) continue;
      if (beams.length && nearestOnPaths(p, beams, source.owner, fields)?.d < 0.65) continue;
      domains[i] = j + 1;
      active.push(i);
      feed[i] = settings.feed + 0.006 * (fields.available[i] - 0.5) - 0.0015 * fields.seam[i];
      kill[i] = settings.removal + 0.005 * (1 - fields.density[i]) + 0.00016 * Math.abs(u);
      // Seed a short broken band along the direction of the event.
      const stripe = Math.abs(side) < 1.1 && Math.abs(u) < span * 0.5;
      if (stripe && jitter(seed, "initial activator", source.key + "/" + i) > 0.38) {
        a[i] = 0.44;
        b[i] = 0.34;
      }
    }
  }
  const graph = new Int32Array(active.length * 8);
  const diffusivity = new Float32Array(graph.length);
  for (const [row, i] of active.entries()) {
    const { x, y } = point(i);
    for (const [k, [dx, dy]] of neighbours.entries()) {
      const j = index(x + dx, y + dy), at = row * 8 + k;
      const peer = j >= 0 && domains[j] === domains[i] && fields.labels[j] === fields.labels[i] ? j : i;
      graph[at] = peer;
      const first = (dx * fields.tx[i] + dy * fields.ty[i]) ** 2 / (dx * dx + dy * dy);
      const second = (dx * fields.tx[peer] + dy * fields.ty[peer]) ** 2 / (dx * dx + dy * dy);
      diffusivity[at] = (k < 4 ? 0.20 : 0.05) * (0.64 + 0.42 * (first + second));
    }
  }
  for (let iteration = 0; iteration < settings.iterations; iteration++) {
    for (const [row, i] of active.entries()) {
      let da = 0, db = 0;
      for (let k = 0; k < 8; k++) {
        const at = row * 8 + k, j = graph[at], w = diffusivity[at];
        da += w * (a[j] - a[i]); db += w * (b[j] - b[i]);
      }
      const reaction = a[i] * b[i] ** 2;
      nextA[i] = clamp(a[i] + settings.diffusionA * da - reaction + feed[i] * (1 - a[i]), 0, 1);
      nextB[i] = clamp(b[i] + settings.diffusionB * db + reaction - (feed[i] + kill[i]) * b[i], 0, 1);
    }
    [a, nextA] = [nextA, a];
    [b, nextB] = [nextB, b];
  }
  return { sources, domains, values: b, ...extractContours(fields, b, domains) };
}

function feedback(network, cellular, fields) {
  let bent = 0, interrupted = 0;
  const signals = [];
  const junctions = new Set(network.paths.map((path) => pointKey(path.points[0])));
  const paths = network.paths.map((path) => {
    const points = [];
    let moved = false;
    const lastJunction = path.points.findLastIndex((p) => junctions.has(pointKey(p)));
    for (const [i, p] of path.points.entries()) {
      const cell = cellOf(p), owner = fields.labels[cell];
      if (i > Math.max(4, lastJunction) && path.weight < 0.52 && cellular.values[cell] > settings.contour + 0.025) {
        interrupted++;
        signals.push({ ...p, kind: "stop" });
        break;
      }
      let q = p;
      if (i > 1 && i < path.points.length - 2 && !junctions.has(pointKey(p)) && cellular.domains[cell] && fields.signedDistance[cell] > 2) {
        const gx = (cellular.values[cell + 1] ?? 0) - (cellular.values[cell - 1] ?? 0);
        const gy = (cellular.values[cell + width] ?? 0) - (cellular.values[cell - width] ?? 0);
        const g = Math.hypot(gx, gy);
        if (g > 0.032) {
          const push = Math.min(1.45, g * 11);
          const step = { x: p.x - gx * push / g, y: p.y - gy * push / g };
          if (staysInOwner(points.at(-1), step, owner, fields) && staysInOwner(step, path.points[i + 1], owner, fields)) {
            q = step;
            if (!moved) signals.push({ ...p, kind: "bend" });
            moved = true;
          }
        }
      }
      points.push(q);
    }
    if (moved) bent++;
    return { ...path, points };
  });
  return { ...network, paths, bent, interrupted, signals };
}

function components(mask) {
  const seen = new Uint8Array(count);
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (seen[i] || !mask[i]) continue;
    const stack = [i];
    seen[i] = 1;
    let size = 0;
    while (stack.length) {
      const p = stack.pop(), { x, y } = point(p);
      size++;
      for (const [dx, dy] of neighbours) {
        const j = index(x + dx, y + dy);
        if (j < 0 || !mask[j] || seen[j]) continue;
        seen[j] = 1;
        stack.push(j);
      }
    }
    if (size >= 3) total++;
  }
  return total;
}

function evaluate(variant, fields) {
  const marks = new Uint8Array(count), branchMarks = new Uint8Array(count);
  let crossings = 0;
  const crossingPoints = [];
  const touched = new Set();
  for (const path of variant.network?.paths ?? []) {
    samplePath(path.points, (i) => { if (fields.labels[i]) branchMarks[i] = marks[i] = 1; });
    for (let i = 1; i < path.points.length; i++) {
      const a = fields.labels[cellOf(path.points[i - 1])], b = fields.labels[cellOf(path.points[i])];
      if (a && b && a !== b) { crossings++; crossingPoints.push(path.points[i]); }
    }
  }
  for (const path of variant.geometry) samplePath(path.points, (i) => { if (fields.labels[i]) marks[i] = 1; });
  for (const edge of variant.cellular?.edges ?? []) samplePath(edge, (i) => { if (fields.labels[i]) marks[i] = 1; });
  let occupied = 0, marked = 0, edge = 0;
  for (let i = 0; i < count; i++) {
    occupied += Number(Boolean(fields.labels[i]));
    if (marks[i]) {
      marked++;
      if (fields.signedDistance[i] <= 3.5) edge++;
      touched.add(fields.labels[i]);
    }
  }
  const density = [];
  for (let y = 0; y < height; y += 10) for (let x = 0; x < width; x += 10) {
    let solid = 0, used = 0;
    for (let dy = 0; dy < 10; dy++) for (let dx = 0; dx < 10; dx++) {
      const i = (y + dy) * width + x + dx;
      solid += Number(Boolean(fields.labels[i])); used += marks[i];
    }
    if (solid >= 18) density.push(used / solid);
  }
  const proportion = (value, total) => total ? value / total : 0;
  return { marks, crossingPoints, metrics: {
    occupied: occupied / count, negative: 1 - occupied / count,
    marked: proportion(marked, occupied), edge: proportion(edge, marked), touched: touched.size,
    quiet: proportion(density.filter((d) => d <= 0.025).length, density.length),
    dense: proportion(density.filter((d) => d >= 0.20).length, density.length),
    paths: variant.network?.paths.length ?? 0,
    branchComponents: components(branchMarks), contacts: variant.network?.anchors.length ?? 0, crossings,
    domains: variant.cellular?.sources.length ?? 0, contours: variant.cellular?.edges.length ?? 0,
    cellComponents: variant.cellular ? components(variant.cellular.mask) : 0,
    bends: variant.network?.bent ?? 0, stops: variant.network?.interrupted ?? 0,
  } };
}

export function generateIntegrated(seed, approach = "hybrid", boundary = "sdfWarp") {
  const source = generateMeso(seed, approach, boundary);
  const fields = commonModel(source);
  const geometry = fields.guidePaths;
  const base = relax(fields.free, fields);
  const guided = relax(fields.guided, fields, geometry);
  const branchCells = cells(source.seed, fields, base, [], "branch");
  const geometryCells = cells(source.seed, fields, null, geometry, "geometry");
  const integratedCells = cells(source.seed, fields, guided, geometry, "integrated");
  const variants = {
    macro: { geometry: [] },
    branch: { geometry: [], network: base },
    bg: { geometry, network: guided },
    bc: { geometry: [], network: feedback(base, branchCells, fields), cellular: branchCells },
    geometry: { geometry },
    gc: { geometry, cellular: geometryCells },
    control: { geometry, network: guided, cellular: integratedCells },
    integrated: { geometry, network: feedback(guided, integratedCells, fields), cellular: integratedCells },
  };
  for (const variant of Object.values(variants)) Object.assign(variant, evaluate(variant, fields));
  return { seed: source.seed, approach, boundary, fields, outline: source.outline, macroLabels: source.macroLabels, variants };
}
