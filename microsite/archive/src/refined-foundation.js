import { cell, clamp, coordinates, count, distance, frame, grid, lerp, mix, neighbours, point, stream } from "./prototype-spatial.js";
import { noiseFor } from "./comparison-foundations.js";

function centres(seed, noise) {
  const random = stream(seed, "macro centres");
  const layout = random(), clustered = layout < 0.45;
  const total = 4 + Math.floor(random() * 2);
  const result = [];
  for (let j = 0; j < total; j++) {
    const gap = j < 3 ? mix(0.40, 0.55, random()) : mix(0.27, 0.43, random());
    let best;
    for (let k = 0; k < 68; k++) {
      const p = { x: mix(0.18, 1.32, random()), y: mix(0.13, 0.87, random()) };
      const near = Math.min(0.85, ...result.map((v) => distance(p, v.p)));
      const edge = Math.min(p.x, 1.5 - p.x, p.y, 1 - p.y);
      if (near < 0.21) continue;
      const previous = result.at(-1)?.p;
      const stagger = previous ? Math.min(0.26, Math.abs(previous.y - p.y)) : 0;
      const frameRoom = clamp(edge / 0.28);
      const score = (clustered ? -1.36 * Math.abs(near - gap) : 0.82 * Math.min(near, 0.63))
        + 0.17 * noise(p.x * 2.8, p.y * 2.8, 25) + 0.43 * stagger
        + (j ? 0.15 : 0.35) * frameRoom + random() * 0.24;
      if (score > (best?.score ?? -Infinity)) best = { p, score };
    }
    if (!best) break;
    const scale = j === 0 ? mix(1.06, 1.30, random()) : j === 1 ? mix(0.94, 1.21, random()) : mix(0.62, 1.04, random());
    const angle = random() * Math.PI, pigment = Math.floor(random() * 5);
    result.push({ id: j, p: best.p, angle, scale, pigment, lobes: Array.from({ length: 3 + Math.floor(random() * 2) }, (_, k) => {
      const a = k * 2.4 + mix(-0.61, 0.61, random()), offset = k ? scale * mix(0.083, 0.147, random()) : 0;
      return {
        p: frame(best.p, angle + a, offset, 0), angle: angle + mix(-1.53, 1.53, random()),
        w: scale * mix(0.134, 0.251, random()) * (k ? 0.86 : 1.20), h: scale * mix(0.072, 0.139, random()),
        power: mix(0.75, 1.10, random()), pigment: (pigment + k) % 5,
      };
    }) });
  }
  return { anchors: result, layout };
}

function passages(seed, anchors, layout) {
  const links = [], cuts = [];
  const r = stream(seed, "macro relationships");
  const candidates = anchors.flatMap((a, i) => anchors.slice(i + 1).map((b) => ({
    a, b, span: distance(a.p, b.p), draw: r(),
  }))).sort((a, b) => a.span - b.span);
  const allowance = layout < 0.27 ? 3 : layout < 0.68 ? 2 : 1;
  for (const { a, b, span, draw } of candidates) {
    if (span > 0.68 || links.length >= allowance || draw < 0.22) continue;
    // Nearby link midpoints compete for the same space. Some neighbours
    // keep their gap even when a link could otherwise fit.
    const theta = Math.atan2(b.p.y - a.p.y, b.p.x - a.p.x);
    const mid = frame(lerp(a.p, b.p, 0.5), theta, mix(-0.04, 0.04, r()), mix(-0.115, 0.115, r()));
    if (links.some((link) => distance(link.mid, mid) < 0.14)) continue;
    links.push({ a: a.p, b: b.p, mid, width: mix(0.024, 0.072, r()), strength: mix(0.53, 0.73, r()),
      pigments: [a.pigment, b.pigment] });
  }
  for (const { a, b, span } of candidates.slice(0, 6)) {
    if (span > 0.64 || cuts.length >= 3) continue;
    const theta = Math.atan2(b.p.y - a.p.y, b.p.x - a.p.x);
    const p = frame(lerp(a.p, b.p, mix(0.39, 0.62, r())), theta, 0, mix(-0.035, 0.035, r()));
    const link = links.find((l) => l.a === a.p && l.b === b.p);
    if ((link && distance(link.mid, p) < 0.065) || r() < 0.24) continue;
    if (anchors.some((anchor) => distance(anchor.p, p) < 0.107)) continue;
    cuts.push({ p, angle: theta + Math.PI / 2 + mix(-0.48, 0.48, r()), w: mix(0.10, 0.26, r()),
      h: mix(0.022, 0.060, r()), weight: mix(0.19, 0.36, r()) });
  }
  return { links, cuts };
}

