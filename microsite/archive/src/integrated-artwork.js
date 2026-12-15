import { developedFoundation } from "./formation-development.js";
import { motifPaths } from "./prototype-model.js";
import { cell, clamp, clearance, coordinates, count, distance, frame, grid, lerp, mix, point, stream } from "./prototype-spatial.js";
import { cellGraph, contours } from "./artwork-topology.js";

const pigments = ["rust", "slate", "ochre", "moss", "clay"];
const field = (fn) => Float32Array.from({ length: count }, (_, i) => fn(i, point(i)));
const layer = (system, type, geometry, color, opacity, width) => ({ system, type, geometry, color, opacity, width });
const stroke = (system, paths, color, opacity, width) => layer(system, "stroke", paths, color, opacity, width);
const fill = (system, values, color, opacity) => layer(system, "fill", contours(values), color, opacity);
const sample = (f, p, fallback = 0) => f[cell(p)] ?? fallback;

function developContacts(base) {
  const { land, development, noise, quiet, intent, orientation } = base;
  const directions = [[1, 0], [0, 1], [1, 1], [-1, 1]];
  // Compare opposing banks at two scales. An opening can close only where
  // there is already tissue on both sides and activity can support the join.
  // Thin exposed shoulders can retreat, with frame gates kept intact.
  return field((i, p) => {
    const value = land[i], id = development.owner[i];
    if (Math.abs(value - 0.424) > 0.22 || development.blocked[i] || development.geometryEffect[i]) return value;
    const variation = noise(p.x * 11, p.y * 12, 126);
    const small = mix(0.025, 0.044, intent[i]), large = small * 1.72;
    let join = 0, neighbours = 0;
    for (const [x, y] of directions) {
      const a = Math.atan2(y, x);
      const before = sample(development.owner, frame(p, a, -small, 0));
      const after = sample(development.owner, frame(p, a, small, 0));
      if (before) neighbours++;
      if (after) neighbours++;
      if (id || !before || !after || before === after) continue;
      const deepA = sample(development.owner, frame(p, a, -large, 0));
      const deepB = sample(development.owner, frame(p, a, large, 0));
      if (deepA !== before || deepB !== after) continue;
      const align = 0.55 + Math.abs(Math.cos(a - orientation[i])) * 0.45;
      join = Math.max(join, 0.24 * align * clamp((intent[i] + variation * 0.28 - quiet[i] - 0.34) * 2.9));
    }
    const retreat = id && neighbours <= 3 && quiet[i] > 0.09
      ? clamp((quiet[i] - variation * 0.14) * 0.62, 0, 0.11) : 0;
    return value + join - retreat;
  });
}

function sharedFields(base) {
  const { quiet, noise, density, development } = base;
  const formation = developContacts(base);
  const occupied = Uint8Array.from(formation, (v) => Number(v > 0.423));
  const inner = clearance(occupied), outer = clearance(occupied.map((v) => 1 - v));
  const edge = field((i) => inner[i] - outer[i]);
  const structure = field((i, p) => {
    const broad = noise(p.x * 5.5, p.y * 6.2, 132), local = noise(p.x * 17, p.y * 14.2, 145);
    const shore = Math.exp(-Math.abs(edge[i] - 0.015) * 19);
    return clamp(0.18 + broad * 0.43 + local * 0.16 + shore * 0.27 + density[i] * 0.35
      + development.seamReach[i] * 0.023 - quiet[i] * 0.56);
  });
  const capacity = field((i, p) => clamp(structure[i] * 0.61 + density[i] * 0.25
    + noise(p.x * 4.8, p.y * 5.8, 173) * 0.23 - quiet[i] * 0.24));
  return { formation, occupied, edge, structure, capacity };
}

