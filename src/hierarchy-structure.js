import { raster, read } from "./structural-foundation.js";
import { cell, clamp, clearance, distance, frame, grid, lerp, mix, stream } from "./prototype-spatial.js";

function indexRidges(paths) {
  const bins = new Map();
  for (const { points } of paths) for (let k = 1; k < points.length; k++) {
    const a = points[k - 1], b = points[k];
    const x0 = Math.floor(Math.min(a.x, b.x) / grid.step), x1 = Math.floor(Math.max(a.x, b.x) / grid.step);
    const y0 = Math.floor(Math.min(a.y, b.y) / grid.step), y1 = Math.floor(Math.max(a.y, b.y) / grid.step);
    const segment = [a, b];
    for (let y = Math.max(0, y0); y <= Math.min(grid.height - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(grid.width - 1, x1); x++) {
        const i = y * grid.width + x;
        if (!bins.has(i)) bins.set(i, []);
        bins.get(i).push(segment);
      }
    }
  }
  return bins;
}

function ridgeContact(bins, p, q, i, j) {
  let first = Infinity;
  const side = Math.floor(i / grid.width) * grid.width + j % grid.width;
  const ids = new Set([i, j, side, i + j - side]);
  for (const id of ids) for (const [a, b] of bins.get(id) ?? []) {
    const dx = q.x - p.x, dy = q.y - p.y, ex = b.x - a.x, ey = b.y - a.y;
    const determinant = dx * ey - dy * ex;
    if (Math.abs(determinant) < 1e-10) continue;
    const ax = a.x - p.x, ay = a.y - p.y;
    const t = (ax * ey - ay * ex) / determinant, u = (ax * dy - ay * dx) / determinant;
    if (t > 1e-4 && t <= 1 && u >= 0 && u <= 1) first = Math.min(first, t);
  }
  return Number.isFinite(first) ? lerp(p, q, first) : null;
}

export function structureAxes(base, terrain, graph) {
  const { seed, activity, orientation, owner } = base;
  const junctions = [...graph.nodes.values()].filter((node) => node.edges.length === 3 && read(terrain.shore, node.p) > 0.017);
  const ranked = junctions.map((node) => ({ ...node, rank: read(activity, node.p) * 0.72
    + stream(seed, "construction junction", node.id)() * 0.51 })).sort((a, b) => b.rank - a.rank);
  const axes = [];
  const budget = 4 + Math.floor(stream(seed, "axis budget")() * 3);
  for (const node of ranked) {
    if (axes.length === budget) break;
    if (axes.some((axis) => distance(axis.origin, node.p) < 0.151)) continue;
    const r = stream(seed, "junction shape", node.id);
    const peer = junctions.filter((other) => {
      const d = distance(other.p, node.p);
      return d > 0.14 && d < 0.34 && read(owner, other.p) !== read(owner, node.p);
    }).sort((a, b) => distance(a.p, node.p) - distance(b.p, node.p))[0];
    const family = r();
    const kind = family < 0.29 ? "arc" : peer && family < 0.74 ? "span" : "step";
    const heading = read(orientation, node.p);
    const angle = kind === "span"
      ? Math.atan2(peer.p.y - node.p.y, peer.p.x - node.p.x)
      : Math.round(heading / (Math.PI / 2)) * Math.PI / 2 + mix(-0.055, 0.055, r());
    axes.push({ id: axes.length, anchor: node.id, origin: node.p, to: kind === "span" ? peer.id : null,
      angle, kind, role: ["advance", "retreat", "register"][Math.floor(r() * 3)],
      step: mix(0.3, 0.78, r()), depth: mix(0.06, 0.12, r()),
      length: kind === "span" ? distance(peer.p, node.p) * 1.94 : mix(0.18, 0.36, r()),
      pigment: Math.floor(r() * 5) });
  }
  return axes;
}

