// Shared definitions extracted from the local research module of the same name.

import { cellGraph } from "./artwork-topology.js";

import { raster, read } from "./structural-foundation.js";

import { cell, clamp, count, distance, frame, mix, point, stream } from "./prototype-spatial.js";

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
