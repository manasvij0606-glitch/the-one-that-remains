// World units use the canvas height as one unit. The grid is used for
// spatial queries only; patch footprints remain vector polygons.
export { seeds, size } from "./spatial-organisation.js";
export const grid = { width: 180, height: 120, step: 1 / 120 };
export const count = grid.width * grid.height;
export const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
export const mix = (a, b, t) => a + (b - a) * t;
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const lerp = (a, b, t) => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) });
export const wrap = (value) => value - Math.floor(value);
export const point = (i) => ({ x: (i % grid.width + 0.5) * grid.step, y: (Math.floor(i / grid.width) + 0.5) * grid.step });
export function cell(p) {
  const x = Math.floor(p.x / grid.step), y = Math.floor(p.y / grid.step);
  return x >= 0 && x < grid.width && y >= 0 && y < grid.height ? y * grid.width + x : -1;
}

export function stream(seed, ...keys) {
  let state = 2166136261;
  for (const char of JSON.stringify([seed, ...keys])) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ state >>> 15, state | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

export function* neighbours(i) {
  const x = i % grid.width;
  if (x) yield i - 1;
  if (x + 1 < grid.width) yield i + 1;
  if (i >= grid.width) yield i - grid.width;
  if (i + grid.width < count) yield i + grid.width;
}

// Chamfer clearance in world units, with diagonal steps.
export function clearance(mask) {
  const w = grid.width;
  const d = Float32Array.from(mask, (value) => value ? Infinity : 0);
  for (let i = 0; i < count; i++) {
    const x = i % w;
    if (x) d[i] = Math.min(d[i], d[i - 1] + 1);
    if (i < w) continue;
    d[i] = Math.min(d[i], d[i - w] + 1);
    if (x) d[i] = Math.min(d[i], d[i - w - 1] + Math.SQRT2);
    if (x + 1 < w) d[i] = Math.min(d[i], d[i - w + 1] + Math.SQRT2);
  }
  for (let i = count - 1; i >= 0; i--) {
    const x = i % w;
    if (x + 1 < w) d[i] = Math.min(d[i], d[i + 1] + 1);
    if (i + w >= count) continue;
    d[i] = Math.min(d[i], d[i + w] + 1);
    if (x) d[i] = Math.min(d[i], d[i + w - 1] + Math.SQRT2);
    if (x + 1 < w) d[i] = Math.min(d[i], d[i + w + 1] + Math.SQRT2);
  }
  return d.map((value) => value * grid.step);
}

export function inside(p, polygon) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y)) hit = !hit;
  }
  return hit;
}

export function clip(polygon, direction, limit) {
  const output = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = dot(a, direction) - limit, db = dot(b, direction) - limit;
    if (da <= 0) output.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) output.push(lerp(a, b, da / (da - db)));
  }
  return output;
}

export function frame(origin, angle, u, v) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: origin.x + u * c - v * s, y: origin.y + u * s + v * c };
}

export function coordinates(p, origin, angle) {
  return frame({ x: 0, y: 0 }, -angle, p.x - origin.x, p.y - origin.y);
}

export function polygonAt(origin, width, height, angle, random, kind) {
  if (kind === "organic") {
    const phase = random() * 6.28, phase2 = random() * 6.28;
    return Array.from({ length: 80 }, (_, i) => {
      const t = 2 * Math.PI * i / 80;
      const r = 0.87 + 0.13 * Math.cos(3 * t + phase) + 0.10 * Math.sin(5 * t + phase2)
        + 0.035 * Math.cos(11 * t - phase) + 0.016 * Math.sin(23 * t + phase2);
      // Locally flattened shoulders help curved footprints meet angular ones.
      const x = Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.72;
      const y = Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** 0.81;
      return frame(origin, angle, r * width * x / 2, r * height * y / 2);
    });
  }
  const shoulder = kind === "cut" ? mix(0.46, 0.88, random()) : 1;
  const corners = shoulder === 1 ? [[-1,-1],[1,-1],[1,1],[-1,1]]
    : random() > 0.50 ? [[-1,-1],[shoulder,-1],[1,-0.4],[1,1],[-shoulder,1],[-1,0.56]]
      : [[-1,-1],[1,-1],[1,0.24],[shoulder,0.24],[shoulder,1],[-1,1]];
  return corners.map(([x, y]) => frame(origin, angle, x * width / 2, y * height / 2));
}

