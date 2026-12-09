import { contours } from "./artwork-topology.js";
import { growFormations, terrainFor } from "./hierarchy-formation.js";
import { activityWindows, growTraces, structureAxes } from "./hierarchy-structure.js";
import { raster, read } from "./structural-foundation.js";
import { parentNetwork, sitePool } from "./structural-network.js";
import { motifPaths } from "./prototype-model.js";
import { cell, clamp, coordinates, count, frame, grid, mix, neighbours, stream } from "./prototype-spatial.js";

const pigments = ["rust", "slate", "ochre", "moss", "clay"];
const layer = (system, type, geometry, color, opacity, width) => ({ system, type, geometry, color, opacity, width });
const fill = (system, values, color, opacity) => layer(system, "fill", contours(values), color, opacity);
const stroke = (system, paths, color, opacity, width) => layer(system, "stroke", paths, color, opacity, width);

function roundedDeposit(values, terrain, color, opacity) {
  const geometry = contours(values).map((outline) => {
    const loop = outline.slice(0, -1);
    // Bevel lattice corners at a fraction of one cell. Keep a tighter
    // tolerance along construction registrations to preserve crisp seams.
    return loop.flatMap((p, i) => {
      const before = loop[(i + loop.length - 1) % loop.length], after = loop[(i + 1) % loop.length];
      const sample = cell(p);
      const limit = terrain.district[sample] && Math.abs(terrain.register[sample]) < 0.012 ? 0.0009 : 0.0038;
      return [before, after].map((q) => {
        const blend = Math.min(0.28, limit / Math.max(1e-8, Math.hypot(q.x - p.x, q.y - p.y)));
        return { x: mix(p.x, q.x, blend), y: mix(p.y, q.y, blend) };
      });
    });
  });
  return layer("formations", "fill", geometry, color, opacity);
}