const lobeAt = (q, lobe) => {
  const { x, y } = coordinates(q, lobe.p, lobe.angle);
  return lobe.power * Math.exp(-0.5 * ((x / lobe.w) ** 2 + (y / lobe.h) ** 2));
};

function segmentDistance(p, a, b) {
  const x = b.x - a.x, y = b.y - a.y;
  const t = clamp(((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y));
  return Math.hypot(p.x - a.x - t * x, p.y - a.y - t * y);
}

function plateCandidates(seed, anchors, land, density) {
  const plates = [];
  for (const anchor of anchors) {
    const r = stream(seed, "embedded rectilinear frame", anchor.id);
    const angle = Math.round(anchor.angle / (Math.PI / 2)) * Math.PI / 2 + mix(-0.055, 0.055, r());
    const quota = anchor.id < 2 ? 4 : 2;
    for (let j = 0; j < quota; j++) {
      let best;
      for (let k = 0; k < 35; k++) {
        const p = frame(anchor.p, angle, mix(-0.22, 0.22, r()), mix(-0.21, 0.21, r()));
        const i = cell(p);
        if (i < 0 || land[i] < 0.41 || plates.some((plate) => distance(plate.center, p) < 0.073)) continue;
        const w = anchor.scale * mix(0.10, 0.27, r()), h = anchor.scale * mix(0.085, 0.22, r());
        const points = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y]) => frame(p, angle, x * w / 2, y * h / 2));
        const samples = points.map((q) => land[cell(q)] ?? 0);
        const low = Math.min(...samples), high = Math.max(...samples);
        const score = 0.75 * (high - low) + 0.20 * density[i] + r() * 0.25;
        if (high > 0.48 && low < 0.72 && score > (best?.score ?? -Infinity)) {
          best = { id: plates.length, center: p, angle, width: w, height: h, polygon: points,
            pigment: r() < 0.62 ? anchor.pigment : Math.floor(r() * 5), score };
        }
      }
      if (best) plates.push(best);
    }
  }
  return plates;
}

