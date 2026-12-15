import { cell, clamp, coordinates, count, distance, footprint, frame, grid, mix, point, stream } from "./prototype-spatial.js";

export const modes = [
  { id: "field", label: "A · Field-driven", description: "Overlapping warped fields define the broad masses and active corridors." },
  { id: "growth", label: "B · Growth-driven", description: "Competing fronts deposit material, split and encounter constructions as they advance." },
  { id: "hybrid", label: "C · Hybrid", description: "Broad fields steer local fronts and regulate their reach. The fronts deposit the formations." },
];

export function noiseFor(seed) {
  const key = Math.floor(stream(seed, "noise lattice")() * 4294967296);
  const sample = (x, y, z) => {
    let h = key ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b9);
    h = Math.imul(h ^ h >>> 16, 0x21f0aaad);
    h = Math.imul(h ^ h >>> 15, 0x735a2d97);
    return ((h ^ h >>> 15) >>> 0) / 2147483648 - 1;
  };
  return (x, y, z = 0) => {
    const a = Math.floor(x), b = Math.floor(y);
    const u = x - a, v = y - b;
    const s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
    return mix(mix(sample(a, b, z), sample(a + 1, b, z), s),
      mix(sample(a, b + 1, z), sample(a + 1, b + 1, z), s), t);
  };
}

function border(p) {
  return clamp(Math.min(p.x + 0.018, 1.518 - p.x, p.y + 0.018, 1.018 - p.y) / 0.12);
}

function intent(seed, noise) {
  const r = stream(seed, "macro fields");
  const angle = mix(-1.0, 0.92, r());
  const center = { x: mix(0.51, 0.98, r()), y: mix(0.36, 0.63, r()) };
  const knots = Array.from({ length: 8 }, (_, i) => {
    const off = i < 4 ? (i - 1.55) * mix(0.19, 0.24, r()) : mix(-0.56, 0.57, r());
    return {
      p: frame(center, angle, off, i < 4 ? mix(-0.125, 0.125, r()) : mix(-0.33, 0.32, r())),
      angle: angle + mix(-1.0, 1.0, r()), w: mix(0.16, 0.34, r()), h: mix(0.07, 0.17, r()),
      power: i < 4 ? mix(0.78, 1.15, r()) : mix(0.38, 0.82, r()),
    };
  });
  const land = new Float32Array(count), orientation = new Float32Array(count), density = new Float32Array(count);
  const pigments = Array.from({ length: 5 }, () => new Float32Array(count));
  for (let i = 0; i < count; i++) {
    const p = point(i);
    const q = { x: p.x + 0.10 * noise(p.x * 4, p.y * 4, 3), y: p.y + 0.10 * noise(p.x * 4, p.y * 4, 4) };
    let high = 0, sum = 0, dx = 0, dy = 0;
    for (const [j, k] of knots.entries()) {
      const v = coordinates(q, k.p, k.angle);
      const e = k.power * Math.exp(-0.5 * ((v.x / k.w) ** 2 + ((v.y + 0.024 * Math.sin(v.x * 8)) / k.h) ** 2));
      high = Math.max(high, e); sum += e;
      dx += Math.cos(2 * k.angle) * e; dy += Math.sin(2 * k.angle) * e;
      pigments[j % 5][i] = Math.max(pigments[j % 5][i], e);
    }
    const small = noise(q.x * 22, q.y * 22, 10) * 0.15 + noise(q.x * 54, q.y * 54, 13) * 0.07;
    const folds = noise(q.x * 8, q.y * 8, 14) * 0.26;
    land[i] = clamp((0.70 * high + 0.19 * Math.min(2.8, sum) + folds + small) * mix(0.55, 1, border(p)));
    density[i] = clamp(0.48 * land[i] + 0.58 * noise(p.x * 5, p.y * 5, 12) + 0.28);
    orientation[i] = 0.5 * Math.atan2(dy, dx) + 0.35 * noise(q.x * 5, q.y * 5, 16);
    for (const [j, values] of pigments.entries()) {
      values[i] = clamp(0.65 * values[i] + 0.29 * land[i] + 0.26 * noise(q.x * 9, q.y * 9, 20 + j) + small);
    }
  }
  return { land, orientation, density, pigments };
}

