import { cell, clamp, clearance, coordinates, count, distance, frame, grid, mix, neighbours, point, stream } from "./prototype-spatial.js";
import { noiseFor } from "./comparison-foundations.js";
import { diagnoseMacro } from "./refined-foundation.js";

const directions = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

function spatialFields(seed, noise) {
  const r = stream(seed, "large spatial fields"), angle = r() * Math.PI;
  const activity = new Float32Array(count), direction = new Float32Array(count), reserve = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const p = point(i), q = coordinates(p, { x: 0.75, y: 0.50 }, angle);
    const x = q.x + noise(p.x * 3.1, p.y * 3.1, 2) * 0.09, y = q.y + noise(p.x * 4.1, p.y * 4.1, 3) * 0.09;
    const broad = noise(x * 2.8, y * 4.7, 11);
    const middle = noise(x * 8.8, y * 10.1, 18);
    const fine = noise(x * 23, y * 21, 19);
    const quiet = noise(x * 3.3, y * 4.1, 22);
    const edge = clamp(Math.min(p.x, 1.5 - p.x, p.y, 1 - p.y) / 0.11);
    reserve[i] = clamp((quiet - 0.18) * 1.27) * (0.64 + broad * 0.23);
    activity[i] = clamp((0.59 + 0.33 * broad + 0.19 * middle + 0.102 * fine - reserve[i] * 0.42) * mix(0.48, 1, edge));
    direction[i] = angle + 1.21 * noise(x * 4, y * 4, 31) + middle * 0.33;
  }
  return { activity, direction, reserve };
}

function pickStarts(seed, fields) {
  const r = stream(seed, "front origins"), starts = [];
  const total = 4 + Math.floor(r() * 3);
  for (let id = 0; id < total; id++) {
    const goal = id === 1 ? mix(0.26, 0.46, r()) : mix(0.25, 0.60, r());
    let best;
    for (let attempt = 0; attempt < 120; attempt++) {
      const p = { x: mix(0.18, 1.32, r()), y: mix(0.14, 0.86, r()) }, i = cell(p);
      const gap = Math.min(0.90, ...starts.map((other) => distance(other.p, p)));
      if (gap < 0.19) continue;
      const score = fields.activity[i] - (id ? Math.abs(gap - goal) * 0.62 : 0)
        - 0.15 * fields.reserve[i] + r() * 0.25;
      if (score > (best?.score ?? -Infinity)) best = { p, i, score };
    }
    if (!best) break;
    const rank = id < 2 ? mix(1.05, 1.32, r()) : mix(0.59, 1.02, r());
    starts.push({ ...best, id: id + 1, rank, phase: r() * Math.PI, pigment: Math.floor(r() * 5) });
  }
  return starts;
}

function planFrames(seed, { activity, direction, reserve }, starts) {
  const r = stream(seed, "early structural frames"), frames = [];
  for (let attempt = 0; attempt < 160 && frames.length < 8; attempt++) {
    const p = { x: mix(0.13, 1.37, r()), y: mix(0.11, 0.89, r()) }, i = cell(p);
    if (activity[i] < 0.42 || reserve[i] > 0.40 || frames.some((f) => distance(p, f.center) < 0.142)) continue;
    const nearest = Math.min(...starts.map(({ p: q }) => distance(q, p)));
    if (nearest < 0.087 || nearest > 0.27) continue;
    const angle = Math.round(direction[i] / (Math.PI / 2)) * Math.PI / 2 + mix(-0.06, 0.06, r());
    const width = mix(0.127, 0.246, r()), height = mix(0.092, 0.197, r());
    const polygon = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y]) => frame(p, angle, x * width / 2, y * height / 2));
    frames.push({ id: frames.length, center: p, angle, width, height, polygon, pigment: Math.floor(r() * 5),
      role: r() < 0.53 ? "interrupt" : "dock", gate: mix(-0.39, 0.37, r()) });
  }
  return frames;
}

function constraints(frames, noise) {
  const wall = new Uint8Array(count), docking = new Float32Array(count), support = new Int8Array(count).fill(-1);
  for (const f of frames) for (let i = 0; i < count; i++) {
    const p = point(i), q = coordinates(p, f.center, f.angle);
    const u = q.x / f.width, v = q.y / f.height;
    if (Math.abs(u) > 0.56 || Math.abs(v) > 0.57) continue;
    const edge = Math.max(Math.abs(u), Math.abs(v));
    const raggedEnd = -0.25 + 0.12 * noise(p.x * 34, p.y * 34, 33 + f.id);
    if (f.role === "interrupt" && edge < 0.49 && v > raggedEnd && Math.abs(u - f.gate) > 0.15) wall[i] = 1;
    if (f.role === "dock" && edge < 0.50 && (u < 0.25 || v < -0.12)) docking[i] = 0.16 + noise(p.x * 19, p.y * 19, 41) * 0.06;
    if (edge < 0.50) support[i] = f.id;
  }
  return { wall, docking, support };
}

