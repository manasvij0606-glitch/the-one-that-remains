import { contours } from "./artwork-topology.js";
import { broadFoundation, raster, read, settleFoundation } from "./structural-foundation.js";
import { junctionBranches, parentNetwork, planStructures, sitePool, subdivideNetwork } from "./structural-network.js";
import { motifPaths } from "./prototype-model.js";
import { cell, clamp, coordinates, count, distance, frame, grid, mix, neighbours, point, stream } from "./prototype-spatial.js";

const paletteOrder = ["rust", "slate", "ochre", "moss", "clay"];
const layer = (system, type, geometry, color, opacity, width) => ({ system, type, geometry, color, opacity, width });
const fill = (system, shape, color, opacity) => layer(system, "fill", contours(shape), color, opacity);
const stroke = (system, paths, color, opacity, width) => layer(system, "stroke", paths, color, opacity, width);

function diffuse(input, shore, district, labels) {
  // Three bounded exchanges let pigment travel across compatible cells.
  // Construction districts retain an abrupt transition at the same edge
  // that partitions the network. Cellular seams allow slower passage.
  let previous = input;
  for (let pass = 0; pass < 3; pass++) {
    const next = previous.slice();
    for (let i = 0; i < count; i++) {
      if (shore[i] < -0.021) continue;
      let delta = 0;
      for (const j of neighbours(i)) {
        if (shore[j] < -0.021) continue;
        const permeability = district[i] !== district[j] ? 0.06 : labels[i] === labels[j] ? 1 : 0.44;
        delta += permeability * (previous[j] - previous[i]);
      }
      next[i] += 0.185 * delta;
    }
    previous = next;
  }
  return previous;
}

function pigment(base, terrain, parents, fine) {
  const { seed, noise, activity, landscape, shares } = base;
  const { coast, shore, district, geometry } = terrain;
  const colors = Array.from({ length: 5 }, (_, i) => ({
    color: paletteOrder[i], i, order: stream(seed, "pigment precedence", i)(),
  })).sort((a, b) => a.order - b.order);
  const intensity = new Float32Array(count), substrate = [
    fill("formations", coast.map((v) => v + 0.016), "chalk", 0.60),
    fill("formations", coast, "ochre", 0.39),
  ];
  const strata = [], insets = [];
  const concentrations = [];
  for (const { i: id, color, order } of colors) {
    const initial = raster((i, p) => {
      let affinity = 0;
      for (const [j, hill] of landscape.entries()) {
        if (hill.pigment === id) affinity += shares[j][i] * 0.58;
        else if ((hill.pigment + 2) % 5 === id) affinity += shares[j][i] * 0.15;
      }
      const parent = parents.candidates[parents.labels[i]], child = fine.sites[fine.owners[i]];
      const pool = (parent.value - 0.5) * 0.11 + (child?.owner === parent.id && fine.near[i] < 0.027 ? (child.value - 0.5) * 0.064 : 0);
      const p0 = noise(p.x * 7.5, p.y * 8.6, 701 + id);
      const front = noise(p.x * 21, p.y * 23, 709 + id) * 0.112 + noise(p.x * 65, p.y * 62, 717 + id) * 0.052;
      return affinity * 0.57 + p0 * 0.21 + front + pool + activity[i] * 0.12 - mix(0.178, 0.236, order);
    });
    const deposit = diffuse(initial, shore, district, parents.labels);
    concentrations.push({ color, values: deposit });
    const shape = raster((i, p) => Math.min(coast[i], deposit[i] + noise(p.x * 74, p.y * 77, 725 + id) * 0.021));
    strata.push(fill("formations", shape, color, color === "slate" ? 0.80 : 0.73));
    insets.push(fill("formations", shape.map((v, i) => v - 0.074 + Math.min(0.032, activity[i] * 0.043)), color, 0.28));
    if ([0, 1, 3].includes(id)) for (let i = 0; i < count; i++) intensity[i] = Math.max(intensity[i], clamp(shape[i] * 7));
  }
  const worn = raster((i, p) => {
    const seam = Math.exp(-fine.near[i] * 49);
    const g = noise(p.x * 13, p.y * 15, 740) * 0.57 + noise(p.x * 34, p.y * 40, 741) * 0.24;
    return Math.min(coast[i] + 0.001, (g + seam * 0.13 + base.quiet[i] * 0.37 - 0.40) * 0.19);
  });
  const cap = raster((i, p) => Math.min(coast[i],
    (noise(p.x * 23, p.y * 24, 745) + noise(p.x * 63, p.y * 61, 746) * 0.37
      + Math.exp(-fine.near[i] * 130) * 0.33 + Math.max(0, 0.03 - Math.abs(geometry[i])) * 3 - 0.87) * 0.125));
  return { layers: [...substrate, ...strata, ...insets, fill("formations", worn, "pale", 0.58)],
    cap: fill("formations", cap, "paper", 0.69), intensity, worn, concentrations };
}

