import { cell, clamp, coordinates, count, deriveFields, distance, grid, mix, neighbours, point, stream } from "./prototype-spatial.js";

const canonical = (a, b) => a < b ? [a, b] : [b, a];
const pairKey = (a, b) => canonical(a, b).join("/");
const average = (indices) => {
  let x = 0, y = 0;
  for (const i of indices) { const p = point(i); x += p.x; y += p.y; }
  return { x: x / indices.length, y: y / indices.length };
};

export function buildSpatial(patchwork) {
  const patches = new Map(patchwork.patches.map((patch) => [patch.id, patch]));
  const members = Array.from({ length: count }, () => []);
  for (const patch of patches.values()) for (const i of patch.cells) members[i].push(patch.id);
  const intersections = new Map();
  for (let i = 0; i < count; i++) {
    for (let a = 0; a < members[i].length; a++) for (let b = a + 1; b < members[i].length; b++) {
      const key = pairKey(members[i][a], members[i][b]);
      if (!intersections.has(key)) intersections.set(key, []);
      intersections.get(key).push(i);
    }
  }
  const overlaps = new Map();
  for (const [key, cells] of intersections) {
    const [a, b] = key.split("/");
    overlaps.set(key, { id: `overlap/${key}`, type: "overlap", a, b, cells, origin: average(cells), area: cells.length * grid.step ** 2 });
  }
  return { patches, members, overlaps, fields: deriveFields(patchwork.patches, patchwork.activity) };
}

function envelope(p, frame, extent) {
  const q = coordinates(p, frame.origin, frame.angle);
  const v = q.y + extent.bend * Math.sin(q.x / extent.length * Math.PI);
  return (q.x / extent.length) ** 4 + (v / extent.width) ** extent.power;
}

export function makeSupport(spec, spatial, frame) {
  const { ids, mode, extent, transfers = [] } = spec;
  const owner = Array(count).fill("");
  const mask = new Uint8Array(count);
  const idsSet = new Set(ids);
  const permitted = new Map(transfers.map((gate) => [pairKey(gate.a, gate.b), gate]));
  const c = Math.abs(Math.cos(frame.angle)), s = Math.abs(Math.sin(frame.angle));
  const wide = extent.width + Math.abs(extent.bend);
  const dx = c * extent.length + s * wide, dy = s * extent.length + c * wide;
  const minX = Math.max(0, Math.floor((frame.origin.x - dx) / grid.step));
  const maxX = Math.min(grid.width - 1, Math.floor((frame.origin.x + dx) / grid.step));
  const minY = Math.max(0, Math.floor((frame.origin.y - dy) / grid.step));
  const maxY = Math.min(grid.height - 1, Math.floor((frame.origin.y + dy) / grid.step));
  const initial = [];
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const i = y * grid.width + x;
    let supportOwner = "substrate";
    if (mode === "exposed") {
      const gap = spatial.fields.exterior[i];
      if (spatial.members[i].length || gap < spec.gap[0] || gap > spec.gap[1]) continue;
    } else {
      let found = 0;
      for (const id of spatial.members[i]) if (idsSet.has(id)) { found++; supportOwner = id; }
      if (found < (mode === "overlap" ? 2 : 1)) continue;
    }
    if (envelope(point(i), frame, extent) >= 1) continue;
    owner[i] = supportOwner;
    mask[i] = 1;
    initial.push(i);
  }
  const canTransfer = (a, b, p) => {
    if (a === b) return true;
    const gate = permitted.get(pairKey(a, b));
    return Boolean(gate && distance(p, gate.origin) <= gate.radius);
  };
  // In a formation-spanning domain, leave a narrow interruption at interfaces
  // outside the authorised aperture, even when both sides can be reached.
  if (mode === "formation" && ids.length > 1) {
    const source = mask.slice();
    for (const i of initial) {
      for (const j of neighbours(i)) {
        if (source[j] && !canTransfer(owner[i], owner[j], point(i)) && owner[i] > owner[j]) mask[i] = 0;
      }
    }
  }
  const canStep = (a, b) => {
    if (!mask[a] || !mask[b] || owner[a] === owner[b]) return Boolean(mask[a] && mask[b]);
    const u = point(a), v = point(b);
    return canTransfer(owner[a], owner[b], { x: (u.x + v.x) / 2, y: (u.y + v.y) / 2 });
  };
  let cells = initial.filter((i) => mask[i]);
  if (mode === "formation" && ids.length > 1 && cells.length) {
    const first = cells.reduce((a, b) => distance(point(b), frame.origin) < distance(point(a), frame.origin) ? b : a);
    cells = [first];
    const keep = new Uint8Array(count);
    keep[first] = 1;
    for (let i = 0; i < cells.length; i++) for (const j of neighbours(cells[i])) {
      if (!keep[j] && canStep(cells[i], j)) { keep[j] = 1; cells.push(j); }
    }
    mask.set(keep);
  }
  const seam = [];
  for (const i of cells) for (const j of neighbours(i)) {
    if (j <= i || !mask[j] || owner[i] === owner[j] || !canStep(i, j)) continue;
    seam.push({ a: owner[i], b: owner[j], i, j,
      point: { x: (point(i).x + point(j).x) / 2, y: (point(i).y + point(j).y) / 2 } });
  }
  return { mask, cells, owner, seam, canStep, guide: { angle: frame.angle } };
}