function competition(seed, fields, starts, structures, noise) {
  const { activity, direction, reserve } = fields, { wall, docking } = structures;
  const owner = new Uint8Array(count), ages = new Uint8Array(count), blocked = new Uint8Array(count);
  const size = new Uint16Array(starts.length + 1);
  const contact = new Uint8Array(count);
  const r = stream(seed, "merge permissions"), compatibility = [];
  for (let i = 0; i <= starts.length; i++) compatibility.push(new Uint8Array(starts.length + 1));
  const tolerance = mix(0.34, 0.88, r());
  for (const a of starts) for (const b of starts) if (a.id < b.id) {
    compatibility[a.id][b.id] = compatibility[b.id][a.id] = Number(r() < tolerance);
  }
  for (const a of starts) for (let i = 0; i < count; i++) {
    if (!wall[i] && distance(point(i), a.p) < 0.028 + a.rank * 0.010) {
      owner[i] = a.id; size[a.id]++;
    }
  }
  const quota = count * mix(0.41, 0.53, r()), scores = new Float32Array(count);
  let area = size.reduce((a, b) => a + b, 0);
  const votes = new Float32Array(starts.length + 1);
  for (let tick = 1; tick <= 65 && area < quota; tick++) {
    const candidates = starts.map(() => []);
    for (let i = 0; i < count; i++) {
      if (owner[i]) continue;
      const x = i % grid.width, y = Math.floor(i / grid.width);
      votes.fill(0);
      let max = 0, winner = 0;
      for (const [dx, dy] of directions) {
        if (x + dx < 0 || x + dx >= grid.width || y + dy < 0 || y + dy >= grid.height) continue;
        const id = owner[i + dx + dy * grid.width];
        if (!id) continue;
        const alignment = Math.cos(2 * (direction[i] - Math.atan2(dy, dx)));
        const value = votes[id] += (dx && dy ? 0.56 : 1) * (0.83 + 0.34 * alignment);
        if (value > max) { max = value; winner = id; }
      }
      if (!winner) continue;
      if (wall[i]) { blocked[i] = 1; continue; }
      if (reserve[i] > 0.45 && activity[i] < 0.60) continue;
      let contest = false, gap = false;
      for (let j = 1; j < votes.length; j++) if (j !== winner && votes[j] > 0) {
        contest = true;
        if (!compatibility[winner][j]) gap = true;
      }
      const p = point(i), detail = noise(p.x * 42, p.y * 42, 51);
      if (gap && activity[i] + detail * 0.13 < 0.76) continue;
      const fitness = activity[i] + Math.min(4, max) * 0.073 + detail * 0.095 + docking[i]
        - reserve[i] * 0.37 + (contest ? 0.025 : 0);
      if (fitness < 0.45 + tick * 0.0011) continue;
      scores[i] = fitness;
      candidates[winner - 1].push(i);
    }
    let added = 0;
    for (const [j, list] of candidates.entries()) {
      const id = j + 1, limit = Math.round(45 * starts[j].rank);
      list.sort((a, b) => scores[b] - scores[a] || a - b);
      for (const i of list.slice(0, limit)) {
        if (area + added >= quota) break;
        owner[i] = id; ages[i] = tick; added++;
      }
    }
    area += added;
    if (!added) break;
  }
  for (let i = 0; i < count; i++) if (owner[i]) {
    for (const j of neighbours(i)) if (owner[j] && owner[j] !== owner[i]) { contact[i] = 1; break; }
  }
  return { owner, ages, blocked, contact };
}

function contactBands(owner) {
  const peer = new Uint8Array(count), reach = new Uint8Array(count);
  const queue = [];
  for (let i = 0; i < count; i++) if (owner[i]) {
    for (const j of neighbours(i)) if (owner[j] && owner[i] !== owner[j]) {
      peer[i] = owner[j]; reach[i] = 5; queue.push(i);
      break;
    }
  }
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k];
    if (reach[i] <= 1) continue;
    for (const j of neighbours(i)) if (!reach[j] && owner[i] === owner[j]) {
      reach[j] = reach[i] - 1; peer[j] = peer[i]; queue.push(j);
    }
  }
  return { peer, reach };
}

