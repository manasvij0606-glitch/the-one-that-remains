import { contours } from "./artwork-topology.js";
import { developFronts, resistanceFlow, settledEdge } from "./formation-integration-fields.js";
import { growRelays, pathField, selectiveGraph, sharedAxes, traceVisibility } from "./formation-integration-structure.js";
import { localResolution, resolveRidges, resolveShore } from "./formation-resolution.js";
import { terrainFor } from "./hierarchy-formation.js";
import { activityWindows, growTraces } from "./hierarchy-structure.js";
import { motifPaths } from "./prototype-model.js";
import { raster, read } from "./structural-foundation.js";
import { parentNetwork, sitePool } from "./structural-network.js";
import { cell, clamp, coordinates, distance, frame, lerp, mix, stream } from "./prototype-spatial.js";

const pigments = ["rust", "slate", "ochre", "moss", "clay"];
const layer = (system, type, geometry, color, opacity, width) => ({ system, type, geometry, color, opacity, width });
const fill = (system, field, color, opacity) => layer(system, "fill", contours(field), color, opacity);
const stroke = (system, paths, color, opacity, width) => layer(system, "stroke", paths, color, opacity, width);

function pigmentLayers(base, terrain, parents, flow, traces, spatial) {
  const { coast, shore } = terrain;
  const { seed, noise, shares, centres, owner, quiet } = base;
  const tone = raster(() => 0);
  const stain = raster((i) => Math.max(0, flow.transfer[i]) * 2.9 + Math.exp(-traces[i] * 66) * flow.moisture[i] * 0.072);
  const substrate = [fill("formations", coast.map((v) => v + 0.012), "chalk", 0.60), fill("formations", coast, "ochre", 0.31)];
  if (spatial) for (const [i, coat] of substrate.entries()) coat.geometry = resolveShore(coat.geometry, spatial, i ? 0 : -0.012);
  const colourLayers = [], late = [];
  const order = pigments.map((c, id) => ({ c, id, weight: stream(seed, "material order", id)() })).sort((a, b) => a.weight - b.weight);
  for (const { c, id, weight } of order) {
    const material = raster((i, p) => {
      let stock = 0;
      for (const [j, centre] of centres.entries()) {
        if (centre.pigment === id) stock += shares[j][i] * (owner[i] === j ? 0.33 : 0.26);
        if ((centre.pigment + 2) % 5 === id) stock += shares[j][i] * 0.111;
      }
      const chamber = (parents.candidates[parents.labels[i]].value - 0.5) * 0.06 * (1 - flow.moisture[i]);
      const wear = Math.exp(-traces[i] * 85) * quiet[i] * 0.10;
      const wide = noise(p.x * 6.4, p.y * 7.1, 1312 + id) * 0.23;
      const fragments = noise(p.x * 25, p.y * 24, 1320 + id) * 0.09 + noise(p.x * 65, p.y * 68, 1328 + id) * 0.049;
      return stock + wide + fragments + chamber + flow.retained[i] * 0.13 + stain[i] * 0.71 - wear - mix(0.162, 0.213, weight);
    });
    const shape = material.map((v, i) => Math.min(v, coast[i]));
    const deposit = fill("formations", shape, c, c === "slate" ? 0.83 : 0.73);
    if (spatial) deposit.geometry = resolveShore(deposit.geometry, spatial, 0);
    colourLayers.push(deposit);
    late.push(fill("formations", shape.map((v, i) => v - 0.099 + stain[i] * 0.53), c, 0.32));
    if (id < 2 || id === 3) for (let i = 0; i < tone.length; i++) tone[i] = Math.max(tone[i], clamp(shape[i] * 7));
  }
  const exposed = raster((i, p) => {
    const flake = noise(p.x * 22, p.y * 24, 1341) * 0.088 + noise(p.x * 67, p.y * 63, 1345) * 0.041;
    const depleted = Math.max(0, -flow.transfer[i]) * 1.7 + quiet[i] * 0.23;
    return Math.min(coast[i], flake + depleted + Math.exp(-Math.abs(shore[i]) * 39) * 0.037 - 0.079);
  });
  return { deposits: [...substrate, ...colourLayers, ...late], veil: fill("formations", exposed, "pale", 0.67), tone, stain };
}