export function footprint(polygon) {
  const xs = polygon.map((p) => p.x), ys = polygon.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs) / grid.step));
  const x1 = Math.min(grid.width - 1, Math.floor(Math.max(...xs) / grid.step));
  const y0 = Math.max(0, Math.floor(Math.min(...ys) / grid.step));
  const y1 = Math.min(grid.height - 1, Math.floor(Math.max(...ys) / grid.step));
  const cells = [];
  for (let y = y0; y <= y1; y++) {
    const py = (y + 0.5) * grid.step;
    const crossings = [];
    // Same even-odd rule as inside(), with edge intersections reused across
    // the entire row. Keep the cell order stable for downstream sampling.
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i], b = polygon[j];
      if ((a.y > py) !== (b.y > py)) crossings.push(a.x + (py - a.y) * (b.x - a.x) / (b.y - a.y));
    }
    for (let x = x0; x <= x1; x++) {
      const px = (x + 0.5) * grid.step;
      let hit = false;
      for (const crossing of crossings) if (px < crossing) hit = !hit;
      if (hit) cells.push(y * grid.width + x);
    }
  }
  return cells;
}

function field(seed) {
  const random = stream(seed, "activity");
  const kernels = Array.from({ length: 3 + Math.floor(random() * 3) }, () => ({
    origin: { x: mix(0.10, 1.40, random()), y: mix(0.12, 0.88, random()) },
    angle: random() * Math.PI, width: mix(0.17, 0.39, random()),
    height: mix(0.09, 0.27, random()), weight: mix(0.62, 1, random()),
  }));
  return Float32Array.from({ length: count }, (_, i) => {
    const p = point(i);
    const value = Math.max(...kernels.map(({ origin, angle, width, height, weight }) => {
      const q = coordinates(p, origin, angle);
      return weight * Math.exp(-0.5 * ((q.x / width) ** 2 + (q.y / height) ** 2));
    }));
    return clamp(0.13 + 0.85 * value);
  });
}

function edges(patch, patches) {
  return patch.polygon.flatMap((a, i, polygon) => {
    const b = polygon[(i + 1) % polygon.length], length = distance(a, b);
    if (length < 0.052) return [];
    const exposed = [0.20, 0.42, 0.62, 0.80].filter((t) =>
      !patches.some((other) => other.id !== patch.id && inside(lerp(a, b, t), other.polygon)));
    if (!exposed.length) return [];
    return [{ a, b, length, index: i, t: exposed[Math.floor(exposed.length / 2)] }];
  });
}

function bend(patch, protectedEdge, random) {
  const phase = random() * 6.28, amplitude = mix(0.018, 0.050, random());
  return patch.polygon.flatMap((a, i, polygon) => {
    const b = polygon[(i + 1) % polygon.length], length = distance(a, b);
    if (i === protectedEdge || length < 0.025) return [a];
    const n = Math.max(5, Math.ceil(length / 0.007));
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    return Array.from({ length: n }, (_, j) => {
      const t = j / n;
      const offset = Math.sin(Math.PI * t) ** 1.2 * Math.min(amplitude, length * 0.38)
        * (0.72 * Math.sin(t * 6.6 + phase + i) + 0.27 * Math.sin(t * 22 + phase) + 0.09 * Math.sin(t * 53 - phase));
      return frame(lerp(a, b, t), angle, 0, offset);
    });
  });
}

function coverage(patches) {
  const depth = new Uint8Array(count);
  for (const patch of patches) for (const i of patch.cells) depth[i]++;
  return depth;
}

function localOccupancy(depth) {
  const stride = grid.width + 1;
  const sum = new Int32Array(stride * (grid.height + 1));
  for (let y = 1; y <= grid.height; y++) for (let x = 1; x <= grid.width; x++) {
    const i = y * stride + x;
    sum[i] = Boolean(depth[(y - 1) * grid.width + x - 1]) + sum[i - 1] + sum[i - stride] - sum[i - stride - 1];
  }
  return Float32Array.from(depth, (_, i) => {
    const x = i % grid.width, y = Math.floor(i / grid.width), radius = 13;
    const a = Math.max(0, x - radius), b = Math.min(grid.width, x + radius + 1);
    const c = Math.max(0, y - radius), d = Math.min(grid.height, y + radius + 1);
    return (sum[d * stride + b] - sum[c * stride + b] - sum[d * stride + a] + sum[c * stride + a]) / ((b - a) * (d - c));
  });
}