function rectangle(center, angle, w, h) {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => frame(center, angle, x * w / 2, y * h / 2));
}

function makePlate(center, heading, random, i, extent = 1) {
  // Architectural axes are snapped locally. Different groups retain
  // different angles, and inherit the axes for their finer divisions.
  const angle = Math.round(heading / (Math.PI / 2)) * Math.PI / 2 + mix(-0.041, 0.041, random());
  const width = mix(0.09, 0.28, random()) * extent, height = mix(0.065, 0.25, random()) * extent;
  return { center, angle, width, height, pigment: Math.floor(random() * 5), id: i, polygon: rectangle(center, angle, width, height) };
}

function fieldPlates(seed, fields) {
  const r = stream(seed, "field construction sites");
  const plates = [];
  for (let j = 0; j < 16; j++) {
    let best;
    for (let attempt = 0; attempt < 48; attempt++) {
      const p = { x: mix(0.08, 1.42, r()), y: mix(0.08, 0.92, r()) };
      if (plates.some((x) => distance(p, x.center) < 0.065)) continue;
      const i = cell(p), land = fields.land[i];
      const rank = 0.74 * (1 - Math.abs(land - (j % 3 ? 0.69 : 0.49))) + 0.22 * fields.density[i] + 0.15 * r();
      if (rank > (best?.rank ?? -Infinity)) best = { p, i, rank };
    }
    if (best) plates.push(makePlate(best.p, fields.orientation[best.i], r, j));
  }
  return plates;
}

