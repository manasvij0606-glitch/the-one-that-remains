import { traceGraph } from "./artwork-topology.js";
import { noiseFor } from "./comparison-foundations.js";
import { clamp, coordinates, inside, mix, stream } from "./prototype-spatial.js";

export const validationSeeds = Object.freeze(["lintel", "threshold", "bay", "recess", "sill", "partition"]);

// Duration is the available world travel at one lattice step per sweep.
export const frontParameters = Object.freeze({
  resolution: 104, duration: 0.73, anisotropy: 0.72,
  supplyWeight: 1.22, exposureWeight: 0.94, curvature: 0.15, contact: 0.30,
  growthCost: 0.085, erosionResistance: 0.09, exposureExchange: 0.19, neckExposure: 0.20,
});

const directions = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const surrounding = [...directions, [1, 1], [-1, 1], [-1, -1], [1, -1]];

function makeLattice(resolution) {
  const height = resolution, width = Math.round(height * 1.5), count = width * height;
  const neighbours = new Int32Array(count * 8).fill(-1);
  for (let i = 0; i < count; i++) {
    const x = i % width, y = Math.floor(i / width);
    for (const [d, [dx, dy]] of surrounding.entries()) {
      if (x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height) {
        neighbours[8 * i + d] = i + dy * width + dx;
      }
    }
  }
  return { width, height, count, neighbours, step: 1 / height };
}

function interfaces(seed) {
  const random = stream(seed, "competing fronts interfaces");
  const count = 6 + Math.floor(random() * 4), sources = [];
  const axis = (random() - 0.5) * Math.PI;
  for (let id = 1; id <= count; id++) {
    // Soft separation spreads the seeds while allowing uneven clusters.
    const proposals = Array.from({ length: 19 }, () => {
      const p = { x: mix(0.14, 1.36, random()), y: mix(0.12, 0.88, random()) };
      const gap = Math.min(0.4, ...sources.map((other) => Math.hypot(p.x - other.p.x, p.y - other.p.y)));
      return { p, merit: Math.min(0.29, gap) + 0.22 * random() };
    });
    const p = proposals.sort((a, b) => b.merit - a.merit)[0].p;
    const r = stream(seed, "front material", id);
    const angle = axis + (id % 3 === 0 ? Math.PI / 2 : 0) + mix(-0.52, 0.52, r());
    const scale = mix(0.033, 0.098, r() ** 1.6);
    const reach = id === 1 ? mix(0.26, 0.34, r()) : mix(0.105, 0.29, r() ** 1.55);
    const shape = id % 2 === 0 ? "irregular" : "stepped";
    const polygon = shape === "stepped"
      ? [[-1, -.39], [.39, -.39], [.39, -.67], [1, -.67], [1, .42], [-.12, .42], [-.12, .15], [-1, .15]]
      : Array.from({ length: 9 }, (_, i) => {
        const a = (i + 0.64 * r()) * 2 * Math.PI / 9, radius = mix(.47, 1, r());
        return [Math.cos(a) * radius, Math.sin(a) * radius];
      });
    sources.push({ id, p, angle, scale, reach, shape, polygon: polygon.map(([x, y]) => ({ x, y })) });
  }
  return { sources, axis };
}

// Foreground uses edge contacts. Eight-neighbour exposure connects diagonal
// escape routes, so kissing foreground corners cannot report a hole.
export function labelFrontSpace(mask, lattice, occupied) {
  const { count, width, height } = lattice;
  const labels = new Int32Array(count), queue = new Int32Array(count), regions = [null];

  for (let i = 0; i < count; i++) {
    if (Boolean(mask[i]) !== occupied || labels[i]) continue;
    const id = regions.length;
    let length = 1, frame = false;
    queue[0] = i;
    labels[i] = id;
    for (let j = 0; j < length; j++) {
      const p = queue[j], x = p % width, y = Math.floor(p / width);
      frame ||= x === 0 || y === 0 || x === width - 1 || y === height - 1;
      for (let d = 0; d < (occupied ? 4 : 8); d++) {
        const [dx, dy] = surrounding[d];
        if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
        const q = p + dy * width + dx;
        if (labels[q] || Boolean(mask[q]) !== occupied) continue;
        labels[q] = id;
        queue[length++] = q;
      }
    }
    regions.push({ area: length, frame });
  }
  return { labels, regions };
}

