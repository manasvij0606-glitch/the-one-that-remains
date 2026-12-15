import { cell, clamp, count, distance, dot, grid, lerp, mix, neighbours, point, stream } from "./prototype-spatial.js";

function components(mask, barrier = new Uint8Array(count)) {
  const labels = new Int32Array(count);
  const faces = [];
  for (let start = 0; start < count; start++) {
    if (!mask[start] || barrier[start] || labels[start]) continue;
    const id = faces.length + 1, cells = [start], rim = [];
    labels[start] = id;
    for (let j = 0; j < cells.length; j++) {
      const i = cells[j];
      let boundary = false;
      for (const next of neighbours(i)) {
        if (!mask[next] || barrier[next]) {
          rim.push({ i, next });
          boundary ||= !mask[next];
        } else if (!labels[next]) {
          labels[next] = id;
          cells.push(next);
        }
      }
      if (i < grid.width || i >= count - grid.width || i % grid.width === 0 || i % grid.width === grid.width - 1) {
        if (!boundary) rim.push({ i, next: -1 });
      }
    }
    faces.push({ id, cells, rim, perimeter: rim.some(({ next }) => next < 0 || !mask[next]) });
  }
  return { faces, labels };
}

function segmentSamples(a, b) {
  const n = Math.max(1, Math.ceil(distance(a, b) / (grid.step * 0.35)));
  return Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
}

function raster(points) {
  const cells = [];
  for (let i = 1; i < points.length; i++) for (const p of segmentSamples(points[i - 1], points[i])) {
    const k = cell(p);
    if (k >= 0 && k !== cells.at(-1)) cells.push(k);
  }
  return cells;
}

function crossings(cells, support) {
  const result = [];
  for (let i = 1; i < cells.length; i++) {
    const a = support.owner[cells[i - 1]], b = support.owner[cells[i]];
    if (a && b && a !== b) result.push({ a, b, p: point(cells[i]) });
  }
  return result;
}

function pathBetween(a, b, amplitude, phase, guide, active) {
  const n = Math.max(5, Math.ceil(distance(a, b) / 0.012));
  const dx = b.x - a.x, dy = b.y - a.y, length = distance(a, b);
  const axis = length > 0 ? { x: -dy / length, y: dx / length } : { x: 0, y: 0 };
  const direction = Math.atan2(dy, dx);
  const guideInfluence = active ? Math.sin(2 * (guide.angle - direction)) * Math.min(0.028, length * 0.17) : 0;
  return Array.from({ length: n + 1 }, (_, j) => {
    const t = j / n;
    const p = lerp(a, b, t);
    const bend = Math.sin(Math.PI * t) * (
      amplitude * (0.51 * Math.sin(phase + t * 5.3) + 0.30 * Math.sin(phase * 2 - t * 12.2) + 0.19 * Math.sin(t * 23 + phase))
      + guideInfluence);
    return { x: p.x + axis.x * bend, y: p.y + axis.y * bend };
  });
}

function takeEndpoint(entry, support, barrier) {
  if (entry.next < 0) return point(entry.i);
  const a = point(entry.i), b = point(entry.next);
  return barrier[entry.next] && support.mask[entry.next] ? b : lerp(a, b, 0.495);
}

function route(a, b, face, labels, support, barrier, random, active) {
  const first = takeEndpoint(a, support, barrier), last = takeEndpoint(b, support, barrier);
  const span = distance(first, last);
  const points = pathBetween(first, last, Math.min(0.059, span * 0.38), random() * Math.PI * 2, support.guide, active);
  const cells = raster(points);
  if (cells.length < 5 || new Set(cells).size !== cells.length) return null;
  for (let i = 1; i < cells.length - 1; i++) {
    if (labels[cells[i]] !== face.id || !support.canStep(cells[i - 1], cells[i])) return null;
  }
  if (!support.canStep(cells.at(-2), cells.at(-1))) return null;
  return { points, cells, span, contacts: [a, b].filter(({ next }) => next < 0 || !support.mask[next]).map((end) => takeEndpoint(end, support, barrier)) };
}