function geometryLayers(base, terrain, axes, relays, activity) {
  const shapes = [], paths = [];
  const guide = pathField(relays);
  for (const a of axes) {
    const r = stream(base.seed, "shared construction ink", a.id);
    const intensity = mix(0.40, 0.70, r());
    shapes.push(fill("geometry", raster((i, p) => {
      if (terrain.district[i] !== a.id + 1) return -0.011;
      const q = coordinates(p, a.origin, a.angle);
      const worn = base.noise(p.x * 27, p.y * 28, 1364 + a.id);
      const breakAt = Math.abs(q.x) > a.length * 0.33 ? 0.019 * worn : 0.006 * worn;
      return Math.min(terrain.coast[i], terrain.register[i] + breakAt + Math.exp(-guide[i] * 45) * 0.008);
    }), pigments[a.pigment], intensity));
    const lines = [];
    function observe(samples, coords) {
      let run = [];
      for (let k = 0; k <= samples; k++) {
        const p = coords(k / samples), i = cell(p);
        const window = i >= 0 && (terrain.district[i] === a.id + 1 || guide[i] < 0.043 || activity[i] > 0.44)
          && terrain.shore[i] > -0.064 && base.quiet[i] < 0.51;
        if (window) run.push(p);
        else { if (run.length > 4) lines.push(run); run = []; }
      }
      if (run.length > 4) lines.push(run);
    }
    if (a.kind === "arc") {
      for (const offset of [-0.012, 0, 0.016]) observe(72, (t) =>
        frame(a.origin, a.angle + mix(-2.28, 0.95, t), a.length * 0.44 + offset, 0));
    } else {
      const step = mix(0.017, 0.033, r());
      for (const v of [-step, 0, step, step * 2]) observe(66, (t) => frame(a.origin, a.angle, (t - 0.5) * a.length * 1.34, v));
      for (let u = -a.length * 0.48; u <= a.length * 0.48; u += step) {
        const signed = u > a.length * 0.06 ? a.step : 1;
        observe(25, (t) => frame(a.origin, a.angle, u, (t - 0.58) * a.depth * (1.4 + signed)));
      }
    }
    paths.push(stroke("construction", lines, "ink", a.kind === "span" ? 0.46 : 0.39, 0.00076));
  }
  return { shapes, paths };
}

function networks(base, graph, relays, fine, tone, flow) {
  const light = [], dark = [], haze = [];
  for (const { points } of [...graph.paths, ...relays]) {
    const i = cell(points[Math.floor(points.length / 2)]);
    if (i < 0 || points.length < 3) continue;
    (tone[i] > 0.39 ? light : dark).push(points);
  }
  const small = [], pale = [];
  for (const path of fine.paths) {
    const { runs, faint } = traceVisibility(path, base, flow);
    const i = cell(path.points[0]);
    (tone[i] > 0.47 ? pale : small).push(...runs);
    haze.push(...faint);
  }
  return [stroke("cellular", dark, "ink", 0.60, 0.00146), stroke("cellular", light, "pale", 0.84, 0.00131),
    stroke("cellular", small, "ink", 0.58, 0.00082), stroke("cellular", pale, "pale", 0.74, 0.00081),
    stroke("cellular", haze, "moss", 0.29, 0.00055)];
}

function repeatedRuns(base, terrain, relays, axes, flow, tone, spatial) {
  const domains = [], dark = [], light = [];
  const placed = [];
  const sorted = relays.filter((run) => run.target).sort((a, b) => b.points.length - a.points.length);
  const guides = [];
  for (const run of sorted) {
    if (guides.length >= 5) break;
    if (guides.some((guide) => distance(guide.points[0], run.points[0]) < 0.145)) continue;
    guides.push(run);
  }
  for (const a of axes.filter((axis) => axis.kind === "span")) {
    if (guides.length >= 6) break;
    if (guides.some((guide) => distance(guide.points[0], a.origin) < 0.145)) continue;
    guides.push({ id: "span/" + a.id, points: [frame(a.origin, a.angle, -a.length * 0.52, 0), frame(a.origin, a.angle, a.length * 0.58, 0)] });
  }
  for (const { id, points } of guides) {
    const r = stream(base.seed, "connected repeats", id), step = mix(0.015, 0.028, r()), phase = r(), motifs = [];
    const width = mix(0.026, 0.067, r()), style = r() < 0.51 ? "diamond" : "quadrant";
    let cursor = step * phase, traveled = 0, col = 0;
    for (let j = 1; j < points.length; j++) {
      const a = points[j - 1], b = points[j], length = distance(a, b);
      if (length < 1e-7) continue;
      const tail = spatial ? points[Math.max(0, j - 3)] : a;
      const head = spatial ? points[Math.min(points.length - 1, j + 2)] : b;
      const heading = Math.atan2(head.y - tail.y, head.x - tail.x);
      while (cursor <= traveled + length) {
        const q = lerp(a, b, (cursor - traveled) / length);
        for (let row = -Math.ceil(width / step); row <= Math.ceil(width / step); row++) {
          const p = frame(q, heading, 0, row * step), i = cell(p);
          const localSurface = spatial?.sample(p);
          if (i < 0 || (localSurface?.shore ?? terrain.shore[i]) < -0.011) continue;
          const jitter = base.noise(p.x * 15, p.y * 16, 1381);
          const preference = clamp(0.78 - Math.abs(row * step / width) * 0.58 + jitter * 0.4
            - base.quiet[i] * 0.69 - flow.moisture[i] * 0.12);
          const local = stream(base.seed, "motif occurrence", id, col, row);
          if (local() > preference) continue;
          const center = frame(p, heading, 0.15 * step * jitter, (local() - 0.5) * step * 0.19);
          if (spatial && placed.some(({ p, gap }) => distance(p, center) < Math.min(gap, step) * 0.62)) continue;
          if (spatial) placed.push({ p: center, gap: step });
          const glyph = motifPaths(center, step * mix(0.53, 1.17, local()), heading + jitter * 0.25, style);
          (tone[i] > 0.42 ? light : dark).push(...(local() > (localSurface?.tier === 4 ? 0.57 - localSurface.hold * 0.55 : 0.34)
            ? glyph : glyph.slice(0, 1)));
          motifs.push({ center, owner: base.owner[i], phaseIndex: col, row });
        }
        col++;
        cursor += step;
      }
      traveled += length;
    }
    domains.push({ id, phase, step, motifs });
  }
  return { domains, layers: [stroke("repeat", dark, "ink", 0.60, 0.00113), stroke("repeat", light, "pale", 0.82, 0.00123)] };
}