function materialLayers(base, terrain, parents, fine, capacity, version) {
  const refined = version !== "original", final = version === "final";
  const { seed, noise, centres, shares, orientation } = base;
  const { shore, district } = terrain;
  const coast = final ? raster((i, p) => {
    const original = terrain.coast[i];
    if (district[i] || Math.abs(original) > 0.022) return original;
    // Uneven exposure offsets the interpolated edge while preserving which
    // side of the shoreline each sample occupies and keeping passages open.
    const damp = clamp(1 - base.quiet[i] * 3) * clamp(1 - Math.abs(original) / 0.022);
    const cut = damp * (noise(p.x * 16, p.y * 17, 1021) * 0.006
      + noise(p.x * 33, p.y * 36, 1022) * 0.002);
    const room = Math.abs(original) * 0.74;
    return original + clamp(cut, -room, room);
  }) : terrain.coast;
  const moisture = raster((i, p) => clamp(0.35 + 0.51 * noise(p.x * 10, p.y * 10, 941) + capacity[i] * 0.25
    + 0.21 * Math.exp(-fine.near[i] * 56) - base.quiet[i] * 0.43));
  const gathering = raster((i, p) => clamp(0.13 + 0.37 * noise(p.x * 21, p.y * 19, 942)
    + 0.46 * Math.exp(-fine.near[i] * 96) + 0.24 * Math.exp(-Math.abs(shore[i]) * 50)));
  const tone = new Float32Array(count), transport = new Float32Array(count);
  const depositFill = refined ? (values, color, opacity) => roundedDeposit(values, terrain, color, opacity)
    : (values, color, opacity) => fill("formations", values, color, opacity);
  const under = [depositFill(coast.map((v) => v + 0.014), "chalk", 0.68), depositFill(coast, "ochre", 0.29)];
  const fringes = [], strata = [], insets = [];
  const feather = final ? moisture.map((wet, i) => {
    const seam = district[i] && Math.abs(terrain.register[i]) < 0.013;
    return clamp((wet - 0.32) / 0.54) * (seam ? 0.52 : 1);
  }) : null;
  const rank = pigments.map((color, id) => ({ color, id, rank: stream(seed, "strata", id)() })).sort((a, b) => a.rank - b.rank);
  for (const { color, id, rank: order } of rank) {
    const source = raster((i, p) => {
      let contribution = 0;
      for (const [j, c] of centres.entries()) {
        const sheet = c.pigment === id ? 0.32 : (c.pigment + 2) % 5 === id ? 0.10 : 0;
        contribution += shares[j][i] * sheet;
      }
      const coarse = noise(p.x * 7, p.y * 8.9, 946 + id) * 0.23;
      const edges = noise(p.x * 23, p.y * 26, 954 + id) * 0.102 + noise(p.x * 68, p.y * 74, 960 + id) * 0.04;
      const chamber = (parents.candidates[parents.labels[i]].value - 0.5) * 0.06 * (1 - moisture[i]);
      if (!refined) return contribution + coarse + edges + chamber + capacity[i] * 0.086 - mix(0.147, 0.208, order);
      const channel = Math.exp(-fine.nearParent[i] * 42) * (moisture[i] - 0.30);
      if (final) {
        return contribution + coarse * 0.98 + edges * mix(0.98, 0.75, feather[i])
          + chamber * 0.85 + capacity[i] * 0.086 + channel * 0.043 - mix(0.144, 0.204, order);
      }
      return contribution + coarse * 0.89 + edges * 0.68 + chamber * 0.56 + capacity[i] * 0.086
        + channel * (0.062 + 0.026 * (1 - order)) - mix(0.139, 0.196, order);
    });
    let deposit = source;
    for (let step = 0; step < 4; step++) {
      const current = deposit;
      deposit = raster((i) => {
        if (refined) {
          if (shore[i] < -0.015) return current[i];
          let flux = 0;
          for (const j of neighbours(i)) {
            if (shore[j] < -0.015) continue;
            const direction = Math.abs(i - j) === 1 ? 0 : Math.PI / 2;
            const along = 0.25 + 0.375 * (Math.cos(direction - orientation[i]) ** 2 + Math.cos(direction - orientation[j]) ** 2);
            const wet = Math.min(moisture[i], moisture[j]);
            const permeability = district[i] !== district[j] ? mix(0.17, 0.69, wet)
              : parents.labels[i] !== parents.labels[j] ? mix(0.53, 0.99, wet) : 1;
            const flow = final ? 0.042 + 0.235 * wet ** 1.4 : 0.12 + 0.14 * wet;
            flux += (current[j] - current[i]) * along * permeability * flow;
          }
          return current[i] + flux;
        }
        if (shore[i] < -0.016 || moisture[i] < 0.19) return current[i];
        let flux = 0;
        for (const j of neighbours(i)) {
          if (shore[j] < -0.020) continue;
          const direction = Math.abs(i - j) === 1 ? 0 : Math.PI / 2;
          const alignment = 0.20 + 0.80 * Math.cos(direction - orientation[i]) ** 2;
          const barrier = district[i] !== district[j] ? 0.085 : parents.labels[j] !== parents.labels[i] ? mix(0.23, 0.88, moisture[i]) : 1;
          flux += (current[j] - current[i]) * alignment * barrier;
        }
        return current[i] + flux * moisture[i] * 0.22;
      });
    }
    const shape = raster((i, p) => {
      const pressure = (gathering[i] - 0.43) * moisture[i] * 0.17;
      const edgeDetail = final ? mix(0.032, 0.020, feather[i]) : refined ? 0.021 : 0.038;
      const deposits = deposit[i] + pressure + noise(p.x * 46, p.y * 57, 968 + id) * edgeDetail;
      transport[i] += Math.max(0, deposit[i] - source[i]) * 1.4;
      if (id === 0 || id === 1 || id === 3) tone[i] = Math.max(tone[i], clamp(deposits * 7));
      return deposits;
    });
    const core = shape.map((v, i) => Math.min(coast[i], v));
    if (refined) {
      // Increase the width of the outer deposit where wet material can
      // cross a division, and let saturated cores concentrate at ridges.
      for (const distance of final ? [0.038] : [0.048, 0.022]) {
        fringes.push(depositFill(shape.map((v, i) =>
          Math.min(coast[i], v + distance * (final ? feather[i] : 0.20 + moisture[i] ** 2 * 1.28))),
        color, final ? 0.18 : distance > 0.04 ? 0.11 : 0.17));
      }
      strata.push(depositFill(core, color, final ? (id === 1 ? 0.78 : 0.70) : (id === 1 ? 0.61 : 0.55)));
      insets.push(depositFill(shape.map((v, i) =>
        Math.min(coast[i], v - (final ? 0.062 : 0.052) + gathering[i] * 0.039)), color, final ? 0.35 : 0.39));
    } else {
      strata.push(fill("formations", core, color, id === 1 ? 0.81 : 0.73));
      insets.push(fill("formations", core.map((v, i) => v - 0.082 + gathering[i] * 0.045), color, 0.27));
    }
  }
  const wear = raster((i, p) => {
    const grain = noise(p.x * 18, p.y * 21, 978) * 0.14 + noise(p.x * 59, p.y * 65, 979) * 0.057;
    return Math.min(coast[i], grain * (refined ? 0.80 : 1) + base.quiet[i] * 0.23
      + (gathering[i] - 0.28) * (1 - moisture[i]) * 0.11 - 0.092);
  });
  return { front: [...under, ...fringes, ...strata, ...insets], coast, wear, tone, transport, moisture, gathering,
    cover: depositFill(wear, "pale", final ? 0.60 : refined ? 0.52 : 0.68) };
}