function chooseDivision(seed, step, state, support, barrier, fields, active) {
  const random = stream(seed, "cell division", step);
  const ranked = state.faces.map((face) => {
    const stride = Math.max(1, Math.floor(face.cells.length / 24));
    let a = 0, n = 0;
    for (let j = 0; j < face.cells.length; j += stride) { a += fields.capacity[face.cells[j]]; n++; }
    return { face, score: face.cells.length * mix(0.34, 1.36, a / n) * mix(0.38, 1.24, random()) };
  }).filter(({ face }) => face.cells.length > 31 && face.rim.length > 13).sort((a, b) => b.score - a.score);
  let best;
  for (const { face } of ranked.slice(0, 5)) {
    for (let attempt = 0; attempt < 27; attempt++) {
      const a = face.rim[Math.floor(random() * face.rim.length)], b = face.rim[Math.floor(random() * face.rim.length)];
      const span = distance(point(a.i), point(b.i));
      const max = Math.sqrt(face.cells.length) * grid.step * 2.2;
      if (span < 0.031 || span > max) continue;
      if (step > 7 && random() < 0.65 && [a, b].every(({ next }) => next < 0 || !support.mask[next])) continue;
      const candidate = route(a, b, face, state.labels, support, barrier, random, active);
      if (!candidate) continue;
      const trial = barrier.slice();
      for (const i of candidate.cells) trial[i] = 1;
      const result = components(support.mask, trial);
      if (result.faces.length !== state.faces.length + 1) continue;
      const children = result.faces.filter((child) => state.labels[child.cells[0]] === face.id);
      if (children.length !== 2 || children.some((child) => child.cells.length < Math.max(10, Math.min(29, 0.09 * face.cells.length)))) continue;
      const ratio = Math.min(...children.map((child) => child.cells.length)) / face.cells.length;
      const joints = [a, b].filter(({ next }) => next >= 0 && barrier[next]).map((end) => takeEndpoint(end, support, barrier));
      const angle = Math.atan2(candidate.points.at(-1).y - candidate.points[0].y, candidate.points.at(-1).x - candidate.points[0].x);
      const alignment = active ? Math.cos(2 * (angle - support.guide.angle)) : 0;
      const transfer = crossings(candidate.cells, support);
      const score = 0.35 * span + 0.38 * (1 - Math.abs(ratio - 0.30) * 2) + 0.06 * joints.length
        + 0.13 * alignment + 0.13 * Number(transfer.length > 0) + random() * 0.24;
      if (score > (best?.score ?? -Infinity)) best = { ...candidate, trial, result, score, joints };
      if (attempt > 8 && best && step > 5) break;
    }
    if (best) break;
  }
  return best;
}

function addTips(seed, state, support, barrier, paths, active) {
  const random = stream(seed, "open tips");
  const choices = state.faces.filter((face) => face.cells.length > 30);
  for (let i = 0; i < Math.min(12, choices.length); i++) {
    const face = choices[Math.floor(random() * choices.length)];
    const joints = face.rim.filter(({ next }) => next >= 0 && barrier[next]);
    if (!joints.length) continue;
    const joint = joints[Math.floor(random() * joints.length)];
    const b = point(face.cells[Math.floor(random() * face.cells.length)]);
    const a = point(joint.next), span = distance(a, b);
    if (span < 0.024 || span > 0.102) continue;
    const points = pathBetween(a, b, span * 0.31, random() * 6.28, support.guide, active);
    const cells = raster(points);
    if (!cells.slice(1).every((c, j) => !barrier[c] && state.labels[c] === face.id && support.canStep(cells[j], c))) continue;
    const test = barrier.slice();
    for (const k of cells) test[k] = 1;
    if (components(support.mask, test).faces.length !== state.faces.length) continue;
    for (const k of cells) barrier[k] = 1;
    paths.push({ id: `tip-${i}`, points, cells, kind: "tip", joints: [a], contacts: [] });
  }
}