export function refinedFoundation(seed) {
  const noise = noiseFor(seed), { anchors, layout } = centres(seed, noise);
  const { links, cuts } = passages(seed, anchors, layout);
  const lobes = anchors.flatMap((a) => a.lobes);
  const land = new Float32Array(count), orientation = new Float32Array(count), density = new Float32Array(count);
  const quiet = new Float32Array(count);
  const pigments = Array.from({ length: 5 }, () => new Float32Array(count));
  for (let i = 0; i < count; i++) {
    const p = point(i);
    const q = { x: p.x + 0.045 * noise(p.x * 6, p.y * 6, 3), y: p.y + 0.045 * noise(p.x * 6, p.y * 6, 4) };
    let high = 0, runnerUp = 0, route = 0, open = 0, x = 0, y = 0;
    for (const lobe of lobes) {
      const value = lobeAt(q, lobe);
      if (value > high) { runnerUp = high; high = value; }
      else runnerUp = Math.max(runnerUp, value);
      const w = value ** 3;
      x += Math.cos(2 * lobe.angle) * w; y += Math.sin(2 * lobe.angle) * w;
      pigments[lobe.pigment][i] = Math.max(pigments[lobe.pigment][i], value);
    }
    for (const link of links) {
      const d = Math.min(segmentDistance(q, link.a, link.mid), segmentDistance(q, link.mid, link.b));
      const signal = link.strength * Math.exp(-0.5 * (d / link.width) ** 2);
      route = Math.max(route, signal);
      // The connected strip inherits colour from its neighbours, with an
      // uneven handoff near the midpoint, so it can read through the fills.
      const a = distance(q, link.a), b = distance(q, link.b);
      const pigment = link.pigments[Number(a - b + 0.07 * noise(q.x * 13, q.y * 13, 53) > 0)];
      pigments[pigment][i] = Math.max(pigments[pigment][i], signal * 0.94);
    }
    for (const cut of cuts) {
      const local = coordinates(q, cut.p, cut.angle);
      const v = cut.weight * Math.exp(-0.5 * ((local.x / cut.w) ** 2 + (local.y / cut.h) ** 2));
      open = Math.max(open, v);
    }
    const broad = noise(q.x * 10, q.y * 10, 42), detail = noise(q.x * 34, q.y * 34, 43);
    const core = Math.max(0.85 * high + 0.12 * runnerUp, route);
    const edge = clamp(Math.min(p.x, 1.5 - p.x, p.y, 1 - p.y) / 0.1);
    quiet[i] = open;
    land[i] = clamp((core - open + (0.14 * broad + 0.065 * detail) * clamp(core / 0.38)) * mix(0.72, 1, edge));
    density[i] = clamp(0.47 * high + 0.25 * runnerUp + 0.47 * noise(q.x * 7, q.y * 7, 49) + 0.16 - 0.7 * open);
    orientation[i] = Math.atan2(y, x) * 0.5 + 0.20 * broad;
    for (let j = 0; j < pigments.length; j++) {
      pigments[j][i] = clamp(0.67 * pigments[j][i] + 0.22 * land[i] + 0.23 * noise(q.x * 11, q.y * 11, 60 + j) - 0.55 * open);
    }
  }
  const plates = plateCandidates(seed, anchors, land, density);
  for (const plate of plates) {
    const base = land.slice();
    const attach = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const p = point(i), q = coordinates(p, plate.center, plate.angle);
      const dx = Math.abs(q.x) - plate.width * 0.5, dy = Math.abs(q.y) - plate.height * 0.5;
      const rect = -Math.hypot(Math.max(0, dx), Math.max(0, dy)) - Math.min(0, Math.max(dx, dy));
      const contact = base[i] - 0.32 + noise(p.x * 28, p.y * 28, 117) * 0.078 - quiet[i] * 0.22;
      const contribution = Math.min(rect * 6, contact);
      attach[i] = 0.42 + contribution;
      if (contribution > 0) land[i] = Math.max(land[i], 0.42 + contribution * 0.84);
    }
    // The geometry pass clips this plate and its subdivisions to the
    // attached footprint, preserving the straight edge where the fields meet.
    plate.attach = attach;
  }
  return { land, orientation, density, pigments, plates, intent: land, noise, quiet,
    macro: { anchors, links, cuts }, branches: [], roots: [], stops: [], joins: [], obstructions: [] };
}

function components(mask, occupied, minimum) {
  const ids = new Uint16Array(count), visited = new Uint8Array(count), groups = [];
  for (let i = 0; i < count; i++) {
    if (visited[i] || Boolean(mask[i]) !== occupied) continue;
    const queue = [i];
    let touchesFrame = false;
    visited[i] = 1;
    for (let j = 0; j < queue.length; j++) {
      const k = queue[j], col = k % grid.width;
      if (col === 0 || col === grid.width - 1 || k < grid.width || k >= count - grid.width) touchesFrame = true;
      for (const next of neighbours(k)) {
        if (visited[next] || Boolean(mask[next]) !== occupied) continue;
        visited[next] = 1; queue.push(next);
      }
    }
    if (queue.length >= minimum) groups.push({ area: queue.length, touchesFrame, cells: queue });
  }
  groups.sort((a, b) => b.area - a.area);
  for (const [i, group] of groups.entries()) for (const k of group.cells) ids[k] = i + 1;
  return { groups, ids };
}

export function diagnoseMacro(footprint) {
  const mask = Uint8Array.from(footprint, (value) => Number(value > 0));
  const mass = components(mask, true, 32), exposed = components(mask, false, 32);
  const occupied = mask.reduce((a, b) => a + b, 0);
  return { mask, mass, exposed, occupied: occupied / count,
    largest: (mass.groups[0]?.area ?? 0) / Math.max(1, occupied),
    holes: exposed.groups.filter((g) => !g.touchesFrame).length };
}