function angleFor(patchwork, a, b, origin) {
  const ids = new Set(b ? [a.id, b.id] : [a.id]);
  const guides = patchwork.guides.filter((guide) => ids.has(guide.parent) || ids.has(guide.child));
  if (!guides.length) return a.angle;
  guides.sort((u, v) => distance(u.points[0], origin) - distance(v.points[0], origin));
  const [from, to] = guides[0].points;
  return Math.atan2(to.y - from.y, to.x - from.x);
}

function definition(seed, family, role, anchor, origin, angle, spec, parameters = {}) {
  const id = `domain/${role}/${anchor}`;
  const random = stream(seed, "engine domain frame", id);
  return {
    id, family, role, version: 1, anchor, frame: { origin, angle, phase: [random(), random()] },
    seedKey: JSON.stringify([seed, "stage-one", id]), supportSpec: spec, parameters,
  };
}

function planSpanning(seed, patchwork, spatial, pairs, family, role, excluded) {
  let best;
  for (const pair of pairs) {
    const a = spatial.patches.get(pair.a), b = spatial.patches.get(pair.b);
    const axis = angleFor(patchwork, a, b, pair.origin);
    const random = stream(seed, "spanning candidate", role, pair.id);
    for (const angle of [axis, axis + Math.PI / 2]) {
      const extent = family === "cellular" ? { length: 0.39, width: 0.14, bend: 0.023, power: 2 }
        : { length: 0.30, width: 0.095, bend: 0.011, power: 4 };
      const spec = { mode: "formation", ids: [pair.a, pair.b], extent,
        transfers: [{ a: pair.a, b: pair.b, origin: pair.origin, radius: clamp(0.09 + Math.sqrt(pair.area) * 0.52, 0.10, 0.20) }] };
      const domain = definition(seed, family, role, pairKey(pair.a, pair.b), pair.origin, angle, spec,
        family === "repeat" ? { spacing: 0.029, density: 0.87 } : { divisionBudget: 30, ridgeLength: 3.2 });
      const support = makeSupport(spec, spatial, domain.frame);
      if (support.cells.length < 120 || support.seam.length < 3) continue;
      const crowding = excluded ? support.cells.filter((i) => excluded.mask[i]).length / support.cells.length : 0;
      const rating = Math.min(1, support.cells.length / 1750) + 0.33 * Math.min(1, support.seam.length / 20)
        - 0.79 * crowding + random() * 0.21;
      if (rating > (best?.rating ?? -Infinity)) best = { ...domain, support, rating };
    }
  }
  return best;
}

