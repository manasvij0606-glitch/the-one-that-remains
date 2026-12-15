import { traceGraph } from "./artwork-topology.js";
import { structureAxes } from "./hierarchy-structure.js";
import { raster, read } from "./structural-foundation.js";
import { cell, clamp, clearance, distance, frame, grid, lerp, mix, stream } from "./prototype-spatial.js";

export function selectiveGraph(base, terrain, graph) {
  const edges = [];
  for (const path of graph.paths) for (const edge of path.segments) {
    const { sample: i, vertices } = edge;
    const p = vertices[0].p;
    const window = base.activity[i] + base.noise(p.x * 7.2, p.y * 7.7, 1281) * 0.48 - base.quiet[i] * 0.23;
    if (window > 0.48 || terrain.district[i] && window > 0.34) edges.push(edge);
  }
  return traceGraph(edges);
}

// Advance in short steps toward a reachable junction. Each step competes
// among headings using the shared direction, exposed pressure and district.
export function growRelays(base, terrain, graph, material) {
  const nodes = [...graph.nodes.values()].filter((n) => n.edges.length === 3 && read(terrain.shore, n.p) > 0.018);
  const candidates = nodes.map((n) => ({ ...n, rank: read(base.activity, n.p) + stream(base.seed, "relay rank", n.id)() * 0.55 }))
    .sort((a, b) => b.rank - a.rank);
  const paths = [], used = new Set();
  for (const start of candidates) {
    if (paths.length >= 22) break;
    if (used.has(start.id) || paths.some(({ points }) => distance(points[0], start.p) < 0.077)) continue;
    const a = cell(start.p);
    let target, best = -Infinity;
    for (const n of nodes) {
      if (n.id === start.id || used.has(n.id)) continue;
      const d = distance(n.p, start.p);
      if (d < 0.087 || d > 0.235) continue;
      const j = cell(n.p), mid = cell(lerp(n.p, start.p, 0.5));
      if (mid < 0 || terrain.shore[mid] < -0.025 || terrain.district[j] !== terrain.district[a]) continue;
      const score = base.activity[mid] + (base.owner[a] !== base.owner[j] ? 0.19 : 0)
        - Math.abs(d - 0.14) * 1.7 + stream(base.seed, "relay pair", start.id, n.id)() * 0.28;
      if (score > best) { best = score; target = n; }
    }
    if (!target) continue;
    const points = [start.p];
    let p = start.p, joined = false;
    const r = stream(base.seed, "relay turn", start.id);
    for (let step = 0; step < 44; step++) {
      const remaining = distance(p, target.p);
      if (remaining < grid.step * 1.6) { points.push(target.p); joined = true; break; }
      const heading = Math.atan2(target.p.y - p.y, target.p.x - p.x);
      const turn = base.noise(p.x * 31, p.y * 33, 1292) * 0.53 + mix(-0.2, 0.2, r());
      let q, score = -Infinity;
      for (const offset of [0, -0.39, 0.39, -0.78, 0.78]) {
        const angle = heading + offset + turn, next = frame(p, angle, grid.step * 0.91, 0), j = cell(next);
        if (j < 0 || terrain.shore[j] < -0.014 || terrain.district[j] !== terrain.district[a]) continue;
        const loss = material ? material.moisture[j] * 0.35 - Math.abs(material.transfer[j]) * 3.2 : 0;
        const merit = (remaining - distance(next, target.p)) * 66 + Math.cos(2 * (angle - base.orientation[j])) * 0.21
          - base.quiet[j] * 0.54 - loss;
        if (merit > score) { score = merit; q = next; }
      }
      if (!q) break;
      points.push(q);
      p = q;
    }
    if (points.length < 9) continue;
    used.add(start.id);
    if (joined) used.add(target.id);
    paths.push({ id: start.id, target: joined ? target.id : null, points });
  }
  return paths;
}

export function sharedAxes(base, terrain, graph, relays) {
  const axes = structureAxes(base, terrain, graph);
  const guides = relays.filter((path) => path.target).sort((a, b) => b.points.length - a.points.length).slice(0, 2);
  for (const path of guides) {
    const a = path.points[0], b = path.points.at(-1);
    const length = distance(a, b);
    if (length < 0.095) continue;
    const p = lerp(a, b, 0.44);
    const axis = axes.find((axis) => axis.kind !== "arc" && distance(axis.origin, p) < 0.12);
    if (!axis) continue;
    Object.assign(axis, { origin: p, anchor: path.id, to: path.target, kind: "span",
      angle: Math.atan2(b.y - a.y, b.x - a.x), length: length * 1.64, depth: axis.depth * 0.74 });
  }
  return axes;
}

export function pathField(paths) {
  const occupied = raster(() => 1);
  for (const { points } of paths) for (const p of points) {
    const i = cell(p);
    if (i >= 0) occupied[i] = 0;
  }
  return clearance(occupied);
}

export function traceVisibility(path, base, material) {
  const n = path.points.length;
  const runs = [], faint = [];
  let run = [];
  for (const [j, p] of path.points.entries()) {
    const i = cell(p);
    const exposure = i >= 0 ? base.quiet[i] * 0.9 + material.moisture[i] * 0.27 - Math.max(0, material.transfer[i]) * 8 : 1;
    const fade = path.end === "fade" ? clamp((j / (n - 1) - 0.66) * 3.1) : 0;
    if (fade + exposure > 0.62) {
      if (run.length > 1) runs.push(run);
      if (run.length && j + 1 < n) faint.push([path.points[j - 1], p, path.points[j + 1]]);
      run = [];
    } else run.push(p);
  }
  if (run.length > 1) runs.push(run);
  return { runs, faint };
}
