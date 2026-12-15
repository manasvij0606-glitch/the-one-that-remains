import {
  cell, clamp, coordinates, count, deriveFields, distance, footprint, frame, generatePatchwork, grid, inside,
  lerp, mix, neighbours, point, polygonAt, stream,
} from "./prototype-spatial.js";
import { sequential, weightedRidges } from "./prototype-network.js";

export const parameters = Object.freeze({ motifSpacing: 0.029, divisionBudget: 43 });

function relationships(patches) {
  const pairs = [];
  for (const [i, a] of patches.entries()) {
    const membership = new Set(a.cells);
    for (const b of patches.slice(i + 1)) {
      const overlap = b.cells.filter((k) => membership.has(k));
      if (overlap.length < 11) continue;
      const origin = overlap.reduce((sum, k) => {
        const p = point(k);
        return { x: sum.x + p.x / overlap.length, y: sum.y + p.y / overlap.length };
      }, { x: 0, y: 0 });
      pairs.push({ a: a.id, b: b.id, type: "overlap", area: overlap.length * grid.step ** 2, origin, cells: overlap });
    }
  }
  return pairs;
}

function relationKey(a, b) { return [a, b].sort().join("/"); }

function selectDomains(seed, patchwork, pairs, fields) {
  const { patches, guides } = patchwork;
  const byId = new Map(patches.map((patch) => [patch.id, patch]));
  const scored = pairs.map((pair) => {
    const a = byId.get(pair.a), b = byId.get(pair.b), i = cell(pair.origin);
    const size = Math.sqrt(Math.min(a.cells.length, b.cells.length));
    const score = 0.47 * fields.capacity[i] + 0.28 * clamp(size / 44) + 0.16 * clamp(pair.area / 0.055)
      + 0.09 * stream(seed, "domain overlap", pair.a, pair.b)();
    return { pair, score };
  }).sort((a, b) => b.score - a.score);
  const backup = patches.reduce((best, p) => p.cells.length > best.cells.length ? p : best);
  const networkPair = scored[0]?.pair;
  const networkIds = networkPair ? [networkPair.a, networkPair.b] : [backup.id];
  const attached = scored.find(({ pair }) => networkIds.some((id) => pair.a === id || pair.b === id)
    && [pair.a, pair.b].some((id) => !networkIds.includes(id)));
  if (attached) networkIds.push(...[attached.pair.a, attached.pair.b].filter((id) => !networkIds.includes(id)));
  const repeatPair = [...scored].sort((a, b) => {
    const rating = ({ pair, score }) => score - 0.22 * [pair.a, pair.b].filter((id) => networkIds.includes(id)).length
      - 0.34 * Math.min(0.54, distance(pair.origin, networkPair?.origin ?? point(backup.cells[0])));
    return rating(b) - rating(a);
  })[0]?.pair;
  const repeatIds = repeatPair ? [repeatPair.a, repeatPair.b] : [backup.id];
  const guideFor = (ids, origin) => {
    const related = guides.filter((g) => ids.includes(g.child) || ids.includes(g.parent));
    const group = byId.get(ids[0]).group;
    const guide = related.sort((a, b) => distance(lerp(...a.points, 0.5), origin) - distance(lerp(...b.points, 0.5), origin))[0]
      ?? guides.find((g) => g.id === `axis-${group}`);
    const [a, b] = guide.points;
    return { ...guide, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  };
  const originFor = (pair, ids) => pair?.origin ?? patchwork.groups.find((g) => g.id === byId.get(ids[0]).group).origin;
  const networkOrigin = originFor(networkPair, networkIds), repeatOrigin = originFor(repeatPair, repeatIds);
  return {
    network: { id: "cellular-domain", ids: networkIds, origin: networkOrigin, guide: guideFor(networkIds, networkOrigin) },
    repeat: { id: "repeat-domain", ids: repeatIds, origin: repeatOrigin, guide: guideFor(repeatIds, repeatOrigin) },
  };
}

function supportFor(domain, patches, pairs, fields, kind, competing) {
  const priority = patches.filter((p) => domain.ids.includes(p.id));
  const owner = new Uint16Array(count);
  for (const p of priority) for (const i of p.cells) owner[i] = patches.indexOf(p) + 1;
  const random = stream(domain.seed, "support", domain.id);
  const angle = domain.guide.angle + (kind === "network" ? mix(-0.56, 0.56, random()) : 0);
  const width = kind === "network" ? mix(0.118, 0.176, random()) : mix(0.084, 0.121, random());
  const length = kind === "network" ? mix(0.31, 0.47, random()) : mix(0.25, 0.36, random());
  const allowed = new Map();
  for (const pair of pairs) if (domain.ids.includes(pair.a) && domain.ids.includes(pair.b)) {
    allowed.set(relationKey(pair.a, pair.b), { ...pair, aperture: clamp(0.068 + Math.sqrt(pair.area) * 0.66, 0.086, 0.23) });
  }
  const mask = Uint8Array.from(owner, (id, i) => {
    if (!id) return 0;
    const p = point(i), q = coordinates(p, domain.origin, angle);
    const lateral = q.y + Math.sin(8 * q.x) * 0.035;
    const quietTaper = mix(0.61, 1.23, fields.capacity[i]);
    const competingCost = competing?.mask[i] ? 0.25 + (q.x > 0 ? 0.14 : 0) : 0;
    const shape = (Math.abs(q.x) / length) ** 4 + (Math.abs(lateral) / (width * quietTaper)) ** (kind === "network" ? 2.0 : 4);
    return Number(shape + competingCost < 1);
  });
  const canStep = (a, b) => {
    if (!mask[a] || !mask[b]) return false;
    if (owner[a] === owner[b]) return true;
    const idA = patches[owner[a] - 1]?.id, idB = patches[owner[b] - 1]?.id;
    const gate = allowed.get(relationKey(idA, idB));
    return Boolean(gate && distance(point(b), gate.origin) <= gate.aperture);
  };
  // Keep the connected support nearest the intended overlap. Every later
  // method sees the same support, owners and permitted interface intervals.
  const candidates = [];
  for (let i = 0; i < count; i++) if (mask[i]) candidates.push(i);
  const start = candidates.reduce((best, i) => best < 0 || distance(point(i), domain.origin) < distance(point(best), domain.origin) ? i : best, -1);
  const cells = start < 0 ? [] : [start], seen = new Uint8Array(count);
  if (start >= 0) seen[start] = 1;
  for (let j = 0; j < cells.length; j++) for (const i of neighbours(cells[j])) {
    if (seen[i] || !canStep(cells[j], i)) continue;
    seen[i] = 1;
    cells.push(i);
  }
  mask.set(seen);
  return { ...domain, mask, cells, owner, angle, allowed, canStep };
}

export function phaseAt(domain, p) {
  const q = coordinates(p, domain.frameOrigin, domain.frameAngle);
  return { u: q.x / domain.spacing + domain.phaseU, v: q.y / domain.spacing + domain.phaseV };
}

export function motifPaths(p, spacing, angle, style) {
  const at = (x, y) => frame(p, angle, x * spacing, y * spacing);
  if (style === "quadrant") {
    return [[at(-0.32, -0.32), at(0.12, -0.32), at(0.32, -0.12), at(0.32, 0.32), at(-0.12, 0.32), at(-0.32, 0.12), at(-0.32, -0.32)],
      [at(-0.18, 0.18), at(0.18, -0.18)]];
  }
  return [[at(-0.34, 0), at(0, -0.29), at(0.34, 0), at(0, 0.29), at(-0.34, 0)],
    [at(-0.12, 0), at(0, 0.12), at(0.12, 0), at(0, -0.12), at(-0.12, 0)]];
}

function pattern(seed, support, patches, fields, spacing, local, guideActive, networkSupport) {
  const random = stream(seed, "repeat phase");
  const base = {
    id: support.id, spacing, frameOrigin: support.guide.points[0],
    frameAngle: guideActive ? support.guide.angle : stream(seed, "independent repeat angle")() * Math.PI,
    phaseU: random(), phaseV: random(), style: random() > 0.43 ? "quadrant" : "diamond",
  };
  const masks = local
    ? [...new Set(support.cells.map((i) => support.owner[i]))].map((id) => ({
      id: patches[id - 1].id, frameOrigin: patches[id - 1].polygon[0],
      mask: Uint8Array.from(support.mask, (v, i) => v && support.owner[i] === id),
    }))
    : [{ id: "shared", frameOrigin: base.frameOrigin, mask: support.mask }];
  const sections = masks.map(({ id, frameOrigin, mask }) => {
    const domain = { ...base, frameOrigin }, motifs = [];
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const i of support.cells) if (mask[i]) {
      const { u, v } = phaseAt(domain, point(i));
      u0 = Math.min(u, u0); u1 = Math.max(u, u1);
      v0 = Math.min(v, v0); v1 = Math.max(v, v1);
    }
    for (let u = Math.floor(u0) - 1; u <= u1 + 1; u++) for (let v = Math.floor(v0) - 1; v <= v1 + 1; v++) {
      const p = frame(frameOrigin, domain.frameAngle, (u + 0.5 - base.phaseU) * spacing, (v + 0.5 - base.phaseV) * spacing);
      const i = cell(p);
      if (i < 0) continue;
      const near = mask[i] || [...neighbours(i)].some((j) => mask[j]);
      if (!near) continue;
      const chance = clamp(0.73 + 0.57 * fields.capacity[i] - (networkSupport.mask[i] ? 0.22 : 0), 0.40, 0.98);
      if (stream(seed, "motif", id, u, v)() > chance) continue;
      motifs.push({ id: `${support.id}/${id}/${u}/${v}`, center: p, paths: motifPaths(p, spacing, domain.frameAngle, base.style) });
    }
    return { ...domain, id, mask, motifs };
  });
  return { ...base, sections, footprint: support.mask, supportIds: support.ids };
}

