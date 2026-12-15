import { cell, clamp, count, distance, footprint, frame, grid, inside, lerp, mix, neighbours, point, polygonAt,
  generatePatchwork, stream } from "./prototype-spatial.js";
import { motifPaths, phaseAt } from "./prototype-model.js";
import { sequential, weightedRidges } from "./prototype-network.js";
import { buildSpatial, domainRelations, planDomains } from "./engine-domains.js";
import { createElement, createScene } from "./engine-scene.js";

export const engineVersion = 1;

const familyParameters = {
  repeat: { spacing: [0.014, 0.085], density: [0.05, 1] },
  cellular: { divisionBudget: [3, 55], ridgeLength: [0.4, 9] },
};

export function phaseOf(domain, p) {
  return phaseAt({
    frameOrigin: domain.frame.origin, frameAngle: domain.frame.angle,
    spacing: domain.parameters.spacing, phaseU: domain.frame.phase[0], phaseV: domain.frame.phase[1],
  }, p);
}

function generateRepeat(domain, spatial) {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const i of domain.support.cells) {
    const { u, v } = phaseOf(domain, point(i));
    u0 = Math.min(u0, u); v0 = Math.min(v0, v);
    u1 = Math.max(u1, u); v1 = Math.max(v1, v);
  }
  const motifStyle = stream(domain.seedKey, "motif style")() < 0.45 ? "quadrant" : "diamond";
  const { origin, angle, phase } = domain.frame, { spacing, density } = domain.parameters;
  const motifs = [];
  for (let u = Math.floor(u0) - 1; u <= u1 + 1; u++) for (let v = Math.floor(v0) - 1; v <= v1 + 1; v++) {
    const center = frame(origin, angle, (u + 0.5 - phase[0]) * spacing, (v + 0.5 - phase[1]) * spacing);
    const i = cell(center);
    if (i < 0 || (!domain.support.mask[i] && ![...neighbours(i)].some((j) => domain.support.mask[j]))) continue;
    const activity = spatial.fields.activity[i];
    if (stream(domain.seedKey, "repeat cell", u, v)() > density * mix(0.65, 1, activity)) continue;
    motifs.push({ id: `${domain.id}/motif/${u}/${v}`, u, v, center, paths: motifPaths(center, spacing, angle, motifStyle) });
  }
  return { motifs, paths: motifs.flatMap((motif) => motif.paths) };
}

const generators = {
  repeat: generateRepeat,
  cellular: (domain, spatial, variant) => {
    const network = variant === "ridge"
      ? weightedRidges(domain.seedKey, domain.support, spatial.fields, domain.parameters.ridgeLength)
      : sequential(domain.seedKey, domain.support, spatial.fields, true, domain.parameters.divisionBudget);
    return { network, paths: network.paths.map((path) => path.points) };
  },
};

function compile(domain, spatial, variant) {
  const generate = generators[domain.family];
  if (!Object.hasOwn(generators, domain.family)) throw new RangeError(`Unknown family ${domain.family}`);
  return { ...domain, variant, output: generate(domain, spatial, variant) };
}

function formationElement(patch, layer) {
  const gray = Math.round(139 + patch.tone * 76 + (patch.kind === "organic" ? 10 : 0));
  return createElement({ id: `formation/${patch.id}`, layer, role: "formation", primitive: "fill", geometry: patch.polygon,
    appearance: { gray } });
}

function domainElement(domain, layer) {
  const cellular = domain.family === "cellular", outside = domain.supportSpec.mode === "exposed";
  return createElement({ id: `trace/${domain.id}`, domainId: domain.id, layer, role: "trace", primitive: "stroke",
    support: domain.support.mask, geometry: domain.output.paths,
    appearance: { gray: cellular ? 53 : outside ? 116 : 80, width: cellular ? 0.00145 : 0.0011 },
    state: { opacity: outside ? 0.68 : 0.89 } });
}