const costs = { attach: 2, split: 2, bridge: 3, organic: 2 };

function proposals(seed, group, turn, patches, guides) {
  const result = [];
  const home = patches.filter((p) => p.group === group.id);
  const exposed = new Map();
  const edgesFor = (patch) => {
    if (!exposed.has(patch.id)) exposed.set(patch.id, edges(patch, patches));
    return exposed.get(patch.id);
  };
  for (const parent of home) {
    const usable = edgesFor(parent);
    if (!usable.length) continue;
    const random = stream(seed, "patch proposal", parent.id, turn);
    const edge = usable[Math.floor(random() * usable.length)];
    const end = lerp(edge.a, edge.b, clamp(edge.t + (random() - 0.5) * 0.39, 0.07, 0.93));
    const direction = Math.atan2(edge.b.y - edge.a.y, edge.b.x - edge.a.x);
    const angle = random() < 0.60 ? direction : parent.angle + (random() < 0.55 ? Math.PI / 2 : mix(-0.46, 0.46, random()));
    const parentScale = Math.sqrt(parent.cells.length) * grid.step;
    const id = `${group.id}.${turn}`;
    for (let variation = 0; variation < 3; variation++) {
      const width = clamp(parentScale * mix(0.29, 1.21, random()), 0.071, 0.43);
      const height = clamp(parentScale * mix(0.30, 0.99, random()), 0.057, 0.34);
      const center = frame(end, direction, mix(-0.065, 0.065, random()), -Math.min(height * 0.42, mix(0.015, 0.088, random())));
      const kind = ["rect", "cut", "organic"][(variation + Math.floor(random() * 3)) % 3];
      result.push({ op: "attach", parent, angle, guide: [edge.a, edge.b], patch: { id, kind, polygon: polygonAt(center, width, height, angle, random, kind) } });
    }
    if (parent.cells.length > 370 && parent.kind !== "organic" && parent.depth < 3) {
      const axis = parent.angle + (random() < 0.62 ? Math.PI / 2 : 0);
      const normal = { x: Math.cos(axis), y: Math.sin(axis) };
      const values = parent.polygon.map((p) => dot(p, normal));
      const offset = mix(Math.min(...values), Math.max(...values), mix(0.20, 0.39, random()));
      const first = clip(parent.polygon, normal, offset);
      const rest = clip(parent.polygon, { x: -normal.x, y: -normal.y }, -offset);
      const seam = first.filter((p) => Math.abs(dot(p, normal) - offset) < 1e-7);
      if (first.length >= 3 && rest.length >= 3 && seam.length >= 2) {
        const gap = random() < 0.64 ? mix(0.012, 0.045, random()) : 0;
        result.push({
          op: "split", parent, angle: parent.angle, guide: seam.slice(0, 2), replacement: rest, gap,
          patch: { id, kind: "cut", polygon: first.map((p) => frame(p, axis, -gap, 0)) },
        });
      }
    }
    if (parent.kind !== "organic" && !parent.warped && parent.cells.length > 255) {
      const protectedIndex = usable.reduce((best, e) => e.length > best.length ? e : best, edge).index;
      result.push({ op: "organic", parent, angle: parent.angle, patch: { id: parent.id, kind: "organic", polygon: bend(parent, protectedIndex, random) }, protectedIndex });
    }
    for (const target of patches) {
      if (target.group === parent.group) continue;
      const endpoints = edgesFor(target).map((e) => lerp(e.a, e.b, e.t));
      const partner = endpoints.sort((a, b) => distance(end, a) - distance(end, b))[0];
      if (!partner) continue;
      const span = distance(end, partner);
      if (span < 0.043 || span > 0.26) continue;
      const axis = Math.atan2(partner.y - end.y, partner.x - end.x);
      if (guides.some((guide) => guide.op === "bridge" && guide.groups.includes(group.id) && guide.groups.includes(target.group))) continue;
      result.push({
        op: "bridge", parent, target, angle: axis, guide: [end, partner],
        patch: { id, kind: "organic", polygon: polygonAt(lerp(end, partner, 0.5), span + 0.092, mix(0.040, 0.066, random()), axis, random, "organic") },
      });
    }
  }
  return result;
}