function compartments(seed, base, shared) {
  const { noise, development, orientation } = base, { edge, structure, capacity } = shared;
  const random = stream(seed, "adaptive compartments"), sites = [];
  const warp = (p) => ({
    x: p.x + 0.023 * noise(p.x * 9, p.y * 8, 183) + 0.006 * noise(p.x * 26, p.y * 27, 184),
    y: p.y + 0.025 * noise(p.x * 7, p.y * 10, 185) + 0.005 * noise(p.x * 29, p.y * 25, 186),
  });
  for (let k = 0; k < 7100 && sites.length < 390; k++) {
    const p = { x: random() * 1.5, y: random() }, i = cell(p);
    if (edge[i] < -0.096 || development.blocked[i] || structure[i] < 0.13) continue;
    const spacing = mix(0.102, 0.023, clamp(capacity[i] * 1.45)) * mix(0.67, 1.25, random());
    if (sites.some((s) => (s.x - p.x) ** 2 + (s.y - p.y) ** 2 < (0.48 * (spacing + s.spacing)) ** 2)) continue;
    sites.push({ ...p, id: sites.length, q: warp(p), spacing,
      weight: mix(-0.28, 0.41, random()) * spacing ** 2,
      value: random(), tint: random(), angle: orientation[i], owner: development.owner[i] });
  }
  const positions = Array.from({ length: count }, (_, i) => warp(point(i)));
  function score(i, id) {
    const p = positions[i], s = sites[id];
    const dx = p.x - s.q.x, dy = p.y - s.q.y;
    return dx * dx + dy * dy - s.weight;
  }
  const ids = new Uint16Array(count), proximity = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let first = Infinity, second = Infinity, peer = 0;
    for (let id = 0; id < sites.length; id++) {
      const value = score(i, id);
      if (value < first) { second = first; first = value; peer = ids[i]; ids[i] = id; }
      else if (value < second) { second = value; peer = id; }
    }
    proximity[i] = (second - first) / Math.max(0.009, 2 * distance(sites[ids[i]], sites[peer]));
  }
  const support = field((i) => development.blocked[i] ? -1 : Math.min(
    edge[i] + mix(0.013, 0.062, structure[i]), structure[i] - 0.42));
  const graph = cellGraph(ids, score, (a, b, c) => Math.min(support[a], support[b], support[c]) > 0);
  return { sites, ids, proximity, support, ...graph };
}

function pigmentLayers(seed, base, { formation, edge, structure }, cells, coupled) {
  const { density, noise, development } = base;
  const { sites, ids, proximity, support } = cells;
  const modulation = field((i) => {
    const s = sites[ids[i]];
    return coupled && support[i] > -0.035 ? (s.value - 0.49) * 0.17 * clamp(proximity[i] * 94) : 0;
  });
  const footprint = field((i, p) => {
    const rag = noise(p.x * 48, p.y * 61, 201) * 0.073 + noise(p.x * 84, p.y * 86, 202) * 0.052;
    const join = development.geometryEffect[i] !== 0 ? 0.22 : 1;
    return formation[i] - 0.424 + rag * join + modulation[i] * 0.16;
  });
  const wash = [fill("formations", footprint.map((v) => v + 0.055), "chalk", 0.59),
    fill("formations", footprint, "ochre", 0.36)];
  // Carry large tonal masses through adjacent fronts. Owner pigment is a
  // tendency near contact bands, where the neighbouring deposit can show.
  for (const [id, color] of pigments.entries()) {
    const underpainting = field((i, p) => {
      const owner = base.macro.anchors[development.owner[i] - 1];
      const coherent = noise(p.x * 5.1, p.y * 5.7, 207 + id);
      const dominant = owner?.pigment === id ? 0.19 : 0;
      return Math.min(footprint[i] + 0.006, base.pigments[id][i] * 0.34 + dominant + coherent * 0.15 - 0.23);
    });
    wash.push(fill("formations", underpainting, color, 0.72));
  }
  const order = pigments.map((color, i) => ({ color, i, key: stream(seed, "pigment order", color)() })).sort((a, b) => a.key - b.key);
  const amounts = pigments.map(() => new Float32Array(count));
  const deposits = [];
  for (const { i: id, color, key } of order) {
    const mass = field((i, p) => {
      const ripple = noise(p.x * 13, p.y * 16, 214 + id) * 0.09 + noise(p.x * 55, p.y * 53, 229 + id) * 0.051;
      const cellTint = modulation[i] * (sites[ids[i]].tint > 0.45 ? 1 : -0.43);
      const drift = noise(p.x * 5.1, p.y * 5.7, 207 + id) * 0.12;
      const level = base.pigments[id][i] + ripple + drift + cellTint + density[i] * 0.07 - mix(0.55, 0.62, key);
      const value = Math.min(footprint[i], level);
      amounts[id][i] = clamp(value * 6);
      return value;
    });
    wash.push(fill("formations", mass, color, color === "slate" ? 0.82 : 0.76));
    deposits.push(fill("formations", mass.map((v, i) => v - 0.13 + modulation[i] * 0.33), color, 0.29));
  }
  const worn = field((i, p) => {
    const pocket = noise(p.x * 15, p.y * 13, 240) + 0.35 * noise(p.x * 39, p.y * 43, 241);
    const weather = noise(p.x * 5.4, p.y * 7.2, 239);
    return Math.min(footprint[i] - 0.012, (pocket + weather * 0.42 + modulation[i] * 2.1 + structure[i] * 0.24 - 0.72) * 0.26);
  });
  deposits.push(fill("formations", worn, "pale", 0.62));
  const paleCaps = field((i, p) => Math.min(footprint[i], 0.18 * noise(p.x * 17, p.y * 18, 258)
    + 0.064 * noise(p.x * 68, p.y * 65, 261) - 0.164 + (edge[i] < 0.13 ? 0.031 : 0) + modulation[i] * 0.4));
  const tone = field((i) => Math.max(amounts[0][i], amounts[1][i], amounts[3][i] * 0.65) - Math.max(worn[i], 0) * 2);
  return { footprint, wash, deposits, cap: fill("formations", paleCaps, "paper", 0.83), tone };
}

