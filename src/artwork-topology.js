import { grid, lerp, point } from "./prototype-spatial.js";

const key = (a, b) => a < b ? `${a}/${b}` : `${b}/${a}`;

export function traceGraph(edges) {
  const nodes = new Map();
  for (const edge of edges) for (const vertex of edge.vertices) {
    if (!nodes.has(vertex.id)) nodes.set(vertex.id, { ...vertex, edges: [] });
    nodes.get(vertex.id).edges.push(edge);
  }
  const visited = new Set(), paths = [];
  function follow(start, first) {
    let at = start, edge = first;
    const points = [at.p], segments = [];
    while (edge && !visited.has(edge)) {
      visited.add(edge);
      segments.push(edge);
      const [a, b] = edge.vertices;
      at = nodes.get(a.id === at.id ? b.id : a.id);
      points.push(at.p);
      edge = at.edges.length === 2 ? at.edges.find((next) => !visited.has(next)) : null;
    }
    paths.push({ points, segments });
  }
  for (const node of nodes.values()) if (node.edges.length !== 2) {
    for (const edge of node.edges) if (!visited.has(edge)) follow(node, edge);
  }
  for (const edge of edges) if (!visited.has(edge)) follow(nodes.get(edge.vertices[0].id), edge);
  return { nodes, paths };
}

// Triangulate the field consistently and reuse intersections on lattice
// edges. Padding closes shapes at the artwork frame for even-odd filling.
export function contours(values) {
  const w = grid.width + 2, h = grid.height + 2;
  const data = Array.from({ length: w * h }, (_, i) => {
    const x = i % w - 1, y = Math.floor(i / w) - 1;
    return x >= 0 && x < grid.width && y >= 0 && y < grid.height ? values[y * grid.width + x] : -0.04;
  });
  const p = (i) => ({ x: (i % w - 0.5) * grid.step, y: (Math.floor(i / w) - 0.5) * grid.step });
  const edges = [];
  function triangle(a, b, c) {
    const vertices = [];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) if ((data[u] > 0) !== (data[v] > 0)) {
      vertices.push({ id: key(u, v), p: lerp(p(u), p(v), data[u] / (data[u] - data[v])) });
    }
    if (vertices.length === 2) edges.push({ vertices });
  }
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x;
    triangle(i, i + 1, i + w + 1);
    triangle(i, i + w + 1, i + w);
  }
  return traceGraph(edges).paths.filter(({ points }) => points.length >= 6).map(({ points }) => points);
}

// Find interfaces between competing sites. A triangle with three winners
// contributes a shared junction. Use power differences to locate crossings
// within edges, so neighbouring triangles meet at exactly the same point.
export function cellGraph(owners, score, active) {
  const edges = [], w = grid.width;
  function triangle(a, b, c) {
    if (owners[a] === owners[b] && owners[a] === owners[c]) return;
    if (!active(a, b, c)) return;
    const vertices = [];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const s = owners[u], t = owners[v];
      if (s === t) continue;
      const f = score(u, s) - score(u, t), g = score(v, s) - score(v, t);
      const at = f === g ? 0.5 : f / (f - g);
      vertices.push({ id: key(u, v), p: lerp(point(u), point(v), at), owners: [s, t] });
    }
    if (vertices.length === 2) edges.push({ vertices, sample: a });
    if (vertices.length === 3) {
      const p = vertices.reduce((sum, vertex) => ({ x: sum.x + vertex.p.x / 3, y: sum.y + vertex.p.y / 3 }), { x: 0, y: 0 });
      const hub = { id: `junction/${a}/${b}/${c}`, p };
      for (const vertex of vertices) edges.push({ vertices: [vertex, hub], sample: a });
    }
  }
  for (let y = 0; y < grid.height - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x;
    triangle(i, i + 1, i + w + 1);
    triangle(i, i + w + 1, i + w);
  }
  return traceGraph(edges);
}