function rank(candidate, group, patches, depth, local, space, activity, total) {
  const { op, parent, target, patch } = candidate;
  patch.cells = footprint(patch.polygon);
  if (patch.cells.length < 58) return null;
  const edited = op === "organic" || op === "split";
  const replacement = op === "split" ? footprint(candidate.replacement) : [];
  if (op === "split" && replacement.length < 125) return null;
  const before = new Set(parent.cells);
  const targetCells = target ? new Set(target.cells) : null;
  let added = 0, overlap = 0, parentOverlap = 0, targetOverlap = 0, crowded = 0, quiet = 0;
  for (const i of patch.cells) {
    if (!depth[i]) {
      added++;
      quiet += (1 - activity[i]) ** 2 + (0.5 - activity[i]) * clamp(space[i] / 0.14, 0, 0.7);
      crowded += Math.max(0, local[i] - 0.60);
    } else {
      overlap++;
      if (depth[i] >= 3) crowded += 1.8;
    }
    if (before.has(i)) parentOverlap++;
    if (targetCells?.has(i)) targetOverlap++;
  }
  const fraction = overlap / patch.cells.length;
  if (op === "attach" && (parentOverlap < patch.cells.length * 0.10 || fraction > 0.76 || fraction < 0.16)) return null;
  if (op === "bridge" && (parentOverlap < 6 || targetOverlap < 6 || fraction > 0.78)) return null;
  if (!edited && parentOverlap > parent.cells.length * 0.47) return null;
  if (op === "organic" && added + parent.cells.length - parentOverlap < 38) return null;
  if (total + added > count * 0.54 || group.used + added > group.area) return null;
  const fit = patch.cells.reduce((sum, i) => sum + activity[i], 0) / patch.cells.length;
  const relationship = op === "attach" ? 1 - Math.abs(fraction - 0.38) * 2 : op === "bridge" ? 0.90 : op === "split" ? 0.66 : 0.57;
  const novelty = op === "split" && candidate.gap > 0 ? 0.18 : 0;
  const budget = 0.22 * added / Math.max(1, group.area - group.used) + 0.35 * costs[op] / group.remaining;
  const score = 0.91 * fit + 0.75 * relationship + novelty - 1.05 * quiet / patch.cells.length
    - 1.13 * crowded / patch.cells.length - budget - 0.17 * group.history.filter((entry) => entry.op === op).length;
  return { ...candidate, score, added, replacement };
}