function changes(before, after, minimum) {
  const ancestors = after.regions.map(() => new Set()), descendants = before.regions.map(() => new Set());
  for (let i = 0; i < before.labels.length; i++) {
    const a = before.labels[i], b = after.labels[i];
    if (!a || !b || before.regions[a].area < minimum || after.regions[b].area < minimum) continue;
    ancestors[b].add(a);
    descendants[a].add(b);
  }
  return {
    merges: ancestors.flatMap((ids, id) => ids.size > 1 ? [{ from: [...ids], to: id }] : []),
    separations: descendants.flatMap((ids, id) => ids.size > 1 ? [{ from: id, to: [...ids] }] : []),
  };
}

function initialize(seed, lattice, layout) {
  const { count, width, step } = lattice, { sources, axis } = layout;
  const noise = noiseFor(seed), owner = new Uint8Array(count), supply = new Float32Array(count);
  const replenishment = new Float32Array(count), pressure = new Float32Array(count);
  const recharge = new Float32Array(count), preserve = new Float32Array(count), direction = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const p = { x: (i % width + .5) * step, y: (Math.floor(i / width) + .5) * step };
    const q = coordinates(p, { x: 0, y: 0 }, axis);
    const broad = noise(p.x * 3.6, p.y * 3.6, 6);
    const stratum = noise(q.x * 4.4 + .33 * noise(p.x * 5, p.y * 5, 1), q.y * 10, 44);
    const grain = noise(p.x * 26, p.y * 26, 27);
    const rim = clamp((.075 - Math.min(p.x, 1.5 - p.x, p.y, 1 - p.y)) / .075);
    replenishment[i] = supply[i] = clamp(.64 + .25 * broad + .24 * stratum + .05 * grain - .35 * rim);
    recharge[i] = pressure[i] = clamp(.29 - .20 * broad + .25 * noise(p.x * 4.5, p.y * 5.5, 5) + .49 * rim);
    direction[i] = axis + noise(p.x * 4.7, p.y * 4.7, 4) * mix(1.38, .21, clamp((stratum - .08) * 2));
    preserve[i] = clamp((stratum - .19) * 2.7);
    for (const source of sources) {
      if (Math.hypot(p.x - source.p.x, p.y - source.p.y) > source.scale * 1.25) continue;
      const local = coordinates(p, source.p, source.angle);
      if (!inside({ x: local.x / source.scale, y: local.y / source.scale }, source.polygon)) continue;
      owner[i] = source.id;
      pressure[i] *= .38;
      break;
    }
  }
  return { owner, supply, pressure, recharge, replenishment, preserve, direction };
}