function summarise(paths, support, barrier) {
  const state = components(support.mask, barrier);
  const minimumFace = 9;
  const boundaryFaces = state.faces.filter((face) => face.perimeter && face.cells.length >= minimumFace);
  const internalFaces = state.faces.filter((face) => !face.perimeter && face.cells.length >= minimumFace);
  const linked = lineComponents(barrier);
  const contacts = paths.flatMap((path) => path.contacts);
  const joints = paths.flatMap((path) => path.joints);
  const transfer = paths.flatMap((path) => crossings(path.cells, support));
  const length = paths.reduce((sum, path) => sum + path.points.slice(1).reduce((n, p, j) => n + distance(p, path.points[j]), 0), 0);
  for (const path of paths) for (const p of [path.points[0], path.points.at(-1)]) {
    const k = cell(p);
    if (k >= 0 && [...neighbours(k)].some((i) => !support.mask[i])) contacts.push(p);
  }
  const unique = (points) => [...new Map(points.map((p) => [cell(p), p])).values()];
  return {
    paths, barrier, labels: state.labels, internalFaces, boundaryFaces, joints: unique(joints), contacts: unique(contacts), crossings: transfer,
    metrics: { length, connected: (linked[0] ?? 0) / Math.max(1, linked.reduce((a, b) => a + b, 0)), components: linked.length,
      enclosed: internalFaces.length, boundaryFaces: boundaryFaces.length, openTips: paths.filter((p) => p.kind === "tip").length,
      openTipLength: paths.filter((p) => p.kind === "tip").reduce((sum, path) => sum + path.points.slice(1).reduce((n, p, j) => n + distance(p, path.points[j]), 0), 0),
      crossings: transfer.length, contacts: unique(contacts).length, tinyFaces: state.faces.length - internalFaces.length - boundaryFaces.length },
  };
}

function lineComponents(barrier) {
  const seen = new Uint8Array(count), sizes = [];
  for (let i = 0; i < count; i++) {
    if (!barrier[i] || seen[i]) continue;
    const queue = [i];
    seen[i] = 1;
    for (let k = 0; k < queue.length; k++) {
      const x = queue[k] % grid.width, y = Math.floor(queue[k] / grid.width);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (x + dx < 0 || x + dx >= grid.width || y + dy < 0 || y + dy >= grid.height) continue;
        const j = (y + dy) * grid.width + x + dx;
        if (barrier[j] && !seen[j]) { seen[j] = 1; queue.push(j); }
      }
    }
    sizes.push(queue.length);
  }
  return sizes.sort((a, b) => b - a);
}

export function sequential(seed, support, fields, active, budget) {
  const paths = [];
  let barrier = new Uint8Array(count), state = components(support.mask);
  for (let i = 0; i < budget; i++) {
    const chosen = chooseDivision(seed, i, state, support, barrier, fields, active);
    if (!chosen) break;
    barrier = chosen.trial;
    state = chosen.result;
    paths.push({ id: `divide-${i}`, kind: "divide", points: chosen.points, cells: chosen.cells,
      joints: chosen.joints, contacts: chosen.contacts });
  }
  addTips(seed, state, support, barrier, paths, active);
  return summarise(paths, support, barrier);
}