export function generatePatchwork(seed) {
  const activity = field(seed);
  const random = stream(seed, "group allocation");
  const groups = [], patches = [], guides = [];
  const groupCount = 4 + Math.floor(random() * 3);
  const commonAngle = mix(-0.55, 0.55, random());
  for (let g = 0; g < groupCount; g++) {
    const id = `G${g + 1}`, r = stream(seed, "root patch", id);
    const dominant = g === 0, area = count * (dominant ? mix(0.19, 0.26, r()) : mix(0.073, 0.145, r()));
    const complexity = Math.round(dominant ? mix(15, 22, r()) : mix(5, 15, r()));
    const group = { id, area, complexity, remaining: complexity, used: 0, history: [] };
    const spacing = g === 1 ? mix(0.20, 0.34, r()) : mix(0.19, 0.45, r());
    let best = -Infinity, origin;
    for (let attempt = 0; attempt < 88; attempt++) {
      const p = { x: mix(0.13, 1.37, r()), y: mix(0.13, 0.87, r()) };
      const room = Math.min(...groups.map((h) => distance(h.origin, p)), 0.70);
      const span = Math.min(p.x, 1.5 - p.x, p.y, 1 - p.y);
      const score = activity[cell(p)] * mix(0.48, 0.86, r())
        - (dominant ? 0 : 1.50 * Math.abs(spacing - room))
        - 2.2 * Math.max(0, 0.13 - room) - 0.42 * Math.max(0, 0.27 - span)
        - (patches.some((p0) => inside(p, p0.polygon)) ? 0.18 : 0);
      if (score > best) { origin = p; best = score; }
    }
    group.origin = origin;
    const angle = commonAngle + (r() < 0.23 ? Math.PI / 2 : 0) + mix(-0.22, 0.22, r());
    const scale = Math.sqrt(area) * grid.step;
    const kind = r() < (dominant ? 0.38 : 0.60) ? "organic" : r() < 0.52 ? "cut" : "rect";
    const polygon = polygonAt(origin, scale * mix(0.96, 1.32, r()), scale * mix(0.61, 0.88, r()), angle, r, kind);
    const patch = { id: `${id}.0`, group: id, parent: null, depth: 0, kind, polygon, angle, cells: footprint(polygon), tone: r() };
    group.used = patch.cells.filter((i) => !patches.some((p) => inside(point(i), p.polygon))).length;
    groups.push(group);
    patches.push(patch);
    group.history.push({ op: "root", id: patch.id, added: group.used });
    // The root axis supplies a construction even for a group that stops early.
    guides.push({ id: `axis-${id}`, group: id, groups: [id], op: "axis", points: [frame(origin, angle, -scale * 0.53, 0), frame(origin, angle, scale * 0.51, 0)] });
  }
  // Interleave growth so secondary groups can influence a dominant group.
  for (let turn = 1; turn <= 10; turn++) for (const group of groups) {
    if (group.stop) continue;
    const depth = coverage(patches), local = localOccupancy(depth);
    const space = clearance(Uint8Array.from(depth, (d) => Number(!d)));
    const total = depth.reduce((sum, d) => sum + Number(d > 0), 0);
    const best = new Map();
    for (const proposal of proposals(seed, group, turn, patches, guides)) {
      if (costs[proposal.op] > group.remaining) continue;
      const candidate = rank(proposal, group, patches, depth, local, space, activity, total);
      if (candidate && candidate.score > (best.get(candidate.op)?.score ?? -Infinity)) best.set(candidate.op, candidate);
    }
    const choose = stream(seed, "operation choice", group.id, turn);
    const stop = group.history.length === 1 ? -0.51 : 0.08 + 0.29 * group.used / group.area + 0.39 * (1 - group.remaining / group.complexity);
    const options = [{ op: "stop", score: stop }, ...best.values()];
    let selected, priority = -Infinity;
    for (const candidate of options) {
      const weight = candidate.score - 0.23 * Math.log(-Math.log(clamp(choose(), 1e-8, 1 - 1e-8)));
      if (weight > priority) { selected = candidate; priority = weight; }
    }
    if (selected.op === "stop") {
      group.stop = best.size ? "Stopped by score and remaining budget" : group.remaining < 2 ? "Complexity budget spent" : "No eligible candidate";
      continue;
    }
    const { op, parent, patch, angle, added } = selected;
    if (op === "organic") {
      const previous = parent.polygon;
      Object.assign(parent, patch, { warped: true, previous, protectedIndex: selected.protectedIndex });
    } else {
      if (op === "split") {
        parent.previous ??= parent.polygon;
        parent.polygon = selected.replacement;
        parent.cells = selected.replacement.length ? footprint(parent.polygon) : parent.cells;
      }
      patches.push({ ...patch, group: group.id, parent: parent.id, depth: parent.depth + 1, angle, tone: stream(seed, "tone", patch.id)() });
    }
    if (selected.guide) guides.push({
      id: `guide-${group.id}-${turn}`, group: group.id, groups: [group.id, ...(selected.target ? [selected.target.group] : [])],
      op, parent: parent.id, child: patch.id, points: selected.guide,
    });
    group.used += added;
    group.remaining -= costs[op];
    group.history.push({ op, id: patch.id, parent: parent.id, target: selected.target?.id, added, score: selected.score });
  }
  for (const group of groups) group.stop ||= "Operation limit reached";
  return { seed, patches, groups, guides, activity };
}

export function deriveFields(patches, activity) {
  const depth = coverage(patches);
  const occupied = Uint8Array.from(depth, (d) => Number(d > 0));
  const interior = clearance(occupied), exterior = clearance(occupied.map((value) => 1 - value));
  const local = localOccupancy(depth);
  const capacity = Float32Array.from(activity, (a, i) => occupied[i]
    ? clamp((a - 0.13) * 0.96 + 0.22 * clamp(interior[i] / 0.12) - 0.09 * (depth[i] - 1) - 0.10 * local[i]) : 0);
  return { depth, occupied, interior, exterior, local, activity, capacity };
}