function coveringPatch(seed, patches, repeat, network, fields) {
  const random = stream(seed, "cover placement");
  const position = repeat.origin, angle = repeat.guide.angle;
  let best;
  for (let i = 0; i < 42; i++) {
    const p = frame(position, angle, mix(-0.16, 0.15, random()), mix(-0.09, 0.13, random()));
    const a = angle + (random() > 0.42 ? Math.PI / 2 : 0) + mix(-0.16, 0.16, random());
    const width = mix(0.10, 0.26, random()), height = mix(0.053, 0.139, random());
    const kind = random() < 0.37 ? "organic" : "cut";
    const polygon = polygonAt(p, width, height, a, random, kind), cells = footprint(polygon);
    if (cells.length < 60) continue;
    const covers = cells.filter((k) => repeat.mask[k]).length;
    const networkCover = cells.filter((k) => network.mask[k]).length;
    const newArea = cells.filter((k) => !fields.occupied[k]).length;
    const share = covers / repeat.cells.length;
    if (share < 0.04 || share > 0.43 || newArea > cells.length * 0.63) continue;
    const score = -Math.abs(share - 0.20) + 0.17 * clamp(networkCover / 90) + 0.14 * clamp(newArea / 110)
      + 0.075 * random();
    if (score > (best?.score ?? -Infinity)) best = { polygon, cells, angle: a, kind, score };
  }
  if (!best) return null;
  const parent = [...patches].reverse().find((p) => p.cells.includes(best.cells[Math.floor(best.cells.length / 2)]));
  return { ...best, id: "cover", parent: parent?.id, group: parent?.group, tone: 0.29, cover: true };
}