function geometry(base, terrain, frames, parents) {
  const { noise, seed } = base, { shore, coast, district } = terrain;
  const masses = [], construction = [];
  for (const axis of frames) {
    const { id, origin, angle, length, depth } = axis;
    const random = stream(seed, "architecture ink", id);
    const fragment = raster((i, p) => {
      const q = coordinates(p, origin, angle);
      const weather = noise(p.x * 32, p.y * 36, 750 + id);
      const end = length * 0.47 - Math.abs(q.x);
      const wall = Math.min(end + weather * 0.016, -q.y, q.y + depth * (0.62 + 0.32 * weather));
      return Math.min(wall, coast[i] + 0.009 + weather * 0.008);
    });
    const color = paletteOrder[axis.pigment];
    masses.push(fill("geometry", fragment, color, mix(0.38, 0.64, random())));
    const partials = [];
    const increment = mix(0.020, 0.038, random());
    for (const cross of [false, true]) {
      const reach = cross ? depth * 1.05 : length * 0.61;
      const run = cross ? length * 0.65 : depth * 1.08;
      for (let u = -reach; u <= reach; u += increment) {
        let path = [];
        for (let v = -run; v <= run; v += 0.005) {
          const p = frame(origin, angle, cross ? v : u, cross ? u : v), i = cell(p);
          const visible = i >= 0 && coast[i] > -0.064 && (district[i] === id + 1 || parents.support[i] > 0.32)
            && noise(p.x * 15, p.y * 17, 760 + id) * 0.45 + Math.max(0, shore[i]) > -0.13;
          if (visible) path.push(p);
          else {
            if (path.length > 3) partials.push(path);
            path = [];
          }
        }
        if (path.length > 3) partials.push(path);
      }
    }
    construction.push(stroke("construction", partials, "ink", 0.37, 0.00072));
    if (random() < 0.73) {
      const radius = length * mix(0.46, 0.90, random()), start = random() * Math.PI * 2;
      const sweep = mix(1.2, 3.8, random());
      const arcs = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, j) =>
        Array.from({ length: 75 }, (_, i) => frame(origin, start + sweep * i / 74 + j * 0.067, radius + j * 0.012, 0)));
      construction.push(stroke("construction", arcs, "ink", 0.42, 0.00072));
    }
  }
  return { masses, construction };
}

function cellular(terrain, parents, fine, branches, material) {
  const tiers = [parents.graph, fine.graph].flatMap((graph, tier) => {
    const dark = [], pale = [], faint = [];
    for (const path of graph.paths) {
      const { points, segments } = path, i = segments[Math.floor(segments.length / 2)].sample;
      if (terrain.shore[i] < -0.021 || material.worn[i] > 0.035) faint.push(points);
      else (material.intensity[i] > 0.38 ? pale : dark).push(points);
    }
    return [
      stroke("cellular", dark, "ink", tier ? 0.65 : 0.57, tier ? 0.00086 : 0.00136),
      stroke("cellular", pale, "pale", tier ? 0.81 : 0.84, tier ? 0.00104 : 0.00148),
      stroke("cellular", faint, "moss", 0.48, 0.00069),
    ];
  });
  return [...tiers, stroke("cellular", branches, "ink", 0.46, 0.00078)];
}