function localGrowth(seed, noise, fields, guided) {
  const random = stream(seed, "growth founders");
  const land = new Float32Array(count), orientation = new Float32Array(count);
  const density = new Float32Array(count), owner = new Int16Array(count).fill(-1), barrier = new Int16Array(count).fill(-1);
  const pigments = Array.from({ length: 5 }, () => new Float32Array(count));
  const branches = [], stops = [], plates = [], joins = [], obstructions = [], roots = [];
  const tips = [];
  let nextId = 0;
  const spawn = (origin, angle, life, group, depth, parent = -1) => {
    const id = nextId++;
    tips.push({ p: origin, id, parent, angle, group, depth, life, total: life, points: [origin], r: stream(seed, "front", id) });
  };
  const groups = 3 + Math.floor(random() * 2);
  for (let j = 0; j < groups; j++) {
    let best;
    for (let i = 0; i < 48; i++) {
      const p = { x: mix(0.16, 1.34, random()), y: mix(0.16, 0.84, random()) };
      const clearance = Math.min(0.62, ...roots.map((q) => distance(p, q)));
      const score = guided ? fields.land[cell(p)] + 0.43 * clearance + random() * 0.14
        : 0.68 * clearance - 0.21 * distance(p, { x: 0.75, y: 0.5 }) + 0.16 * random();
      if (clearance > 0.13 && score > (best?.score ?? -Infinity)) best = { p, score };
    }
    if (!best) continue;
    roots.push(best.p);
    const a = guided ? fields.orientation[cell(best.p)] + mix(-0.35, 0.35, random()) : random() * Math.PI;
    spawn(best.p, a, 43 + Math.floor(random() * 30), j, 0);
    spawn(best.p, a + Math.PI + mix(-0.25, 0.25, random()), 36 + Math.floor(random() * 29), j, 0);
  }
  function deposit(tip) {
    const { p, angle } = tip, k = cell(p);
    if (k < 0) return;
    const n = noise(p.x * 11, p.y * 11, 6 + tip.group);
    const radius = (tip.depth ? 0.062 : 0.109) * mix(0.65, 1.34, tip.life / tip.total) * (0.92 + n * 0.38);
    const area = Math.ceil(radius * 1.5 / grid.step);
    const cx = k % grid.width, cy = Math.floor(k / grid.width);
    const shade = (tip.group + Number(tip.depth > 0) + Math.floor(tip.total / 17)) % 5;
    for (let y = Math.max(0, cy - area); y <= Math.min(grid.height - 1, cy + area); y++) {
      for (let x = Math.max(0, cx - area); x <= Math.min(grid.width - 1, cx + area); x++) {
        const i = y * grid.width + x, q = point(i);
        const v = coordinates(q, p, angle);
        const d = Math.hypot(v.x / 1.32, v.y) / radius;
        if (d > 1.37) continue;
        const signal = clamp((1 - d * 0.76) * mix(0.65, 1, border(q)) + 0.16 * noise(q.x * 33, q.y * 33, tip.group + 40));
        if (signal > land[i]) { land[i] = signal; orientation[i] = angle; }
        density[i] = clamp(density[i] + signal * 0.058);
        pigments[shade][i] = Math.max(pigments[shade][i], signal);
      }
    }
    owner[k] = tip.id;
  }
  for (let tick = 0; tick < 82; tick++) {
    for (const tip of tips.slice()) {
      if (tip.life <= 0) continue;
      const { p, r, angle, id, group, depth } = tip;
      deposit(tip);
      const age = tip.total - tip.life;
      if (age > 5 && tick % 7 === group && plates.length < 15 && r() < (depth ? 0.13 : 0.30)) {
        const center = frame(p, angle, mix(0.005, 0.075, r()), mix(-0.1, 0.10, r()));
        if (border(center) > 0.43 && !plates.some((plate) => distance(plate.center, center) < 0.08)) {
          const plate = makePlate(center, angle, r, plates.length, mix(0.60, 1.16, r()));
          plates.push(plate);
          for (const i of footprint(plate.polygon)) barrier[i] = id;
        }
      }
      if (age > 8 && tick % 6 === group && depth < 2 && tips.length < 29 && r() < (depth ? 0.19 : 0.40)) {
        spawn(p, angle + (r() < 0.5 ? -1 : 1) * mix(0.46, 1.34, r()), 14 + Math.floor(r() * 26), group, depth + 1, id);
      }
      const bend = noise(p.x * 8, p.y * 8, id + 49) * 0.48 + mix(-0.16, 0.16, r());
      let best, encounter, obstruction;
      for (const turn of [0, -0.34, 0.34, -0.71, 0.71]) {
        const a = angle + bend + turn, q = frame(p, a, 0.0136, 0), k = cell(q);
        if (k < 0 || border(q) < 0.24) continue;
        if (owner[k] > -1 && owner[k] !== id && owner[k] !== tip.parent && age > 6) {
          encounter ??= point(k);
          continue;
        }
        if (barrier[k] >= 0 && barrier[k] !== id && barrier[cell(p)] < 0) {
          obstruction ??= point(k);
          continue;
        }
        const score = -0.24 * Math.abs(turn) - 0.24 * land[k] + noise(q.x * 19, q.y * 19, id) * 0.14
          + (guided ? fields.land[k] * 0.58 + 0.19 * Math.cos(2 * (a - fields.orientation[k])) : 0);
        if (score > (best?.score ?? -Infinity)) best = { p: q, a, k, score };
      }
      if (obstruction) obstructions.push(obstruction);
      const weak = guided && age > 14 && best && fields.land[best.k] < 0.23 && r() < 0.24;
      if (!best || weak) {
        tip.life = 0;
        stops.push(p);
        if (!weak && encounter) {
          joins.push(encounter);
          tip.points.push(encounter);
        }
        continue;
      }
      tip.angle = best.a;
      tip.p = best.p;
      tip.points.push(best.p);
      tip.life--;
    }
  }
  for (const tip of tips) if (tip.points.length > 3) branches.push({ points: tip.points, depth: tip.depth });
  // The advecting field in C guides the agents, but deposited material
  // defines occupancy in both growth modes.
  for (let i = 0; i < count; i++) density[i] = clamp(density[i] * 0.66 + 0.28 * land[i] + (guided ? fields.density[i] * 0.13 : 0));
  return { land, orientation, density, pigments, branches, roots, stops, joins, obstructions, plates };
}

export function foundation(seed, mode) {
  const noise = noiseFor(seed);
  const fields = mode === "growth" ? null : intent(seed, noise);
  if (mode === "field") return { ...fields, intent: fields.land, plates: fieldPlates(seed, fields), branches: [], roots: [], stops: [], joins: [], obstructions: [], noise };
  const growth = localGrowth(seed, noise, fields, mode === "hybrid");
  return { ...growth, intent: fields?.land ?? growth.density, noise };
}