export function simulateFronts(seed, options = {}) {
  const settings = { ...frontParameters, ...options }, { resolution, duration } = settings;
  if (!Number.isInteger(resolution) || resolution < 32 || resolution > 256) throw new RangeError("Resolution must be 32–256.");
  const lattice = makeLattice(resolution), { count, neighbours, step } = lattice;
  const layout = interfaces(seed), { sources } = layout, size = sources.length + 1;
  const state = initialize(seed, lattice, layout);
  let { owner, supply, pressure } = state;
  const { recharge, replenishment, preserve, direction } = state;
  const initial = owner.slice(), advances = new Uint16Array(count), retreats = new Uint16Array(count);
  const contactMap = new Uint8Array(count), age = new Uint16Array(count);
  const demand = new Float32Array(count), growth = new Float32Array(count), wear = new Float32Array(count);
  const adhesion = Float32Array.from({ length: size * size }, (_, i) => {
    const a = Math.floor(i / size), b = i % size;
    return a === b ? 1 : mix(-.87, 1, stream(seed, "adhesion", Math.min(a, b), Math.max(a, b))());
  });
  // Allow motion in several local directions without prescribing destination basins.
  const mobility = new Float32Array(count * 8);
  for (let i = 0; i < count; i++) for (let d = 0; d < 8; d++) {
    const [dx, dy] = surrounding[d], angle = Math.atan2(dy, dx);
    const shape = .76 * Math.cos(angle - direction[i]) ** 4 + .24 * Math.sin(angle - direction[i]) ** 4;
    mobility[8 * i + d] = (1 - settings.anisotropy + settings.anisotropy * shape) * (d < 4 ? 1 : .85);
  }
  const history = [], minArea = Math.ceil(.00067 / step ** 2);
  const steps = Math.round(duration / step);
  let previous = labelFrontSpace(owner, lattice, true);
  for (let pass = 1; pass <= steps; pass++) {
    const next = owner.slice(), wet = pressure.slice(), stock = supply.slice(), lifted = owner.slice();
    let advance = 0, retreat = 0;
    const contacts = new Map();
    for (let i = 0; i < count; i++) {
      let sides = 0, mass = 0, exposure = 0, food = 0, colonist = 0, bid = 0, resistance = 0, weld = 0, adjacent = 0;
      const material = owner[i];
      let corners = 0;
      for (let d = 0; d < 8; d++) {
        const j = neighbours[8 * i + d];
        if (j < 0) continue;
        const other = owner[j];
        if (d < 4) {
          mass += Number(Boolean(other));
          exposure += (pressure[j] - pressure[i]) * (other === material ? 1 : .26);
          food += (supply[j] - supply[i]) * .25;
          sides++;
        } else corners += Number(Boolean(other));
        if (!other) continue;
        if (d < 4) adjacent |= 1 << d;
        if (d < 4 && material && material !== other) {
          const compatibility = adhesion[material * size + other];
          resistance = Math.max(resistance, -compatibility);
          weld = Math.max(weld, compatibility);
          if (j > i) {
            const key = Math.min(material, other) * size + Math.max(material, other);
            contacts.set(key, (contacts.get(key) ?? 0) + 1);
            contactMap[i] |= compatibility < 0 ? 2 : 1;
            contactMap[j] |= compatibility < 0 ? 2 : 1;
          }
        }
        if (!material) {
          if (d >= 4) {
            // A diagonal can steer an arrival only if the same material can
            // actually enter via one of the two adjacent cardinal edges.
            const a = d - 4, b = (a + 1) % 4;
            if (owner[neighbours[8 * i + a]] !== other && owner[neighbours[8 * i + b]] !== other) continue;
          }
          const remaining = Math.max(0, 1 - demand[other] / sources[other - 1].reach);
          const score = mobility[8 * i + d] * (.48 + remaining * .85);
          if (score > bid) { bid = score; colonist = other; }
        }
      }
      if (!sides) continue;
      const open = 1 - mass / 4;
      const exchange = settings.exposureExchange * exposure / sides;
      wet[i] = clamp(pressure[i] + exchange + step * ((recharge[i] - pressure[i]) * 2.3
        + (material ? -.42 : .28) * open + (material ? resistance * settings.contact * 1.8 : 0)));
      stock[i] = clamp(supply[i] + .12 * food + step * ((replenishment[i] - supply[i]) * 1.6
        - (material ? .49 : 0)));
      const curve = settings.curvature * (mass + .55 * corners - 3.1) / 3.1 * (1 - .82 * preserve[i]);
      const support = settings.supplyWeight * supply[i] - settings.exposureWeight * pressure[i];
      if (!material && colonist) {
        for (let d = 0; d < 4; d++) {
          const other = owner[neighbours[8 * i + d]];
          if (other && other !== colonist) {
            const affinity = adhesion[colonist * size + other];
            resistance = Math.max(resistance, -affinity);
            weld = Math.max(weld, affinity);
          }
        }
        const speed = bid * (support - settings.growthCost) + curve + settings.contact * (.47 * weld - resistance);
        growth[i] = Math.max(0, growth[i] * .72 + speed);
        if (growth[i] > .33) {
          next[i] = colonist;
          stock[i] *= .69;
          advances[i]++;
          advance++;
          growth[i] = 0;
          age[i] = pass;
        }
      } else if (material && (mass < 4 || resistance > 0)) {
        const neck = adjacent === 5 || adjacent === 10;
        const attack = pressure[i] * settings.exposureWeight * (.49 + open * .64 + (neck ? settings.neckExposure : 0)) - supply[i] * .46
          + settings.contact * (resistance - .53 * weld) - curve - settings.erosionResistance;
        wear[i] = Math.max(0, wear[i] * .84 + attack);
        if (wear[i] > .26 && pass - age[i] > Math.ceil(.025 / step)) {
          next[i] = lifted[i] = 0;
          wet[i] = Math.max(wet[i], .54 * settings.exposureWeight);
          retreats[i]++;
          retreat++;
          wear[i] = growth[i] = 0;
        }
      } else {
        growth[i] = wear[i] = 0;
      }
    }
    // So a broad front consumes its identity's reserve faster than a tip.
    demand.fill(0);
    for (const id of next) if (id) demand[id] += step ** 2 * 1.8;
    const final = labelFrontSpace(next, lattice, true);
    const afterRetreat = retreat ? labelFrontSpace(lifted, lattice, true) : previous;
    history.push({ pass, advance, retreat, contacts: [...contacts].map(([key, edges]) =>
      ({ a: Math.floor(key / size), b: key % size, edges })),
    merges: changes(afterRetreat, final, minArea).merges,
    separations: changes(previous, afterRetreat, minArea).separations });
    previous = final;
    owner = next;
    supply = stock;
    pressure = wet;
  }
  const lineage = previous.regions.map(() => new Set());
  for (let i = 0; i < count; i++) if (owner[i]) lineage[previous.labels[i]].add(owner[i]);
  return { seed, settings, lattice, sources, initial, owner, supply, pressure, advances, retreats, contactMap, history,
    material: previous, exposed: labelFrontSpace(owner, lattice, false), lineage: lineage.map((parents) => [...parents]) };
}