function networkLayers(seed, base, shared, cells, tone) {
  const { noise, orientation, development } = base, { edge, capacity } = shared;
  const inks = { deep: [], light: [], fine: [], branches: [] };
  for (const { points, segments } of cells.paths) {
    const i = segments[Math.floor(segments.length / 2)].sample;
    const p = points[Math.floor(points.length / 2)];
    const w = noise(p.x * 16, p.y * 18, 284);
    if (tone[i] > 0.43 && w > -0.44) inks.light.push(points);
    else if (edge[i] < -0.013 || w < -0.41) inks.fine.push(points);
    else inks.deep.push(points);
  }
  const junctions = [...cells.nodes.values()].filter(({ edges }) => edges.length >= 3);
  for (const node of junctions) {
    const r = stream(seed, "network twig", node.id);
    const i = cell(node.p), near = node.edges[0].sample;
    if (i < 0 || r() > 0.21 + capacity[near] * 0.18) continue;
    let at = node.p, angle = orientation[i] + (r() > 0.5 ? Math.PI : 0) + mix(-1.0, 1.0, r());
    const trail = [at];
    for (let step = 0, limit = 3 + Math.floor(r() * 15); step < limit; step++) {
      const current = cell(at);
      angle += 0.29 * noise(at.x * 68, at.y * 62, 301) + mix(-0.36, 0.36, r());
      const next = frame(at, angle, grid.step * 0.66, 0), j = cell(next);
      if (j < 0 || development.blocked[j] || edge[j] < -0.07 || (step > 4 && cells.proximity[j] < 0.0016
        && cells.ids[j] !== cells.ids[current])) break;
      trail.push(next);
      at = next;
    }
    if (trail.length > 3) inks.branches.push(trail);
  }
  return { junctions, branches: inks.branches, layers: [
    stroke("cellular", inks.deep, "ink", 0.67, 0.00143),
    stroke("cellular", inks.light, "pale", 0.86, 0.00141),
    stroke("cellular", inks.fine, "moss", 0.59, 0.00081),
    stroke("cellular", inks.branches, "ink", 0.46, 0.00076),
  ] };
}