export function developedFoundation(seed, { useFrames = true } = {}) {
  const noise = noiseFor(seed);
  const fields = spatialFields(seed, noise), starts = pickStarts(seed, fields);
  const frames = useFrames ? planFrames(seed, fields, starts) : [];
  const structure = constraints(frames, noise);
  const growth = competition(seed, fields, starts, structure, noise);
  const band = contactBands(growth.owner);
  const occupied = Uint8Array.from(growth.owner, (v) => Number(v !== 0));
  const inner = clearance(occupied), outer = clearance(occupied.map((v) => 1 - v));
  const land = new Float32Array(count), density = new Float32Array(count), pigments = Array.from({ length: 5 }, () => new Float32Array(count));
  for (let i = 0; i < count; i++) {
    const p = point(i), rough = noise(p.x * 35, p.y * 35, 65);
    const signed = inner[i] - outer[i];
    const age = growth.ages[i];
    // The occupied set carries the formation topology. A falloff at its
    // boundary gives the existing contour pass a continuous scalar to trace.
    land[i] = clamp(0.42 + signed * 6.0 + rough * 0.065 * Number(!structure.wall[i]));
    density[i] = clamp(fields.activity[i] * 0.65 + Math.max(0, signed) * 1.26
      + 0.20 * noise(p.x * 12, p.y * 12, 71) - fields.reserve[i] * 0.26);
    if (!occupied[i] && signed < -0.035) continue;
    const id = growth.owner[i] || Math.max(0, ...[...neighbours(i)].map((j) => growth.owner[j]));
    if (!id) continue;
    const source = starts[id - 1];
    const pulse = noise(p.x * 10, p.y * 11, 74 + id) * 0.49 + rough * 0.14;
    const shift = pulse + 0.10 * Math.cos(age / 9 + source.phase);
    const primary = source.pigment;
    pigments[primary][i] = clamp(0.52 + shift + signed * 0.97);
    pigments[(primary + 1) % 5][i] = clamp(0.42 - shift * 0.92 + signed * 1.8);
    pigments[(primary + 3) % 5][i] = clamp(0.28 + density[i] * 0.34 + 0.25 * noise(p.x * 17, p.y * 17, 80)
      + growth.contact[i] * 0.08);
    if (band.peer[i]) {
      const otherPigment = starts[band.peer[i] - 1].pigment;
      const overlap = clamp(0.36 + band.reach[i] * 0.062 + rough * 0.16 - fields.reserve[i] * 0.48);
      pigments[otherPigment][i] = Math.max(pigments[otherPigment][i], overlap);
    }
  }
  const plates = [];
  const geometryEffect = new Int8Array(count);
  for (const f of frames) {
    const attach = new Float32Array(count).fill(0.16);
    let cells = 0;
    for (let i = 0; i < count; i++) {
      if (structure.support[i] !== f.id) continue;
      if (growth.blocked[i]) geometryEffect[i] = -1;
      if (!occupied[i]) continue;
      if (structure.docking[i]) geometryEffect[i] = 1;
      const p = point(i), q = coordinates(p, f.center, f.angle);
      const edge = Math.min(f.width / 2 - Math.abs(q.x), f.height / 2 - Math.abs(q.y));
      attach[i] = 0.42 + Math.min(edge * 6.1, inner[i] * 5.4);
      cells++;
    }
    if (cells >= 48) plates.push({ ...f, attach });
  }
  return {
    land, density, orientation: fields.direction, pigments, plates, intent: fields.activity, noise, quiet: fields.reserve,
    macro: { anchors: starts, links: [], cuts: [] },
    development: { ...growth, frames, geometryEffect, seamReach: band.reach },
    branches: [], roots: [], stops: [], joins: [], obstructions: [],
  };
}

export function formationTopology(footprint) {
  const macro = diagnoseMacro(footprint), inner = clearance(macro.mask), outer = clearance(macro.mask.map((v) => 1 - v));
  const groupsAt = (minimum) => diagnoseMacro(inner.map((d) => d - minimum)).mass;
  const cores = groupsAt(0.076).groups.map((g) => g.cells.reduce((a, b) => inner[b] > inner[a] ? b : a));
  const levels = [macro.mass, groupsAt(0.019), groupsAt(0.037), groupsAt(0.056)];
  const connections = { broad: 0, narrow: 0, weak: 0, detached: 0 };
  for (const [j, a] of cores.entries()) for (const b of cores.slice(j + 1)) {
    let band = -1;
    for (const [i, level] of levels.entries()) if (level.ids[a] && level.ids[a] === level.ids[b]) band = i;
    connections[band === 3 ? "broad" : band >= 1 ? "narrow" : band === 0 ? "weak" : "detached"]++;
  }
  const exposedPassages = Uint8Array.from(macro.mask, (v, i) => {
    const group = macro.exposed.groups[macro.exposed.ids[i] - 1];
    if (v || !group?.touchesFrame || outer[i] > 0.078) return 0;
    const x = i % grid.width, y = Math.floor(i / grid.width);
    return Number([[[1,0],[-1,0]],[[0,1],[0,-1]],[[1,1],[-1,-1]],[[1,-1],[-1,1]]].some((axis) =>
      axis.every(([dx, dy]) => {
        for (let j = 1; j <= 11; j++) {
          const a = x + dx*j, b = y + dy*j;
          if (a < 0 || a >= grid.width || b < 0 || b >= grid.height) return false;
          if (macro.mask[b * grid.width + a]) return true;
        }
        return false;
      })));
  });
  return { macro, inner, cores, connections, exposedPassages };
}