function constructedLayers(base, terrain, axes, capacity, fine, material, refined) {
  const mass = [], paths = [];
  for (const a of axes) {
    const r = stream(base.seed, "constructed traces", a.id);
    const c = pigments[a.pigment];
    const shapes = raster((i, p) => {
      if (terrain.district[i] !== a.id + 1) return -0.006;
      const weather = base.noise(p.x * 24, p.y * 27, 991 + a.id);
      return Math.min(terrain.coast[i], terrain.register[i] + weather * 0.020);
    });
    mass.push(fill("geometry", shapes, c, mix(0.31, 0.60, r()) * (refined ? 0.77 : 1)));
    const eligible = (p) => {
      const i = cell(p);
      if (refined && i >= 0 && terrain.district[i] !== a.id + 1 && material.wear[i] > 0.012
        && fine.near[i] > 0.015 && capacity[i] < 0.49) return false;
      return i >= 0 && terrain.shore[i] > -0.063
        && (terrain.district[i] === a.id + 1 || capacity[i] + base.noise(p.x * 21, p.y * 21, 998 + a.id) * 0.28 > 0.33);
    };
    const draw = [];
    function partial(length, at) {
      const n = Math.ceil(length / 0.006);
      let path = [];
      for (let i = 0; i <= n; i++) {
        const p = at(i / n);
        if (eligible(p)) path.push(p);
        else {
          if (path.length > 3) draw.push(path);
          path = [];
        }
      }
      if (path.length > 3) draw.push(path);
    }
    if (a.kind === "arc") {
      for (const offset of [-0.014, 0, 0.021]) partial(a.length * 1.3,
        (t) => frame(a.origin, a.angle + mix(-2.25, 0.83, t), a.length * 0.44 + offset, 0));
    } else {
      const step = mix(0.019, 0.038, r());
      for (const offset of [0, -step, step, -2 * step]) partial(a.length, (t) =>
        frame(a.origin, a.angle, (t - 0.5) * a.length * 1.10, offset));
      for (let u = -0.44; u < 0.47; u += step / a.length) {
        partial(a.depth * 2.2, (t) => frame(a.origin, a.angle, a.length * u, (t - 0.50) * a.depth * 2.2));
      }
    }
    paths.push(stroke("construction", draw, "ink", refined ? 0.37 : 0.43, 0.00077));
  }
  return { mass, paths };
}

function networkLayers(parents, fine, tone, capacity) {
  const light = [], dark = [], traces = [[], []], paleTraces = [];
  for (const path of parents.graph.paths) {
    const i = path.segments[Math.floor(path.segments.length / 2)].sample;
    if (capacity[i] < 0.21) continue;
    (tone[i] > 0.40 ? light : dark).push(path.points);
  }
  for (const path of fine.paths) {
    const i = cell(path.points[Math.floor(path.points.length / 2)]);
    (tone[i] > 0.38 ? paleTraces : traces[path.depth]).push(path.points);
  }
  return [stroke("cellular", dark, "ink", 0.63, 0.00137), stroke("cellular", light, "pale", 0.83, 0.00137),
    stroke("cellular", traces[0], "ink", 0.63, 0.00094), stroke("cellular", traces[1], "moss", 0.55, 0.00066),
    stroke("cellular", paleTraces, "pale", 0.80, 0.00094)];
}

