import { cell, clamp, count, distance, frame, grid, lerp, mix, point } from "./prototype-spatial.js";
import { pathField } from "./formation-integration-structure.js";
import { traceGraph } from "./artwork-topology.js";

function interpolate(values, p) {
  const x = clamp(p.x / grid.step - 0.5, 0, grid.width - 1);
  const y = clamp(p.y / grid.step - 0.5, 0, grid.height - 1);
  const a = Math.floor(x), b = Math.floor(y), next = Math.min(a + 1, grid.width - 1);
  const row = b * grid.width, last = Math.min(b + 1, grid.height - 1) * grid.width;
  return mix(mix(values[row + a], values[row + next], x - a),
    mix(values[last + a], values[last + next], x - a), y - b);
}

export function localResolution(base, terrain, flow, routes) {
  const nearRoute = pathField(routes).map((v) => Number.isFinite(v) ? v : 2), tiles = new Map(), { noise } = base;
  const stats = { coarse: count, mediumTiles: 0, fineTiles: 0, samples: 0 };
  function model(p, i) {
    const smooth = interpolate(terrain.shore, p);
    const band = Math.exp(-Math.abs(smooth) * 41);
    const constraint = terrain.district[i] ? 0.22 : 1;
    const fragment = noise(p.x * 106, p.y * 113, 2290) * 0.0052 + noise(p.x * 173, p.y * 166, 2292) * 0.0023;
    const shore = smooth + band * fragment * constraint;
    const moisture = interpolate(flow.moisture, p);
    const stock = interpolate(flow.transfer, p);
    const shear = Math.exp(-interpolate(nearRoute, p) * 58);
    const hold = clamp(0.33 + stock * 7 + shear * 0.38 - moisture * 0.26
      + noise(p.x * 95, p.y * 99, 2295) * 0.19);
    return [shore, hold];
  }
  for (let i = 0; i < count; i++) {
    if (terrain.shore[i] < -0.031) continue;
    const edge = Math.abs(terrain.shore[i]), route = nearRoute[i];
    if (edge > 0.027 && route > 0.019 && !(terrain.district[i] && edge < 0.052)) continue;
    const fine = edge < 0.013 || (route < 0.012 && (flow.moisture[i] > 0.39 || Math.abs(flow.transfer[i]) > 0.011));
    const n = fine ? 4 : 2, side = n + 1, values = new Float32Array(side * side * 2);
    const center = point(i);
    for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
      const p = { x: center.x + (x / n - 0.5) * grid.step, y: center.y + (y / n - 0.5) * grid.step };
      values.set(model(p, i), (y * side + x) * 2);
    }
    tiles.set(i, { n, values });
    stats[fine ? "fineTiles" : "mediumTiles"]++;
    stats.samples += side * side;
  }
  function sample(p) {
    const i = cell(p);
    if (i < 0) return { shore: -1, hold: 0, tier: 0 };
    const tile = tiles.get(i);
    if (!tile) {
      const [shore, hold] = model(p, i);
      return { shore, hold, tier: 1 };
    }
    const { n, values } = tile, side = n + 1;
    const x = n * (p.x / grid.step - i % grid.width);
    const y = n * (p.y / grid.step - Math.floor(i / grid.width));
    const a = clamp(Math.floor(x), 0, n - 1), b = clamp(Math.floor(y), 0, n - 1);
    const get = (dx, dy, channel) => values[((b + dy) * side + a + dx) * 2 + channel];
    const blend = (channel) => mix(mix(get(0, 0, channel), get(1, 0, channel), x - a),
      mix(get(0, 1, channel), get(1, 1, channel), x - a), y - b);
    return { shore: blend(0), hold: blend(1), tier: n };
  }
  return { sample, stats, tierAt: (i) => tiles.get(i)?.n ?? 1 };
}

// Refine the existing graph along its local normals. Junction vertices
// keep their identity, coordinates and degree. Axis districts stay firm.
export function resolveRidges(graph, terrain, spatial) {
  const vertices = new Map(), edges = [];
  for (const node of graph.nodes.values()) {
    const i = cell(node.p);
    if (node.edges.length !== 2 || i < 0 || terrain.district[i]) continue;
    const adaptive = spatial.sample(node.p);
    if (adaptive.tier < 2) continue;
    const other = (edge) => edge.vertices.find((v) => v.id !== node.id).p;
    const a = other(node.edges[0]), b = other(node.edges[1]);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const cut = clamp((adaptive.hold - 0.39) * 0.011, -0.0037, 0.0037);
    const p = frame(node.p, angle, 0, cut);
    if (spatial.sample(p).shore > -0.024) vertices.set(node.id, p);
  }
  for (const path of graph.paths) for (const edge of path.segments) {
    edges.push({ ...edge, vertices: edge.vertices.map((v) => vertices.has(v.id) ? { ...v, p: vertices.get(v.id) } : v) });
  }
  return traceGraph(edges);
}

export function resolveShore(paths, spatial, level) {
  return paths.map((path) => path.flatMap((a, j) => {
    const b = path[(j + 1) % path.length], p = lerp(a, b, 0.5), local = spatial.sample(p);
    if (local.tier < 2 || Math.abs(local.shore - level) > 0.014 || distance(a, b) < 0.002) return [a];
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
    const normal = { x: -dy / length, y: dx / length };
    const q = (t) => ({ x: p.x + t * normal.x, y: p.y + t * normal.y });
    let lo = -grid.step * 0.58, hi = grid.step * 0.58;
    const sign = spatial.sample(q(lo)).shore > level;
    if ((spatial.sample(q(hi)).shore > level) === sign) return [a];
    for (let k = 0; k < 5; k++) {
      const at = (lo + hi) / 2;
      if ((spatial.sample(q(at)).shore > level) === sign) lo = at;
      else hi = at;
    }
    return [a, q((lo + hi) / 2)];
  }));
}
