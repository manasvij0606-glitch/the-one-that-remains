export const seeds = Object.freeze([
  "lintel", "threshold", "alcove", "abutment", "partition", "sill",
  "jamb", "pier", "return", "bay", "setback", "recess",
]);
export const methods = Object.freeze([
  { id: "power", label: "Power diagram" },
  { id: "subdivision", label: "Recursive subdivision" },
  { id: "hybrid", label: "Hybrid" },
]);
export const size = Object.freeze({ width: 1.5, height: 1 });
export const quietThreshold = 0.52;
const canvasArea = size.width * size.height;
const epsilon = 1e-8;
const frame = [{ x: 0, y: 0 }, { x: size.width, y: 0 }, { x: size.width, y: size.height }, { x: 0, y: size.height }];
const dot = (a, b) => a.x * b.x + a.y * b.y;
const cross = (a, b) => a.x * b.y - a.y * b.x;
const subtract = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const interpolate = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
const between = (random, minimum, maximum) => minimum + (maximum - minimum) * random();

function stream(seed, ...names) {
  let state = 2166136261;
  for (const character of JSON.stringify([seed, ...names])) {
    state = Math.imul(state ^ character.codePointAt(0), 16777619);
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function polygonArea(polygon) {
  let twiceArea = 0;
  for (let index = 0; index < polygon.length; index++) {
    twiceArea += cross(polygon[index], polygon[(index + 1) % polygon.length]);
  }
  return Math.abs(twiceArea) / 2;
}

function clip(polygon, normal, offset) {
  const result = [];
  for (let index = 0; index < polygon.length; index++) {
    const a = polygon[index];
    const b = polygon[(index + 1) % polygon.length];
    const first = dot(a, normal) - offset;
    const second = dot(b, normal) - offset;
    const da = Math.abs(first) < epsilon ? 0 : first;
    const db = Math.abs(second) < epsilon ? 0 : second;
    if (da <= 0) result.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      result.push(interpolate(a, b, da / (da - db)));
    }
  }
  return result.filter((point, index) => {
    const previous = result[(index + result.length - 1) % result.length];
    return Math.hypot(point.x - previous.x, point.y - previous.y) > epsilon;
  });
}

function contains(polygon, point) {
  for (let index = 0; index < polygon.length; index++) {
    const a = polygon[index];
    if (cross(subtract(polygon[(index + 1) % polygon.length], a), subtract(point, a)) < -epsilon) return false;
  }
  return polygon.length >= 3;
}

function region(id, polygon, depth = 0, parentId = null) {
  const center = polygon.reduce((sum, point) => ({
    x: sum.x + point.x / polygon.length, y: sum.y + point.y / polygon.length,
  }), { x: 0, y: 0 });
  return { id, polygon, area: polygonArea(polygon), center, depth, parentId };
}

function makeFields(seed) {
  const random = stream(seed, "fields");
  function influences(count, minWidth, maxWidth) {
    return Array.from({ length: count }, () => ({
      x: random() * size.width, y: random() * size.height,
      width: between(random, minWidth, maxWidth), ratio: between(random, 0.58, 1),
      angle: random() * Math.PI, weight: between(random, 0.65, 1.15),
    }));
  }
  const activityKernels = influences(2 + Math.floor(random() * 3), 0.26, 0.55);
  const quietKernels = influences(2 + Math.floor(random() * 3), 0.29, 0.51);
  const phase = random() * 2 * Math.PI;
  const angle = random() * Math.PI;
  function influence(point, kernels) {
    return kernels.reduce((sum, kernel) => {
      const { x, y, width, ratio, angle, weight } = kernel;
      const dx = point.x - x;
      const dy = point.y - y;
      const u = (dx * Math.cos(angle) + dy * Math.sin(angle)) / width;
      const v = (dy * Math.cos(angle) - dx * Math.sin(angle)) / (width * ratio);
      return sum + weight * Math.exp(-0.5 * (u * u + v * v));
    }, 0);
  }
  return {
    activity(point) {
      return clamp(0.08 + 0.64 * influence(point, activityKernels), 0, 1);
    },
    quiet(point) {
      const wave = Math.sin(phase + 6 * (point.x * Math.cos(angle) + point.y * Math.sin(angle)));
      return clamp(0.47 + 0.24 * influence(point, quietKernels) - 0.22 * influence(point, activityKernels) + 0.18 * wave, 0, 1);
    },
  };
}

function makeSites(seed, fields) {
  const random = stream(seed, "site locations");
  const weightRandom = stream(seed, "site weights");
  const count = 13 + Math.floor(random() * 12);
  const clustering = between(random, 0.05, 0.92);
  const spacing = between(random, 0.075, 0.14) * (1 - clustering * 0.43);
  const weightRange = between(weightRandom, 0.016, 0.062);
  const centers = Array.from({ length: 1 + Math.floor(random() * 3) }, () => ({
    x: between(random, 0.1, 1.4), y: between(random, 0.08, 0.92),
    spread: between(random, 0.09, 0.23),
  }));
  const sites = [];
  for (let attempt = 0; attempt < 1800 && sites.length < count; attempt++) {
    const candidate = { x: random() * size.width, y: random() * size.height };
    const affinity = Math.max(...centers.map((center) =>
      Math.exp(-((candidate.x - center.x) ** 2 + (candidate.y - center.y) ** 2) / (2 * center.spread ** 2))));
    const density = (1 - clustering) + clustering * (0.56 * affinity + 0.44 * fields.activity(candidate) ** 2);
    if (random() > density || sites.some((site) => Math.hypot(site.x - candidate.x, site.y - candidate.y) < spacing)) continue;
    const weight = between(weightRandom, -0.55, 1) * weightRange;
    sites.push({ ...candidate, id: `P${sites.length + 1}`, weight });
  }
  return { sites, clustering, spacing, weightRange };
}

function powerCells(sites) {
  return sites.flatMap((site) => {
    let polygon = frame;
    for (const other of sites) {
      if (site === other) continue;
      const normal = { x: 2 * (other.x - site.x), y: 2 * (other.y - site.y) };
      const offset = dot(other, other) - dot(site, site) + site.weight - other.weight;
      polygon = clip(polygon, normal, offset);
      if (polygon.length < 3) return [];
    }
    return polygonArea(polygon) > epsilon ? [region(site.id, polygon)] : [];
  });
}

function sharedEdges(regions) {
  const edges = [];
  for (let index = 0; index < regions.length; index++) {
    const first = regions[index];
    for (const second of regions.slice(index + 1)) {
      for (let i = 0; i < first.polygon.length; i++) {
        const start = first.polygon[i];
        const direction = subtract(first.polygon[(i + 1) % first.polygon.length], start);
        const length = Math.hypot(direction.x, direction.y);
        if (length <= epsilon) continue;
        for (let j = 0; j < second.polygon.length; j++) {
          const a = subtract(second.polygon[j], start);
          const b = subtract(second.polygon[(j + 1) % second.polygon.length], start);
          if (Math.abs(cross(direction, a)) > length * epsilon || Math.abs(cross(direction, b)) > length * epsilon) continue;
          const ta = dot(a, direction) / (length * length);
          const tb = dot(b, direction) / (length * length);
          const left = Math.max(0, Math.min(ta, tb));
          const right = Math.min(1, Math.max(ta, tb));
          if ((right - left) * length <= epsilon) continue;
          edges.push({
            ids: [first.id, second.id], a: interpolate(start, first.polygon[(i + 1) % first.polygon.length], left),
            b: interpolate(start, first.polygon[(i + 1) % first.polygon.length], right), length: (right - left) * length,
          });
        }
      }
    }
  }
  return edges;
}

function split(parent, angle, ratio) {
  const normal = { x: Math.cos(angle), y: Math.sin(angle) };
  const projections = parent.polygon.map((point) => dot(normal, point));
  let low = Math.min(...projections);
  let high = Math.max(...projections);
  const target = parent.area * ratio;
  for (let iteration = 0; iteration < 24; iteration++) {
    const mid = (low + high) / 2;
    if (polygonArea(clip(parent.polygon, normal, mid)) < target) low = mid;
    else high = mid;
  }
  const offset = (low + high) / 2;
  const children = [
    region(`${parent.id}.1`, clip(parent.polygon, normal, offset), parent.depth + 1, parent.id),
    region(`${parent.id}.2`, clip(parent.polygon, { x: -normal.x, y: -normal.y }, -offset), parent.depth + 1, parent.id),
  ];
  const [cut] = sharedEdges(children);
  return { children, cut, normal, offset };
}

function longestDirection(polygon) {
  let longest = { x: 0, y: 0 };
  for (let index = 0; index < polygon.length; index++) {
    const edge = subtract(polygon[(index + 1) % polygon.length], polygon[index]);
    if (dot(edge, edge) > dot(longest, longest)) longest = edge;
  }
  return Math.atan2(longest.y, longest.x);
}

function subdivision(seed, fields) {
  const settings = stream(seed, "tree settings");
  const maxDepth = 4 + Math.floor(settings() * 3);
  const minimum = between(settings, 0.013, 0.025);
  const activityBias = between(settings, 0.12, 0.64);
  const angled = between(settings, 0.32, 0.82);
  const leaves = [];
  const cuts = [];
  function visit(parent) {
    const random = stream(seed, "tree node", parent.id);
    const chance = 0.88 - 0.11 * parent.depth + (fields.activity(parent.center) - 0.5) * activityBias;
    if (parent.depth >= maxDepth || parent.area < minimum * 2.8 || (parent.depth >= 2 && random() > chance)) {
      leaves.push(parent);
      return;
    }
    const angle = random() < angled ? random() * Math.PI
      : longestDirection(parent.polygon) + (random() < 0.58 ? 0 : Math.PI / 2) + between(random, -0.23, 0.23);
    const minimumRatio = Math.max(0.15, minimum / parent.area);
    const ratio = between(random, minimumRatio, 1 - minimumRatio);
    const { children, cut } = split(parent, angle, ratio);
    if (!cut) {
      leaves.push(parent);
      return;
    }
    cuts.push({ ...cut, parentId: parent.id, depth: parent.depth + 1, order: cuts.length + 1 });
    children.forEach(visit);
  }
  visit(region("R", frame));
  return { regions: leaves, cuts, settings: { maxDepth, minimum, activityBias } };
}

function hybrid(seed, power, inheritance, fields) {
  const regions = [];
  const cuts = [];
  const minimum = 0.012;
  for (const parent of power) {
    const random = stream(seed, "hybrid parent", parent.id);
    const eligible = inheritance.filter((edge) => edge.ids.includes(parent.id))
      .map((edge) => ({ edge, priority: edge.length * between(random, 0.7, 1.3) }));
    eligible.sort((a, b) => b.priority - a.priority);
    const shouldSplit = parent.area > 0.052 && random() < 0.36 + 0.48 * fields.activity(parent.center);

    // Extend a cut from a real shared edge. Reject candidates whose cut leaves that edge.
    function guidedCut(piece, attemptCount) {
      for (const { edge } of eligible) {
        const direction = subtract(edge.b, edge.a);
        for (let attempt = 0; attempt < attemptCount; attempt++) {
          const angle = Math.atan2(direction.y, direction.x) + between(random, -0.50, 0.50);
          const normal = { x: Math.cos(angle), y: Math.sin(angle) };
          const through = interpolate(edge.a, edge.b, between(random, 0.10, 0.90));
          const offset = dot(normal, through);
          const children = [
            region(`${piece.id}.1`, clip(piece.polygon, normal, offset), piece.depth + 1, piece.id),
            region(`${piece.id}.2`, clip(piece.polygon, { x: -normal.x, y: -normal.y }, -offset), piece.depth + 1, piece.id),
          ];
          if (children.some((child) => child.area < minimum)) continue;
          const [cut] = sharedEdges(children);
          if (!cut || Math.min(Math.hypot(cut.a.x - through.x, cut.a.y - through.y),
            Math.hypot(cut.b.x - through.x, cut.b.y - through.y)) > epsilon * 12) continue;
          return {
            children,
            cut: { ...cut, through, guide: edge, parentId: piece.id, depth: piece.depth + 1, order: cuts.length + 1 },
          };
        }
      }
      return null;
    }
    const first = shouldSplit ? guidedCut(parent, 3) : null;
    if (!first) {
      regions.push(parent);
      continue;
    }
    cuts.push(first.cut);
    for (const piece of first.children) {
      const second = piece.area > 0.065 && random() < 0.46 ? guidedCut(piece, 3) : null;
      if (second) {
        cuts.push(second.cut);
        regions.push(...second.children);
      } else regions.push(piece);
    }
  }
  return { regions, cuts };
}

function sampleFields(fields) {
  const columns = 120;
  const rows = 80;
  const quiet = [];
  const activity = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const point = { x: (column + 0.5) / columns * size.width, y: (row + 0.5) / rows };
      quiet.push(fields.quiet(point));
      activity.push(fields.activity(point));
    }
  }
  return { columns, rows, quiet, activity };
}