// Fine structures follow a vector field and stop at a changed district,
// an exposed shore, or an intersection. Parent ridges are the nucleation
// sites. Fine paths can make junctions, but do not tile parent faces.
export function growTraces(base, terrain, parents, axes, spatial, { refined = false } = {}) {
  const { seed, noise, orientation, activity } = base;
  const starts = [];
  for (const node of parents.graph.nodes.values()) {
    const degree = node.edges.length;
    if (degree !== 3 && (degree !== 2 || stream(seed, "edge root", node.id)() > 0.18)) continue;
    const i = cell(node.p);
    if (i < 0 || terrain.shore[i] < -0.019) continue;
    const local = activity[i] + noise(node.p.x * 9, node.p.y * 10, 914) * 0.28;
    if (local < 0.48) continue;
    const r = stream(seed, "trace root order", node.id);
    starts.push({ id: node.id, p: node.p, rank: local + r() * 0.25 });
  }
  starts.sort((a, b) => b.rank - a.rank);
  const paths = [], roots = [], intersections = [];
  const occupied = new Map();
  const ridges = refined ? indexRidges(parents.graph.paths) : null;
  const rim = new Uint8Array(activity.length);
  for (const path of parents.graph.paths) for (const p of path.points) {
    const i = cell(p);
    if (i >= 0) rim[i] = 1;
  }
  function grow(root, id, heading, depth) {
    const r = stream(seed, "directional trace", id);
    const path = { id, points: [root], depth, end: "fade" };
    const start = cell(root);
    let district = terrain.district[start], crossings = 0;
    let p = root, angle = heading;
    const length = (depth ? 4 + Math.floor(r() * 9) : 7 + Math.floor(r() * 18)) * (spatial ? 2 : 1);
    for (let k = 0; k < length; k++) {
      const i = cell(p);
      const axis = axes[district - 1];
      const angleField = refined && axis?.kind === "arc" ? Math.atan2(p.y - axis.origin.y, p.x - axis.origin.x) + Math.PI / 2
        : axis ? axis.angle : orientation[i];
      angle += Math.sin(2 * (angleField - angle)) * 0.135 + noise(p.x * 43, p.y * 52, 922) * 0.46 + mix(-0.33, 0.33, r());
      const q = frame(p, angle, grid.step * mix(0.49, 0.85, r()) * (spatial ? 0.5 : 1), 0), j = cell(q);
      const local = spatial?.sample(q);
      if (j < 0 || (local ? local.shore < -0.018 : terrain.shore[j] < (refined ? -0.012 : -0.027))) {
        path.end = "boundary";
        break;
      }
      const changingDistrict = terrain.district[j] !== district;
      if (changingDistrict) {
        const joining = axes[terrain.district[j] - 1] ?? axis;
        const heading = joining?.kind === "arc"
          ? Math.atan2(q.y - joining.origin.y, q.x - joining.origin.x) + Math.PI / 2 : joining?.angle;
        const along = heading !== undefined && Math.abs(Math.cos(angle - heading)) > 0.54;
        if (!refined || !along || crossings || terrain.shore[j] < 0.011
          || base.quiet[j] > 0.18 || parents.support[j] < 0.36) {
          path.end = "boundary";
          break;
        }
      }
      if (local?.tier === 4 && local.hold < 0.15 && k > 8) break;
      const hit = occupied.get(j);
      if (k > 5 && hit && distance(hit, q) < 0.010) {
        path.points.push(hit);
        path.end = "intersection";
        break;
      }
      const junction = refined && k > 5 ? ridgeContact(ridges, p, q, i, j) : null;
      if (junction || (!refined && k > 7 && rim[j] && parents.labels[start] !== parents.labels[j])) {
        path.points.push(junction ?? q);
        path.end = "parent";
        break;
      }
      if (changingDistrict) {
        path.crossing = q;
        crossings++;
        district = terrain.district[j];
      }
      path.points.push(q);
      p = q;
    }
    if (path.points.length < 5) return null;
    paths.push(path);
    for (const p of path.points.slice(1)) occupied.set(cell(p), p);
    if (path.end === "intersection") intersections.push(path.points.at(-1));
    return path;
  }
  for (const { id, p } of starts) {
    if (roots.length >= 97 || roots.some((q) => distance(p, q) < 0.021)) continue;
    const r = stream(seed, "trace entry", id);
    const path = grow(p, id, read(orientation, p) + mix(-1.1, 1.1, r()) + (r() < 0.5 ? Math.PI : 0), 0);
    if (!path) continue;
    roots.push(p);
    if (path.points.length > 10 && r() < 0.47) {
      const j = Math.floor(path.points.length * mix(0.32, 0.68, r())), q = path.points[j], prev = path.points[j - 1];
      grow(q, id + "/branch", Math.atan2(q.y - prev.y, q.x - prev.x) + (r() < 0.5 ? -1 : 1) * mix(0.55, 1.34, r()), 1);
    }
  }
  const fine = Uint8Array.from(rim, (_, i) => Number(occupied.has(i)));
  return { paths, roots, intersections, near: clearance(fine.map((value) => 1 - value)),
    nearParent: clearance(rim.map((value) => 1 - value)) };
}

export function activityWindows(base, terrain, parent, fine) {
  return raster((i, p) => clamp(parent.support[i] * 0.46 + base.activity[i] * 0.31
    + 0.22 * Math.exp(-fine.near[i] * 58) + base.noise(p.x * 13, p.y * 13, 936) * 0.27
    + 0.12 * Math.exp(-Math.abs(terrain.shore[i]) * 36)));
}