// Mid-edge contour extraction. At a saddle, draw around each occupied
// corner separately to preserve the diagnostic's diagonal escape route.
export function frontContours(mask, { width, height, step }) {
  const edges = [];
  const filled = (x, y) => x >= 0 && x < width && y >= 0 && y < height && Boolean(mask[y * width + x]);
  const vertex = (x, y) => ({ id: `${x}/${y}`, p: { x: x * step / 2, y: y * step / 2 } });
  for (let y = -1; y < height; y++) for (let x = -1; x < width; x++) {
    const corners = [filled(x, y), filled(x + 1, y), filled(x + 1, y + 1), filled(x, y + 1)];
    const crossing = corners.map((value, i) => value !== corners[(i + 1) % 4]);
    const count = crossing.filter(Boolean).length;
    if (!count) continue;
    const left = 2 * x + 1, top = 2 * y + 1;
    const points = [vertex(left + 1, top), vertex(left + 2, top + 1),
      vertex(left + 1, top + 2), vertex(left, top + 1)];
    if (count === 2) edges.push({ vertices: points.filter((_, i) => crossing[i]) });
    else corners.forEach((value, i) => {
      if (value) edges.push({ vertices: [points[(i + 3) % 4], points[i]] });
    });
  }
  return traceGraph(edges).paths.map(({ points }) => points);
}

export function footprintDifference(a, b) {
  let different = 0, union = 0;
  for (const [i, id] of a.owner.entries()) {
    const x = Math.floor((i % a.lattice.width + .5) * a.lattice.step / b.lattice.step);
    const y = Math.floor((Math.floor(i / a.lattice.width) + .5) * a.lattice.step / b.lattice.step);
    const other = b.owner[y * b.lattice.width + x];
    different += Number(Boolean(id) !== Boolean(other));
    union += Number(Boolean(id || other));
  }
  return { canvas: different / a.owner.length, union: different / (union || 1) };
}