function occupy(regions, sampled, fields) {
  return regions.map((cell) => {
    const xs = cell.polygon.map((point) => point.x / size.width * sampled.columns);
    const ys = cell.polygon.map((point) => point.y / size.height * sampled.rows);
    let sum = 0;
    let samples = 0;
    for (let row = Math.max(0, Math.floor(Math.min(...ys))); row < Math.min(sampled.rows, Math.ceil(Math.max(...ys))); row++) {
      for (let column = Math.max(0, Math.floor(Math.min(...xs))); column < Math.min(sampled.columns, Math.ceil(Math.max(...xs))); column++) {
        const point = { x: (column + 0.5) / sampled.columns * size.width, y: (row + 0.5) / sampled.rows };
        if (!contains(cell.polygon, point)) continue;
        sum += sampled.quiet[row * sampled.columns + column];
        samples++;
      }
    }
    const quietMean = samples ? sum / samples : fields.quiet(cell.center);
    return { ...cell, quietMean, samples, occupied: quietMean <= quietThreshold };
  });
}

function frameContact(polygon) {
  return polygon.some((point, index) => {
    const next = polygon[(index + 1) % polygon.length];
    return Math.hypot(point.x - next.x, point.y - next.y) > epsilon && (
      (Math.abs(point.x - next.x) < epsilon && (point.x < epsilon || point.x > size.width - epsilon)) ||
      (Math.abs(point.y - next.y) < epsilon && (point.y < epsilon || point.y > size.height - epsilon)));
  });
}