function registeredNetwork(parents, fine, terrain, material, capacity, final) {
  const groups = new Map();
  function register(points, depth) {
    let run = [], group;
    function end() {
      if (group && run.length > 1) group.geometry.push(run);
    }
    for (let k = 1; k < points.length; k++) {
      const a = points[k - 1], b = points[k];
      const i = cell({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 });
      const rim = final ? -0.026 : -0.013;
      if (i < 0 || terrain.shore[i] < rim || capacity[i] < (final ? 0.20 : 0.23)) {
        end();
        run = [];
        continue;
      }
      const boundary = clamp((terrain.shore[i] - rim) / (final ? 0.050 : 0.046));
      const cover = clamp(material.wear[i] * 24), wash = material.moisture[i] * 0.35;
      const registration = final && terrain.district[i] ? 0.13 : 0;
      const legibility = boundary * clamp(final
        ? 0.16 + capacity[i] * 1.72 - cover * 0.31 - wash * 0.60 + registration
        : capacity[i] * 1.66 - cover * 0.50 - wash);
      const taper = depth === 2 && k > points.length * 0.72 ? 0.73 : 1;
      const weight = Math.round(5 * legibility * taper);
      const color = material.tone[i] > (final ? 0.41 : 0.47) ? "pale" : depth === 2 ? "moss" : "ink";
      const key = `${color}/${depth}/${weight}`;
      if (!weight) {
        end();
        run = [];
        continue;
      }
      if (!groups.has(key)) {
        const width = (final ? [0.00137, 0.00098, 0.00073] : [0.00128, 0.00098, 0.00073])[depth]
          * (0.77 + 0.046 * weight);
        const opacity = (color === "pale" ? 0.19 : 0.12) + (final && color === "pale" ? 0.129 : 0.118) * weight;
        groups.set(key, stroke("cellular", [], color, opacity, width));
      }
      const next = groups.get(key);
      if (next !== group || !run.length) {
        end();
        group = next;
        run = [a];
      }
      run.push(b);
    }
    end();
  }
  for (const path of parents.graph.paths) register(path.points, 0);
  for (const path of fine.paths) register(path.points, path.depth + 1);
  return [...groups.values()];
}

function repeatLayers(base, axes, terrain, fine, capacity, tone) {
  const dark = [], light = [], domains = [];
  const entries = base.centres.slice(0, 3).map((c, i) => ({ origin: c.p, angle: c.angle, id: `formation/${i}` }));
  for (const a of axes.filter((a) => a.kind === "span")) entries.push({ ...a, id: `span/${a.id}` });
  for (const { id, angle, origin } of entries) {
    const r = stream(base.seed, "motif band", id);
    const step = mix(0.016, 0.033, r()), phase = [r(), r()], style = r() > 0.53 ? "quadrant" : "diamond";
    const length = mix(0.15, 0.26, r()), width = mix(0.061, 0.12, r()), motifs = [];
    for (let u = -Math.ceil(length / step); u <= Math.ceil(length / step); u++) for (let v = -Math.ceil(width / step); v <= Math.ceil(width / step); v++) {
      const x = (u + phase[0]) * step, y = (v + phase[1]) * step;
      const p = frame(origin, angle, x, y + x * x * 0.64), i = cell(p);
      if (i < 0 || terrain.shore[i] < 0.008) continue;
      const region = 1 - (x / length) ** 2 - (y / width) ** 2;
      const warp = base.noise(p.x * 13, p.y * 11, 1034);
      const trace = Math.exp(-fine.near[i] * 93);
      const random = stream(base.seed, id, u, v);
      if (region < 0 || random() > clamp(region * 0.69 + capacity[i] * 0.59 + warp * 0.40 - trace * 0.37)) continue;
      const scale = mix(0.65, 1.17, random());
      const q = frame(p, angle, step * warp * 0.25, step * mix(-0.13, 0.13, random()));
      const glyph = motifPaths(q, step * scale, angle + warp * 0.29, style);
      (tone[i] > 0.41 ? light : dark).push(...(trace < 0.62 ? glyph : glyph.slice(0, 1)));
      motifs.push({ p: q, u, v, owner: base.owner[i] });
    }
    domains.push({ id, origin, angle, step, phase, motifs });
  }
  return { domains, layers: [stroke("repeat", dark, "ink", 0.61, 0.00113), stroke("repeat", light, "pale", 0.76, 0.00123)] };
}