function ornaments(base, terrain, parents, fine, material, axes) {
  const { seed, activity, noise, orientation, owner } = base;
  const domains = [], dark = [], light = [];
  const roots = axes.filter((_, i) => i % 2 === 0).map(({ id, origin, angle }) => ({ id: `axis/${id}`, p: origin, angle }));
  for (const hill of base.landscape) {
    if (read(terrain.shore, hill.p) < 0.023 || roots.some(({ p }) => distance(p, hill.p) < 0.13)) continue;
    roots.push({ id: `land/${hill.id}`, p: hill.p, angle: read(orientation, hill.p) });
  }
  for (const root of roots) {
    const r = stream(seed, "repeat domains", root.id), spacing = mix(0.015, 0.034, r());
    const phase = [r(), r()], width = mix(0.13, 0.24, r()), height = mix(0.055, 0.131, r());
    const style = r() < 0.48 ? "quadrant" : "diamond", motifs = [];
    for (let u = -Math.ceil(width / spacing); u <= Math.ceil(width / spacing); u++) {
      for (let v = -Math.ceil(height / spacing); v <= Math.ceil(height / spacing); v++) {
        const x = (u + phase[0]) * spacing, y = (v + phase[1]) * spacing;
        const p = frame(root.p, root.angle, x, y + x * x * 0.94), i = cell(p);
        if (i < 0 || terrain.shore[i] < -0.013) continue;
        const warp = noise(p.x * 11, p.y * 9, 784);
        const near = Math.exp(-fine.near[i] * 82);
        const envelope = 1 - (x / width) ** 2 - (y / height) ** 2;
        const chance = clamp(envelope * 0.64 + activity[i] * 0.40 + warp * 0.42 - near * 0.35);
        const pick = stream(seed, "repeat lattice", root.id, u, v);
        if (envelope < -0.06 || pick() >= chance) continue;
        const center = frame(p, root.angle, spacing * warp * 0.27, (pick() - 0.5) * spacing * 0.32);
        const paths = motifPaths(center, spacing * mix(0.54, 1.06, pick()), root.angle + warp * 0.35, style);
        const target = material.intensity[i] > 0.40 ? light : dark;
        target.push(...(pick() > 0.25 + 0.30 * near ? paths : paths.slice(0, 1)));
        motifs.push({ center, owner: owner[i], parent: parents.labels[i], u, v });
      }
    }
    domains.push({ ...root, spacing, phase, motifs });
  }
  return { domains, layers: [stroke("repeat", dark, "ink", 0.62, 0.00113), stroke("repeat", light, "pale", 0.81, 0.00123)] };
}

function grains(base, terrain, fine, material) {
  const { seed, noise, orientation } = base;
  const bins = { pale: [], ochre: [], moss: [], rust: [], slate: [] }, striae = [];
  const r = stream(seed, "diffused deposit fragments");
  for (let k = 0; k < 12500; k++) {
    const p = { x: r() * 1.5, y: r() }, i = cell(p);
    if (terrain.shore[i] < -0.058) continue;
    const rim = Math.exp(-Math.abs(terrain.shore[i]) * 38), vein = Math.exp(-fine.near[i] * 89);
    const deposit = noise(p.x * 23, p.y * 28, 801) + noise(p.x * 76, p.y * 72, 802) * 0.38;
    const wear = clamp(material.worn[i] * 11);
    if (r() > clamp(rim * 0.31 + vein * 0.24 + deposit * 0.42 + wear * 0.23 - 0.11)) continue;
    const a = orientation[i], color = material.intensity[i] > 0.48 ? "pale" : vein > 0.36 ? "moss" : rim > 0.4 ? "ochre" : "slate";
    const n = 1 + Math.floor(r() ** 1.5 * (1 + rim * 6 + vein * 4));
    for (let j = 0; j < n; j++) {
      const q = frame(p, a, mix(-0.007, 0.018, r()) * j / n, mix(-0.006, 0.006, r()));
      if (read(terrain.shore, q, -1) < -0.061) continue;
      bins[color].push({ ...q, radius: mix(0.00038, 0.00209, r() ** 2) });
    }
    if (k % 5 === 0 && deposit > 0.33 && terrain.shore[i] > 0.011) {
      const end = frame(p, a, mix(0.005, 0.024, r()), 0);
      if (read(terrain.shore, end) > 0) striae.push([p, end]);
    }
  }
  return [...Object.entries(bins).map(([color, dots]) => layer("grain", "dots", dots, color, 0.55)),
    stroke("grain", striae, "rust", 0.33, 0.00071)];
}

export function generateStructuralArtwork(seed, { feedback = true, constraints = true } = {}) {
  const base = broadFoundation(String(seed));
  const initial = settleFoundation(base, [], { paths: [] }, false);
  const sites = sitePool(base, initial.shore);
  const provisional = parentNetwork(base, initial, sites, []);
  const axes = planStructures(base, provisional, initial.shore);
  const active = constraints ? axes : [];
  const terrain = settleFoundation(base, active, feedback ? provisional.graph : { paths: [] }, true);
  const parents = parentNetwork(base, terrain, sites, active);
  const fine = subdivideNetwork(base, terrain, parents);
  const branches = junctionBranches(base, terrain, parents, fine);
  const material = pigment(base, terrain, parents, fine), architecture = geometry(base, terrain, axes, parents);
  const repeats = ornaments(base, terrain, parents, fine, material, axes);
  const layers = [...material.layers, ...architecture.masses, ...cellular(terrain, parents, fine, branches, material),
    ...repeats.layers, material.cap, ...grains(base, terrain, fine, material), ...architecture.construction];
  return { seed, base, terrain, axes, provisional, parents, fine, branches, material, domains: repeats.domains,
    macroFootprint: terrain.coast, layers };
}