function planLocal(seed, patchwork, spatial, mode, outside, excluded) {
  let best;
  const patches = [...spatial.patches.values()].filter((p) => p.cells.length > 135);
  for (const patch of patches) {
    const random = stream(seed, "local support", mode, patch.id);
    const origin = average(patch.cells);
    const anchors = outside ? patch.polygon.filter((_, i) => i % Math.max(1, Math.floor(patch.polygon.length / 7)) === 0) : [
      origin, ...Array.from({ length: 3 }, () => point(patch.cells[Math.floor(random() * patch.cells.length)])),
    ];
    for (const [i, p] of anchors.entries()) {
      const sign = random() < 0.5 ? 1 : -1;
      const angle = angleFor(patchwork, patch, null, p) + (outside && sign > 0 ? Math.PI / 2 : 0);
      const extent = { length: outside ? 0.135 : 0.140, width: outside ? 0.043 : 0.072, bend: outside ? 0 : 0.012, power: 4 };
      const spec = { mode, ids: outside ? [] : [patch.id], extent, ...(outside ? { gap: [0.012, 0.071] } : {}) };
      const domain = definition(seed, "repeat", outside ? "substrate-repeat" : "interior-repeat", `${patch.id}/${i}`,
        p, angle, spec, { spacing: outside ? 0.032 : mix(0.033, 0.044, random()), density: outside ? 0.48 : 0.82 });
      const support = makeSupport(spec, spatial, domain.frame);
      if (support.cells.length < (outside ? 55 : 125)) continue;
      const crowding = support.cells.reduce((sum, j) => sum + excluded.reduce((n, mask) => n + Number(mask[j] > 0), 0), 0) / support.cells.length;
      const activity = support.cells.reduce((sum, j) => sum + spatial.fields.activity[j], 0) / support.cells.length;
      const rating = 0.53 * Math.min(1, support.cells.length / (outside ? 160 : 350)) + 0.30 * activity - 0.70 * crowding + random() * 0.21;
      if (rating > (best?.rating ?? -Infinity)) best = { ...domain, support, rating };
    }
  }
  return best;
}

function planOverlap(seed, patchwork, spatial, pairs, existing) {
  for (const pair of pairs) {
    if (pair.cells.length < 80) continue;
    const occupied = pair.cells.filter((i) => existing.some((d) => d.support.mask[i])).length;
    if (occupied > pair.cells.length * 0.76) continue;
    const a = spatial.patches.get(pair.a), b = spatial.patches.get(pair.b);
    const spec = { mode: "overlap", ids: [pair.a, pair.b], extent: { length: 0.14, width: 0.070, bend: 0, power: 4 },
      transfers: [{ a: pair.a, b: pair.b, origin: pair.origin, radius: 0.23 }] };
    const domain = definition(seed, "repeat", "overlap-repeat", pairKey(pair.a, pair.b), pair.origin,
      angleFor(patchwork, a, b, pair.origin), spec, { spacing: 0.025, density: 0.65 });
    const support = makeSupport(spec, spatial, domain.frame);
    if (support.cells.length >= 70) return { ...domain, support };
  }
  return null;
}

export function planDomains(seed, patchwork, spatial) {
  const pairs = [...spatial.overlaps.values()].filter((p) => p.cells.length >= 16)
    .sort((a, b) => b.area - a.area || a.id.localeCompare(b.id)).slice(0, 9);
  const cellular = planSpanning(seed, patchwork, spatial, pairs, "cellular", "cellular");
  const repeat = planSpanning(seed, patchwork, spatial, pairs, "repeat", "seam-repeat", cellular?.support);
  const initial = [cellular, repeat].filter(Boolean);
  const interior = planLocal(seed, patchwork, spatial, "formation", false, initial.map((d) => d.support.mask));
  const exposed = planLocal(seed, patchwork, spatial, "exposed", true, []);
  if (interior) initial.push(interior);
  const overlap = planOverlap(seed, patchwork, spatial, pairs, initial);
  if (overlap) initial.push(overlap);
  if (exposed) initial.push(exposed);
  return new Map(initial.map((domain) => [domain.id, domain]));
}

export function domainRelations(domains) {
  const relations = [];
  const list = [...domains.values()];
  for (const domain of list) for (const gate of domain.supportSpec.transfers ?? []) {
    const samples = domain.support.seam.filter((seam) => pairKey(seam.a, seam.b) === pairKey(gate.a, gate.b));
    if (samples.length) relations.push({ ...gate, id: `continuation/${domain.id}/${pairKey(gate.a, gate.b)}`,
      domainId: domain.id, type: "continuation", samples });
  }
  for (const [i, a] of list.entries()) for (const b of list.slice(i + 1)) {
    const cells = a.support.cells.filter((k) => b.support.mask[k]);
    if (cells.length) relations.push({ id: `domain-overlap/${a.id}/${b.id}`, a: a.id, b: b.id,
      type: "domain-overlap", cells, origin: average(cells) });
  }
  return relations;
}