function measurements(regions, edges) {
  const neighbours = new Map(regions.map((cell) => [cell.id, new Set()]));
  for (const { ids: [a, b] } of edges) {
    neighbours.get(a).add(b);
    neighbours.get(b).add(a);
  }
  const byId = new Map(regions.map((cell) => [cell.id, cell]));
  const visited = new Set();
  const occupiedParts = [];
  const openParts = [];
  for (const start of regions) {
    if (visited.has(start.id)) continue;
    const queue = [start];
    visited.add(start.id);
    let area = 0;
    let edge = false;
    for (const cell of queue) {
      area += cell.area / canvasArea;
      edge ||= frameContact(cell.polygon);
      for (const id of neighbours.get(cell.id)) {
        const next = byId.get(id);
        if (visited.has(id) || next.occupied !== start.occupied) continue;
        visited.add(id);
        queue.push(next);
      }
    }
    (start.occupied ? occupiedParts : openParts).push({ area, edge, regionIds: queue.map((cell) => cell.id) });
  }
  const sorted = regions.map((cell) => cell.area / canvasArea).sort((a, b) => a - b);
  const median = (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
  const degrees = [...neighbours.values()].map((set) => set.size);
  const adjacency = degrees.reduce((counts, degree) => {
    counts[degree] = (counts[degree] ?? 0) + 1;
    return counts;
  }, {});
  return {
    rawCount: regions.length, occupiedCount: regions.filter((cell) => cell.occupied).length,
    smallest: sorted[0], median, largest: sorted.at(-1), adjacency,
    meanNeighbours: degrees.reduce((a, b) => a + b, 0) / degrees.length,
    occupiedArea: occupiedParts.reduce((sum, item) => sum + item.area, 0),
    openArea: openParts.reduce((sum, item) => sum + item.area, 0),
    largestOccupied: Math.max(0, ...occupiedParts.map((item) => item.area)),
    largestOpen: Math.max(0, ...openParts.map((item) => item.area)),
    enclosedOpen: openParts.filter((item) => !item.edge).length,
    frameOpen: openParts.filter((item) => item.edge).length,
    occupiedParts, openParts,
  };
}

export const areaBands = Object.freeze([
  { label: "Under 3%", minimum: 0, maximum: 0.03 },
  { label: "3–8%", minimum: 0.03, maximum: 0.08 },
  { label: "8% and over", minimum: 0.08, maximum: Infinity },
]);

export function sizeEffects(regions) {
  return areaBands.map(({ label, minimum, maximum }) => {
    const cells = regions.filter((cell) => cell.area / canvasArea >= minimum && cell.area / canvasArea < maximum);
    const occupied = cells.filter((cell) => cell.occupied).length;
    return {
      label, count: cells.length, occupied,
      mean: cells.length ? cells.reduce((sum, cell) => sum + cell.quietMean, 0) / cells.length : null,
      spread: cells.length ? Math.max(...cells.map((cell) => cell.quietMean)) - Math.min(...cells.map((cell) => cell.quietMean)) : null,
      nearThreshold: cells.filter((cell) => Math.abs(cell.quietMean - quietThreshold) <= 0.04).length,
    };
  });
}

export function generateComparison(seed) {
  const key = String(seed);
  const fields = makeFields(key);
  const sampled = sampleFields(fields);
  const placement = makeSites(key, fields);
  const power = powerCells(placement.sites);
  const inherited = sharedEdges(power);
  const tree = subdivision(key, fields);
  const mixed = hybrid(key, power, inherited, fields);
  const runs = {
    power: { regions: power, cuts: [] },
    subdivision: tree,
    hybrid: mixed,
  };
  for (const run of Object.values(runs)) {
    run.regions = occupy(run.regions, sampled, fields);
    run.edges = sharedEdges(run.regions);
    run.metrics = measurements(run.regions, run.edges);
  }
  return { seed: key, fields: sampled, placement, inherited, runs,
    hiddenSites: placement.sites.filter((site) => !power.some((cell) => cell.id === site.id)).map((site) => site.id) };
}