function constructions(seed, base, shared, cells, footprint) {
  const { noise, development, plates } = base, { edge, capacity } = shared;
  const layers = [], repeat = [], construction = [], domains = [];
  for (const plate of plates) {
    const { id, center, angle, width, height, attach, pigment, gate, role } = plate;
    const r = stream(seed, "structural frame", id), color = pigments[pigment];
    const spread = r(), sign = r() > 0.5 ? 1 : -1;
    const register = field((i, p) => {
      const q = coordinates(p, center, angle);
      const rect = Math.min(width * (0.39 + spread * 0.29) - Math.abs(q.x + gate * width * 0.25), height * 0.54 - Math.abs(q.y));
      const erosion = noise(p.x * 39, p.y * 40, 314 + id) * 0.022;
      const retreat = sign * q.x > width * 0.12 ? erosion : erosion * 0.13;
      const material = footprint[i] * 0.46 + (attach[i] - 0.43) * 0.07;
      return Math.min(rect + retreat, material + 0.023 + retreat, sign * q.y + height * 0.24 + erosion);
    });
    layers.push(fill("geometry", register, color, mix(0.52, 0.74, spread)));
    const scar = field((i, p) => {
      const q = coordinates(p, center, angle);
      const inner = Math.min(width * 0.21 - Math.abs(q.x - sign * width * 0.2), height * 0.34 - Math.abs(q.y));
      return Math.min(register[i] + 0.007, inner + 0.016 * noise(p.x * 31, p.y * 31, 316 + id));
    });
    layers.push(fill("geometry", scar, spread > 0.56 ? "chalk" : color, 0.45));
    const interval = mix(0.015, 0.034, r()), strokes = [];
    const maxU = width * mix(0.35, 0.75, r()), maxV = height * mix(0.40, 0.82, r());
    for (const vertical of [true, false]) {
      const span = vertical ? maxU : maxV, run = vertical ? maxV : maxU;
      for (let u = -span; u <= span; u += interval) {
        let path = [];
        for (let v = -run; v <= run; v += 0.005) {
          const p = frame(center, angle, vertical ? u : v, vertical ? v : u), i = cell(p);
          const permit = i >= 0 && edge[i] > -0.075 && !development.blocked[i]
            && noise(p.x * 16, p.y * 16, 321 + id) + 3 * register[i] > -0.19;
          if (permit) path.push(p);
          else { if (path.length > 3) strokes.push(path); path = []; }
        }
        if (path.length > 3) strokes.push(path);
      }
    }
    construction.push(stroke("construction", strokes, "ink", 0.45, 0.00066));
    if (role === "dock" || spread > 0.56) {
      const origin = frame(center, angle, gate * width * 0.7, sign * height * 0.22);
      const radius = mix(width * 0.46, width * 1.08, r()), start = mix(0, Math.PI * 2, r());
      const length = mix(1.10, 3.36, r()), arcs = [];
      for (let n = 0, rings = 1 + Math.floor(r() * 3); n < rings; n++) {
        const d = radius + n * 0.011;
        arcs.push(Array.from({ length: 65 }, (_, j) => frame(origin, start + length * j / 64 + n * 0.053, d, 0)));
      }
      construction.push(stroke("construction", arcs, "ink", 0.37, 0.00071));
    }
    if (spread < 0.24) continue;
    const spacing = mix(0.014, 0.036, r()), phase = [r(), r()], style = r() < 0.63 ? "quadrant" : "diamond";
    const placed = [], light = [], motifs = [];
    for (let u = -12; u <= 12; u++) for (let v = -12; v <= 12; v++) {
      const p0 = frame(center, angle, (u + phase[0]) * spacing, (v + phase[1]) * spacing);
      const q = coordinates(p0, center, angle), i = cell(p0);
      if (i < 0 || development.blocked[i] || edge[i] < -0.022) continue;
      const reach = 1 - (q.x / (width * 0.95)) ** 2 - (q.y / (height * 0.91)) ** 2;
      const broken = noise(p0.x * 13, p0.y * 12, 338 + id);
      const compete = cells.support[i] > 0 ? clamp(1 - cells.proximity[i] * 165) : 0;
      const chance = clamp(0.24 + reach * 0.61 + broken * 0.30 + capacity[i] * 0.26 - compete * 0.49);
      const r = stream(seed, "motif", id, u, v);
      if (reach < -0.1 || r() > chance) continue;
      const skew = noise(p0.x * 11, p0.y * 13, 348 + id), local = angle + 0.24 * skew;
      const p = frame(p0, local, spacing * skew * 0.27, spacing * (r() - 0.5) * 0.17);
      const paths = motifPaths(p, spacing * mix(0.65, 1.18, r()), local, style);
      (compete > 0.30 || footprint[i] < 0.017 ? light : placed).push(...(r() > 0.24 ? paths : paths.slice(0, 1)));
      motifs.push({ u, v, p, owner: development.owner[i] });
    }
    domains.push({ id, origin: center, angle, spacing, phase, motifs });
    repeat.push(stroke("repeat", placed, pigment === 1 ? "pale" : "ink", 0.62, 0.00137),
      stroke("repeat", light, "clay", 0.49, 0.00077));
  }
  return { layers, repeat, construction, domains };
}