function debris(base, terrain, flow, pigment, spatial) {
  const r = stream(base.seed, "material fragments");
  const dark = [], light = [], stripes = [];
  for (let attempt = 0; attempt < 9000; attempt++) {
    const p = { x: r() * 1.5, y: r() }, i = cell(p);
    const edge = terrain.shore[i];
    if (edge < -0.039) continue;
    const deposit = clamp(pigment.stain[i] * 5 + Math.max(0, flow.transfer[i]) * 4
      + Math.exp(-Math.abs(edge) * 51) * base.quiet[i] * 0.42);
    const local = spatial?.sample(p);
    if (r() > deposit * 0.67 * (local ? (local.tier >= 2 ? 0.43 + local.hold : 0.16) : 1)) continue;
    const a = base.orientation[i], n = 1 + Math.floor(deposit * r() * 7);
    const group = pigment.tone[i] > 0.41 ? light : dark;
    for (let j = 0; j < n; j++) {
      const q = frame(p, a, mix(-0.008, 0.014, r()), mix(-0.003, 0.003, r()));
      if ((spatial?.sample(q).shore ?? read(terrain.shore, q, -1)) > -0.045) group.push({ ...q, radius: mix(0.00040, 0.00201, r() ** 2.3) });
    }
    if (attempt % 7 === 0 && edge > 0 && flow.moisture[i] > 0.46) {
      const q = frame(p, a, mix(0.006, 0.021, r()), 0);
      if (read(terrain.shore, q, -1) > -0.009) stripes.push([p, q]);
    }
  }
  return [layer("grain", "dots", dark, "moss", 0.56), layer("grain", "dots", light, "pale", 0.61),
    stroke("grain", stripes, "rust", 0.36, 0.00069)];
}

export function generateFormationIntegration(seed, { coupling = true, adaptive = false, profile = false } = {}) {
  const timing = profile ? {} : null;
  let started = profile ? performance.now() : 0;
  const lap = (name) => {
    if (!timing) return;
    const now = performance.now();
    timing[name] = now - started;
    started = now;
  };
  const base = developFronts(String(seed), { adaptive });
  const initial = terrainFor(base), sites = sitePool(base, initial.shore);
  lap("formation");
  const provisional = parentNetwork(base, initial, sites, []);
  const scaffold = growRelays(base, initial, selectiveGraph(base, initial, provisional.graph));
  const axes = sharedAxes(base, initial, provisional.graph, scaffold);
  const shaped = coupling ? terrainFor(base, axes, [...provisional.graph.paths, ...scaffold]) : initial;
  const flow = resistanceFlow(base, shaped, [...provisional.graph.paths, ...scaffold], provisional);
  const terrain = coupling ? settledEdge(base, shaped, flow) : initial;
  const parents = parentNetwork(base, terrain, sites, coupling ? axes : []);
  let graph = selectiveGraph(base, terrain, parents.graph);
  lap("graph and transport");
  const spatial = adaptive ? localResolution(base, terrain, flow, [...graph.paths, ...scaffold]) : undefined;
  if (spatial) graph = resolveRidges(graph, terrain, spatial);
  const relays = growRelays(base, terrain, graph, coupling ? flow : null);
  const fine = growTraces(base, terrain, { ...parents, graph }, axes, spatial);
  const activity = activityWindows(base, terrain, parents, fine);
  lap("adaptive fields and growth");
  const pigment = pigmentLayers(base, terrain, parents, flow, pathField([...relays, ...fine.paths]), spatial);
  const geometry = geometryLayers(base, terrain, axes, relays, activity);
  const repeat = repeatedRuns(base, terrain, relays, axes, flow, pigment.tone, spatial);
  const layers = [...pigment.deposits, ...geometry.shapes, ...networks(base, graph, relays, fine, pigment.tone, flow),
    ...repeat.layers, pigment.veil, ...debris(base, terrain, flow, pigment, spatial), ...geometry.paths];
  lap("layer geometry");
  return { seed, base, axes, shaped, terrain, provisional, parents, graph, scaffold, relays, fine,
    flow, domains: repeat.domains, layers, macroFootprint: terrain.coast,
    ...(spatial ? { spatial } : {}), ...(timing ? { timing } : {}) };
}
