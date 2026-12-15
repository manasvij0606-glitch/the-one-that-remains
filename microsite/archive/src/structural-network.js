import { cellGraph } from "./artwork-topology.js";
import { raster, read } from "./structural-foundation.js";
import { cell, clamp, clearance, coordinates, count, distance, frame, grid, mix, point, stream } from "./prototype-spatial.js";

export function planStructures(base, preliminary, shore) {
  const { seed, activity, orientation, noise } = base;
  const ranked = [...preliminary.graph.nodes.values()].filter((n) => n.edges.length === 3)
    .map(({ id, p }) => ({ id, p, rank: stream(seed, "junction rank", id)() + read(activity, p) * 0.55 }));
  // Some axes start at junctions. Other axes follow the formation shore so
  // the architecture can extend across a transition without enclosing it.
  for (let i = 0; i < count; i += 7) {
    if (shore[i] < 0.018 || shore[i] > 0.048) continue;
    const p = point(i), r = stream(seed, "shore axis", i);
    if (r() < 0.12) ranked.push({ id: null, p, rank: r() * 0.62 + activity[i] * 0.66 });
  }
  ranked.sort((a, b) => b.rank - a.rank);
  const frames = [];
  for (const node of ranked) {
    if (frames.length === 7) break;
    const { p } = node;
    if (p.x < 0.10 || p.x > 1.40 || p.y < 0.10 || p.y > 0.90 || read(shore, p) < 0.012
      || frames.some((f) => distance(f.origin, p) < 0.157)) continue;
    const id = frames.length, r = stream(seed, "construction", node.id ?? cell(p));
    const heading = read(orientation, p);
    const snap = Math.round(heading / (Math.PI / 2)) * Math.PI / 2;
    const angle = snap + mix(-0.055, 0.055, r()) + (r() < 0.23 ? 0.30 * noise(p.x * 9, p.y * 9, 646) : 0);
    const normal = read(shore, frame(p, angle, 0, -0.06)) - read(shore, frame(p, angle, 0, 0.06));
    const role = (id === 1 || r() < 0.28) ? "join" : r() < 0.52 ? "erode" : "register";
    frames.push({ id, origin: p, anchor: node.id, angle: angle + (normal < -0.029 ? Math.PI : 0), role,
      length: mix(0.14, 0.31, r()), depth: mix(0.045, 0.139, r()), pigment: Math.floor(r() * 5) });
  }
  return frames;
}

export function sitePool(base, shore) {
  const { seed, noise, activity, orientation } = base;
  const sites = [], r = stream(seed, "parent site pool");
  for (let k = 0; k < 4800 && sites.length < 138; k++) {
    const p = { x: r() * 1.5, y: r() }, i = cell(p);
    if (shore[i] < -0.102 || activity[i] < 0.13) continue;
    const region = noise(p.x * 6, p.y * 6, 651);
    const spacing = mix(0.135, 0.046, clamp(0.64 * activity[i] + 0.28 * region + 0.13)) * mix(0.78, 1.2, r());
    if (sites.some((s) => distance(s.p, p) < (s.spacing + spacing) * 0.48)) continue;
    sites.push({ id: sites.length, p, spacing, angle: orientation[i] + mix(-0.29, 0.29, r()),
      aspect: mix(0.50, 1.14, r()), value: r(), weight: mix(-0.16, 0.29, r()) * spacing ** 2 });
  }
  return sites;
}

export function parentNetwork(base, terrain, sites, structures) {
  const { noise, activity, quiet } = base, { shore, district } = terrain;
  const positions = Array.from({ length: count }, (_, i) => {
    const p = point(i);
    const shoreBend = 0.010 * Math.exp(-Math.abs(shore[i]) * 29);
    return { x: p.x + (0.020 + shoreBend) * noise(p.x * 12, p.y * 13, 653) + 0.004 * noise(p.x * 37, p.y * 28, 656),
      y: p.y + (0.023 + shoreBend) * noise(p.x * 11, p.y * 12, 655) + 0.005 * noise(p.x * 34, p.y * 32, 657) };
  });
  const candidates = [...sites];
  const zones = [candidates.map((s) => s.id)];
  for (const structure of structures) {
    const ids = [];
    for (const u of [-0.27, 0, 0.27]) {
      const p = frame(structure.origin, structure.angle, structure.length * u, -structure.depth * 0.51);
      if (read(district, p) !== structure.id + 1) continue;
      const id = candidates.length;
      candidates.push({ id, p, spacing: 0.065, angle: structure.angle, aspect: 0.56, value: 0.32 + id % 5 * 0.11, weight: 0.00032 });
      ids.push(id);
    }
    // A thin surviving section can have no sampled centre. Give its
    // district a single owner rather than silently letting it disappear.
    if (!ids.length) {
      const i = district.indexOf(structure.id + 1);
      if (i >= 0) {
        const id = candidates.length;
        candidates.push({ id, p: point(i), spacing: 0.065, angle: structure.angle, aspect: 0.56, value: 0.54, weight: 0 });
        ids.push(id);
      }
    }
    zones[structure.id + 1] = ids;
  }
  const metrics = candidates.map((s) => ({
    ...s, c: Math.cos(s.angle), s: Math.sin(s.angle),
    zone: s.id < sites.length ? 0 : read(district, s.p),
  }));
  function score(i, id) {
    const m = metrics[id], p = positions[i], dx = p.x - m.p.x, dy = p.y - m.p.y;
    const u = dx * m.c + dy * m.s, v = dy * m.c - dx * m.s;
    // The eligibility rule changes actual region ownership. The finite
    // penalty supplies a stable interface location for the graph extractor.
    return u * u + (v / m.aspect) ** 2 - m.weight + (m.zone === district[i] ? 0 : 0.43);
  }
  const labels = new Uint16Array(count), area = new Uint16Array(candidates.length);
  const support = raster((i, p) => clamp(activity[i] * 0.68 + 0.23 * noise(p.x * 6, p.y * 7, 662)
    + 0.20 * Math.exp(-Math.abs(shore[i] - 0.013) * 17) - quiet[i] * 0.45));
  for (let i = 0; i < count; i++) {
    let best = Infinity, winner = 0;
    for (const id of zones[district[i]] ?? zones[0]) {
      const d = score(i, id);
      if (d < best) { winner = id; best = d; }
    }
    labels[i] = winner;
    if (shore[i] > 0) area[winner]++;
  }
  const graph = cellGraph(labels, score, (a, b, c) => Math.min(shore[a], shore[b], shore[c]) > -0.051
    && Math.max(support[a], support[b], support[c]) > 0.315);
  return { labels, candidates, area, graph, support, score, positions };
}