function constructions(patchwork, domains, firstLayer) {
  if (!domains.size) return [];
  const anchors = [...domains.values()].filter((d) => d.support.seam.length).slice(0, 2);
  return anchors.map((domain, i) => {
    const { origin, angle } = domain.frame;
    const half = domain.supportSpec.extent.length * 0.73;
    const paths = [[frame(origin, angle, -half, 0), frame(origin, angle, half, 0)]];
    const guide = patchwork.guides.find((g) => g.op === "split" && domain.supportSpec.ids.includes(g.parent));
    if (guide) paths.push(guide.points);
    const arc = Array.from({ length: 28 }, (_, j) => {
      const t = mix(-1.6, 0.42, j / 27), radius = half * 0.66;
      return frame(origin, angle, Math.cos(t) * radius, Math.sin(t) * radius);
    });
    paths.push(arc);
    return createElement({ id: `construction/${domain.id}`, layer: firstLayer + i, primitive: "stroke", geometry: paths,
      role: "construction", appearance: { gray: 66, width: 0.00085 }, state: { opacity: 0.7 } });
  });
}

function coverElement(seed, domains, spatial, layer) {
  const target = [...domains.values()].find((d) => d.role === "seam-repeat")
    ?? [...domains.values()].find((d) => d.family === "repeat" && d.supportSpec.mode !== "exposed");
  if (!target) return null;
  const random = stream(seed, "engine proof cover", target.id);
  let best;
  for (let i = 0; i < 36; i++) {
    const k = target.support.cells[Math.floor(random() * target.support.cells.length)];
    const center = point(k);
    const angle = target.frame.angle + (random() < 0.42 ? 0 : Math.PI / 2) + mix(-0.15, 0.15, random());
    const polygon = polygonAt(center, mix(0.11, 0.23, random()), mix(0.055, 0.11, random()),
      angle, random, random() < 0.32 ? "organic" : "cut");
    const cells = footprint(polygon);
    const covered = cells.filter((j) => target.support.mask[j]).length;
    const overFormation = cells.filter((j) => spatial.fields.occupied[j]).length;
    const share = covered / target.support.cells.length;
    if (covered < 34 || share > 0.44 || overFormation < cells.length * 0.49) continue;
    const score = 1 - Math.abs(share - 0.23) + 0.11 * random();
    if (score > (best?.score ?? -Infinity)) best = { polygon, score };
  }
  return best && createElement({ id: `cover/${target.id}`, role: "cover", layer, primitive: "fill", geometry: best.polygon,
    appearance: { gray: 226 } });
}

export function generateEngine(seed, planner = planDomains) {
  const key = String(seed);
  const patchwork = generatePatchwork(key);
  const spatial = buildSpatial(patchwork);
  const plan = planner(key, patchwork, spatial);
  const domains = new Map([...plan].map(([id, domain]) => {
    if (id !== domain.id) throw new RangeError(`Domain ID does not match registry key ${id}`);
    return [id, compile(domain, spatial, domain.variant ?? "sequential")];
  }));
  const elements = patchwork.patches.map(formationElement);
  for (const domain of domains.values()) elements.push(domainElement(domain, elements.length));
  elements.push(...constructions(patchwork, domains, elements.length));
  const cover = coverElement(key, domains, spatial, elements.length);
  if (cover) elements.push(cover);
  const scene = createScene(key, elements);
  return {
    version: engineVersion, seed: key, patchwork, spatial, domains, scene,
    relationships: [...spatial.overlaps.values(), ...domainRelations(domains)],
  };
}

export function updateDomain(engine, id, changes = {}, variant) {
  const previous = engine.domains.get(id);
  if (!previous) throw new RangeError(`Unknown domain ${id}`);
  variant ??= previous.variant;
  if (variant !== "sequential" && (variant !== "ridge" || previous.family !== "cellular")) throw new RangeError("Invalid family variant");
  const parameters = { ...previous.parameters };
  for (const [key, value] of Object.entries(changes)) {
    const limits = familyParameters[previous.family][key];
    if (!limits || !Number.isFinite(value) || value < limits[0] || value > limits[1]
      || (key === "divisionBudget" && !Number.isInteger(value))) throw new RangeError(`Invalid domain parameter ${key}`);
    parameters[key] = value;
  }
  const domain = compile({ ...previous, parameters }, engine.spatial, variant);
  const domains = new Map(engine.domains).set(id, domain);
  const elements = engine.scene.elements.map((element) => element.domainId === id
    ? { ...element, geometry: domain.output.paths } : element);
  return { ...engine, domains, scene: createScene(engine.seed, elements) };
}