function deposition(seed, base, shared, cells, tone) {
  const { noise, orientation, development } = base, { edge, capacity } = shared;
  const r = stream(seed, "transport clusters");
  const groups = { ochre: [], moss: [], rust: [], slate: [], pale: [] }, striae = [];
  for (let k = 0; k < 11500; k++) {
    const p = { x: r() * 1.5, y: r() }, i = cell(p);
    if (edge[i] < -0.069 || development.blocked[i]) continue;
    const shore = Math.exp(-Math.abs(edge[i]) * 39);
    const vein = cells.support[i] > -0.024 ? Math.exp(-cells.proximity[i] * 119) : 0;
    const channel = noise(p.x * 18.3, p.y * 19, 373) * 0.31;
    if (r() > clamp(shore * 0.27 + vein * 0.36 + capacity[i] * 0.45 + channel - 0.10)) continue;
    const angle = orientation[i], dark = tone[i] > 0.5, value = r();
    const color = dark && value > 0.36 ? "pale"
      : value < 0.21 ? "ochre" : vein > 0.37 ? "moss" : tone[i] > 0.25 ? "rust" : "slate";
    for (let n = 0, size = 1 + Math.floor(r() ** 1.6 * (1 + vein * 7 + shore * 3)); n < size; n++) {
      const q = frame(p, angle, mix(-0.008, 0.018, r()) * n / size, mix(-0.004, 0.004, r()));
      const j = cell(q);
      if (j >= 0 && edge[j] > -0.071 && !development.blocked[j]) {
        groups[color].push({ ...q, radius: mix(0.00040, 0.00232, r() ** 2.05) * (0.76 + 0.54 * shore) });
      }
    }
    if (k % 5 === 0 && channel > 0.014 && edge[i] > 0.018 && vein < 0.67) {
      const length = mix(0.003, 0.027, r() ** 1.5), end = frame(p, angle, length, 0);
      if (sample(edge, end) > 0.006) striae.push([p, frame(p, angle, length * 0.46, length * 0.08), end]);
    }
  }
  return [...Object.entries(groups).map(([color, points]) => layer("grain", "dots", points, color, color === "pale" ? 0.69 : 0.58)),
    stroke("grain", striae, "ink", 0.31, 0.00062)];
}

export function generateIntegratedArtwork(seed, { coupledPigment = true } = {}) {
  const foundation = developedFoundation(seed);
  const fields = sharedFields(foundation);
  const cells = compartments(seed, foundation, fields);
  const pigment = pigmentLayers(seed, foundation, fields, cells, coupledPigment);
  const geometry = constructions(seed, foundation, fields, cells, pigment.footprint);
  const network = networkLayers(seed, foundation, fields, cells, pigment.tone);
  const grain = deposition(seed, foundation, fields, cells, pigment.tone);
  return {
    seed, foundation, fields, macroFootprint: pigment.footprint,
    topology: { sites: cells.sites, labels: cells.ids, support: cells.support, proximity: cells.proximity,
      paths: cells.paths, junctions: network.junctions, branches: network.branches },
    domains: geometry.domains,
    layers: [...pigment.wash, ...pigment.deposits, ...geometry.layers, ...network.layers,
      ...geometry.repeat, pigment.cap, ...grain, ...geometry.construction],
  };
}