function constructions(patchwork, domains) {
  const ids = new Set([domains.network.guide.id, domains.repeat.guide.id]);
  return patchwork.guides.filter((g) => ids.has(g.id) || (g.op === "split" && g.group === domains.repeat.guide.group)).map((guide) => {
    const [a, b] = guide.points, angle = Math.atan2(b.y - a.y, b.x - a.x);
    const length = distance(a, b), origin = lerp(a, b, 0.5);
    const paths = [[frame(a, angle, -length * 0.35, 0), frame(b, angle, length * 0.27, 0)]];
    if (guide.id === domains.repeat.guide.id) {
      const radius = clamp(length * 0.51, 0.059, 0.23);
      paths.push(Array.from({ length: 40 }, (_, i) => {
        const t = mix(-1.94, 0.56, i / 39);
        return frame(origin, angle, radius * Math.cos(t), radius * Math.sin(t));
      }));
      for (const offset of [-0.25, 0.12, 0.43]) {
        const p = frame(origin, angle, length * offset, 0);
        paths.push([frame(p, angle, 0, -length * 0.24), frame(p, angle, 0, length * 0.29)]);
      }
    }
    return { ...guide, paths };
  });
}

function record(id, layer, geometry, options = {}) {
  return { id, layer, geometry, present: true, strength: 1, opacity: 1, ...options };
}