function depositedGrain(base, terrain, material) {
  const groups = { pale: [], slate: [], ochre: [], rust: [] }, runs = [];
  const r = stream(base.seed, "accumulating grains");
  for (let j = 0; j < 11400; j++) {
    const p = { x: r() * 1.5, y: r() }, i = cell(p);
    if (terrain.shore[i] < -0.039) continue;
    const edge = Math.exp(-Math.abs(terrain.shore[i]) * 54);
    const gain = clamp(material.transport[i] * 9 + material.gathering[i] * 0.49 + edge * 0.17 - material.moisture[i] * 0.20);
    if (r() > gain * 0.65 || gain < 0.19) continue;
    const angle = base.orientation[i];
    const color = material.tone[i] > 0.53 ? "pale" : gain > 0.39 ? "rust" : edge > 0.50 ? "ochre" : "slate";
    for (let k = 0, n = 1 + Math.floor(r() ** 1.8 * (2 + gain * 8)); k < n; k++) {
      const q = frame(p, angle, mix(-0.004, 0.015, r()) * k / n, mix(-0.0045, 0.0045, r()));
      if (read(terrain.shore, q, -1) >= -0.043) groups[color].push({ ...q, radius: mix(0.00039, 0.0021, r() ** 2.4) });
    }
    if (j % 7 === 0 && material.moisture[i] > 0.48 && terrain.shore[i] > 0.019) {
      const end = frame(p, angle, mix(0.006, 0.021, r()), 0);
      if (read(terrain.shore, end) > 0) runs.push([p, end]);
    }
  }
  return [...Object.entries(groups).map(([color, dots]) => layer("grain", "dots", dots, color, 0.58)),
    stroke("grain", runs, "moss", 0.37, 0.00068)];
}

export function generateHierarchyArtwork(seed, { coupling = true, refined = false, version = refined ? "refined" : "original" } = {}) {
  if (!["original", "refined", "final"].includes(version)) throw new RangeError(`Unknown Hierarchy version: ${version}`);
  const previousRefinement = version === "refined", final = version === "final";
  const connectedTraces = previousRefinement || final;
  const base = growFormations(String(seed)), initial = terrainFor(base);
  const sites = sitePool(base, initial.shore);
  const provisional = parentNetwork(base, initial, sites, []);
  const axes = structureAxes(base, initial, provisional.graph);
  // One feedback step is enough to test actual geometric changes. Reuse
  // the parent site pool when rebuilding on the revised formation.
  const terrain = coupling ? terrainFor(base, axes, provisional.graph.paths, { refined: previousRefinement })
    : previousRefinement ? terrainFor(base, [], [], { refined: true }) : initial;
  const parents = parentNetwork(base, terrain, sites, coupling ? axes : []);
  const fine = growTraces(base, terrain, parents, axes, undefined, { refined: connectedTraces });
  const capacity = activityWindows(base, terrain, parents, fine);
  const material = materialLayers(base, terrain, parents, fine, capacity, version);
  const constructed = constructedLayers(base, terrain, axes, capacity, fine, material, previousRefinement);
  const repeats = repeatLayers(base, axes, terrain, fine, capacity, material.tone);
  const network = connectedTraces ? registeredNetwork(parents, fine, terrain, material, capacity, final)
    : networkLayers(parents, fine, material.tone, capacity);
  const layers = [...material.front, ...constructed.mass, ...network,
    ...repeats.layers, material.cover, ...depositedGrain(base, terrain, material), ...constructed.paths];
  return { seed, base, terrain, axes, provisional, parents, fine, material, domains: repeats.domains, layers, macroFootprint: material.coast };
}