// Solve one power bisector directly and intersect its parametric interval
// with the half-planes for all competing sites. This avoids raster ridges.
function ridge(a, b, sites) {
  const direction = { x: b.x - a.x, y: b.y - a.y };
  const norm = dot(direction, direction);
  if (norm < 1e-9) return null;
  const offset = (dot(b, b) - dot(a, a) + a.weight - b.weight) / 2;
  const origin = { x: direction.x * offset / norm, y: direction.y * offset / norm };
  const axis = { x: -direction.y / Math.sqrt(norm), y: direction.x / Math.sqrt(norm) };
  let lo = -3, hi = 3;
  for (const p of sites) {
    if (p === a || p === b) continue;
    const n = { x: p.x - a.x, y: p.y - a.y };
    const rhs = (dot(p, p) - dot(a, a) + a.weight - p.weight) / 2 - dot(origin, n);
    const factor = dot(axis, n);
    if (Math.abs(factor) < 1e-10) { if (rhs < -1e-9) return null; continue; }
    if (factor > 0) hi = Math.min(hi, rhs / factor);
    else lo = Math.max(lo, rhs / factor);
    if (hi - lo < 0.003) return null;
  }
  const on = (t) => ({ x: origin.x + axis.x * t, y: origin.y + axis.y * t });
  return [on(lo), on(hi)];
}

export function weightedRidges(seed, support, fields, targetLength) {
  const random = stream(seed, "weighted ridge sites");
  const sites = [], area = support.cells.length * grid.step ** 2;
  const target = Math.round(clamp((targetLength / Math.sqrt(Math.max(area, 0.01))) ** 2 * 0.40, 15, 96));
  for (let attempt = 0; attempt < target * 35 && sites.length < target; attempt++) {
    const i = support.cells[Math.floor(random() * support.cells.length)];
    if (i === undefined || random() > 0.44 + 0.67 * fields.capacity[i]) continue;
    const p = point(i), spacing = mix(0.063, 0.024, fields.capacity[i]) * mix(0.68, 1.25, random());
    if (sites.some((s) => distance(s, p) < Math.min(s.spacing, spacing))) continue;
    sites.push({ ...p, spacing, weight: mix(-0.44, 0.64, random()) * spacing ** 2 });
  }
  const candidates = [];
  for (const [i, a] of sites.entries()) for (const b of sites.slice(i + 1)) {
    const edge = ridge(a, b, sites);
    if (!edge) continue;
    let span = [], last = -1;
    const flush = () => {
      if (span.length > 1 && distance(span[0], span.at(-1)) > 0.013) {
        const points = [span[0], span.at(-1)];
        candidates.push({ points, cells: raster(points), length: distance(...points), contacts: [], joints: [] });
      }
      span = [];
    };
    for (const p of segmentSamples(...edge)) {
      const k = cell(p);
      if (k < 0 || !support.mask[k] || (span.length && !support.canStep(last, k))) flush();
      if (k >= 0 && support.mask[k]) span.push(p);
      last = k;
    }
    flush();
  }
  const barrier = new Uint8Array(count), paths = [];
  const rank = (candidate) => candidate.length * (candidate.cells.some((i) => barrier[i]) ? 1.7 : 1);
  let length = 0;
  while (candidates.length && length < targetLength) {
    candidates.sort((a, b) => rank(b) - rank(a));
    const path = candidates.shift();
    for (const i of path.cells) barrier[i] = 1;
    paths.push({ ...path, id: `ridge-${paths.length}`, kind: "ridge" });
    length += path.length;
  }
  const endpoints = new Map();
  for (const path of paths) for (const p of path.points) {
    const k = cell(p);
    const entry = endpoints.get(k) ?? { p, n: 0 };
    entry.n++;
    endpoints.set(k, entry);
  }
  for (const path of paths) {
    path.joints = path.points.filter((p) => endpoints.get(cell(p)).n > 2);
  }
  const result = summarise(paths, support, barrier);
  const free = [...endpoints.entries()].filter(([i, end]) => end.n === 1 && ![...neighbours(i)].some((k) => !support.mask[k]));
  const freeCells = new Set(free.map(([i]) => i));
  result.metrics.openTips = free.length;
  result.metrics.openTipLength = paths.reduce((sum, path) => sum + (path.points.some((p) => freeCells.has(cell(p))) ? path.length : 0), 0);
  return result;
}