export function transmission(scene, element, p, lifted = false) {
  let value = 1;
  for (const cover of scene.patches) {
    if (cover.layer <= element.layer || !cover.present || (lifted && cover.id === "cover")) continue;
    if (inside(p, cover.geometry.polygon)) value *= 1 - cover.opacity * cover.strength;
  }
  return value;
}

export function generateBase(seed) {
  const key = String(seed);
  return prepare(key, generatePatchwork(key));
}

export function generateIndependent(base) {
  const { seed, patchwork } = base;
  const shifts = new Map(), patches = [];
  const depth = new Uint8Array(count);
  for (const original of patchwork.patches) {
    const random = stream(seed, "independent placement", original.id);
    const center = original.polygon.reduce((sum, p) => ({
      x: sum.x + p.x / original.polygon.length, y: sum.y + p.y / original.polygon.length,
    }), { x: 0, y: 0 });
    let best;
    for (let i = 0; i < 32; i++) {
      const x = mix(0.10, 1.40, random()) - center.x, y = mix(0.09, 0.91, random()) - center.y;
      const p = { x: center.x + x, y: center.y + y };
      const polygon = original.polygon.map((q) => ({ x: q.x + x, y: q.y + y }));
      const cells = footprint(polygon);
      const occupied = cells.filter((j) => depth[j]).length;
      if (cells.length < original.cells.length * 0.76) continue;
      const score = 0.52 * patchwork.activity[cell(p)] + 0.48 * random()
        - 0.34 * Math.max(0, occupied / cells.length - 0.28);
      if (score > (best?.score ?? -Infinity)) best = { x, y, polygon, cells, score };
    }
    best ??= { x: 0, y: 0, polygon: original.polygon, cells: original.cells };
    shifts.set(original.id, best);
    patches.push({ ...original, polygon: best.polygon, cells: best.cells, parent: null });
    for (const j of best.cells) depth[j]++;
  }
  const shiftPoint = (p, shift) => ({ x: p.x + shift.x, y: p.y + shift.y });
  const groups = patchwork.groups.map((group) => ({
    ...group, origin: shiftPoint(group.origin, shifts.get(`${group.id}.0`)),
    history: patches.filter((p) => p.group === group.id).map((p) => ({ op: "independent", id: p.id })),
    stop: "Original shape inventory placed independently",
  }));
  const guides = patchwork.guides.filter((guide) => guide.op === "axis").map((guide) => ({
    ...guide, points: guide.points.map((p) => shiftPoint(p, shifts.get(`${guide.group}.0`))),
  }));
  return prepare(seed, { ...patchwork, patches, groups, guides });
}

function prepare(key, patchwork) {
  const pairs = relationships(patchwork.patches);
  const fields = deriveFields(patchwork.patches, patchwork.activity);
  const domains = selectDomains(key, patchwork, pairs, fields);
  const network = supportFor({ ...domains.network, seed: key }, patchwork.patches, pairs, fields, "network");
  const repeat = supportFor({ ...domains.repeat, seed: key }, patchwork.patches, pairs, fields, "repeat", network);
  const cover = coveringPatch(key, patchwork.patches, repeat, network, fields);
  return {
    seed: key, patchwork, pairs, fields, network, repeat, cover, guides: constructions(patchwork, domains),
    surfaceFields: cover ? deriveFields([...patchwork.patches, cover], patchwork.activity) : fields,
  };
}

export function makeNetwork(base, method, options = {}) {
  const budget = options.divisionBudget ?? parameters.divisionBudget;
  const active = options.guideActive ?? true;
  if (method === "ridge") {
    const target = options.targetLength ?? sequential(base.seed, base.network, base.fields, true, budget).metrics.length;
    return weightedRidges(base.seed, base.network, base.fields, target);
  }
  return sequential(base.seed, base.network, base.fields, active, budget);
}

export function makePattern(base, options = {}) {
  return pattern(base.seed, base.repeat, base.patchwork.patches, base.fields, options.motifSpacing ?? parameters.motifSpacing,
    options.localPhase ?? false, options.guideActive ?? true, base.network);
}

export function compose(base, network, repeat) {
  const patches = base.patchwork.patches.map((patch, i) => record(patch.id, i, patch));
  const layer = patches.length;
  if (base.cover) patches.push(record(base.cover.id, layer + 3, base.cover));
  const traces = [
    record("cellular", layer, network),
    record("repeat", layer + 1, repeat),
    record("construction", layer + 2, base.guides, { opacity: 0.80 }),
  ];
  return { base, patches, traces, network, repeat };
}