export function subdivideNetwork(base, terrain, parents) {
  const { seed, noise, orientation } = base, { shore, district } = terrain;
  const { labels, area, support, positions } = parents;
  const children = Array.from({ length: area.length }, () => []), rims = new Uint8Array(count);
  for (const path of parents.graph.paths) for (const p of path.points) {
    const i = cell(p);
    if (i >= 0) rims[i] = 1;
  }
  const near = clearance(rims.map((value) => 1 - value));
  const r = stream(seed, "subdivision sampling");
  const sites = [];
  for (let k = 0; k < 6500 && sites.length < 175; k++) {
    const p = { x: r() * 1.5, y: r() }, i = cell(p), owner = labels[i];
    const prominence = noise(p.x * 7, p.y * 8, 671);
    if (shore[i] < -0.029 || district[i] || support[i] + prominence * 0.24 < 0.44
      || near[i] > 0.045 || area[owner] < 31 || children[owner].length >= 8) continue;
    const gap = mix(0.044, 0.017, clamp(support[i] + prominence * 0.45));
    if (children[owner].some((j) => distance(sites[j].p, p) < gap)) continue;
    const angle = orientation[i] + mix(-0.91, 0.91, r());
    children[owner].push(sites.length);
    sites.push({ p, heading: angle, ratio: mix(0.36, 0.90, r()), owner, value: r() });
  }
  const owners = new Uint16Array(count);
  const nearest = (i, id) => {
    const s = sites[id], q = coordinates(positions[i], s.p, s.heading);
    return q.x * q.x + (q.y / s.ratio) ** 2;
  };
  for (let i = 0; i < count; i++) {
    let best = Infinity;
    for (const id of children[labels[i]]) {
      const d = nearest(i, id);
      if (d < best) { owners[i] = id; best = d; }
    }
  }
  const local = (i) => children[labels[i]].length > 2 && support[i] > 0.33 && near[i] < 0.041
    && shore[i] > -0.024 && noise(point(i).x * 17, point(i).y * 17, 673) + support[i] > 0.54;
  const graph = cellGraph(owners, nearest, (a, b, c) => labels[a] === labels[b] && labels[b] === labels[c]
    && local(a) && local(b) && local(c));
  return { sites, owners, graph, near };
}

export function junctionBranches(base, terrain, parents, fine) {
  const { seed, orientation, noise } = base, { shore, district } = terrain;
  const branches = [];
  for (const n of [...parents.graph.nodes.values(), ...fine.graph.nodes.values()]) {
    if (n.edges.length !== 3) continue;
    const i = cell(n.p), r = stream(seed, "branch from structure", n.id);
    if (i < 0 || parents.support[i] < 0.39 || r() > 0.25) continue;
    let p = n.p, theta = orientation[i] + (r() < 0.5 ? 0 : Math.PI) + mix(-1.1, 1.1, r());
    const path = [p], limit = 4 + Math.floor(r() * 10);
    for (let k = 0; k < limit; k++) {
      theta += noise(p.x * 60, p.y * 55, 679) * 0.31 + mix(-0.29, 0.29, r());
      const next = frame(p, theta, grid.step * 0.64, 0), j = cell(next);
      if (j < 0 || shore[j] < -0.05 || district[j] !== district[i] || (k > 4 && fine.near[j] < 0.003)) break;
      p = next;
      path.push(p);
    }
    if (path.length > 3) branches.push(path);
  }
  return branches;
}
