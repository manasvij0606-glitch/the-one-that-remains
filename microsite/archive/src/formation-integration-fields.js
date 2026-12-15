import { growFormations, terrainFor } from "./hierarchy-formation.js";
import { raster } from "./structural-foundation.js";
import { cell, clamp, clearance, coordinates, count, distance, frame, grid, mix, neighbours, stream } from "./prototype-spatial.js";
import { diagnoseMacro } from "./refined-foundation.js";
import { evolveFormations } from "./formation-evolution.js";

export function developFronts(seed, { adaptive = false } = {}) {
  // Use Hierarchy's site grammar, warped supports, orientations and initial
  // reservations. Its occupancy mask is deliberately outside this process.
  const scaffold = growFormations(seed);
  const { noise, shares, centres, owner, orientation, cohesion } = scaffold;
  const r = stream(seed, "front persistence");
  const budgets = centres.map((_, i) => (i ? mix(0.85, 1.21, r()) : mix(1.07, 1.27, r())));
  const tolerance = centres.map((_, i) => centres.map((_, j) =>
    i === j ? 1 : stream(seed, "pair cohesion", Math.min(i, j), Math.max(i, j))() * 0.39 + cohesion * 0.67));
  // Form permission for widening an existing saddle from its two adjoining
  // centres. A varying cross-section gives the fronts different amounts
  // of room to meet. The growth pass still has to reach and occupy it.
  const overlaps = [];
  for (const [i, a] of centres.entries()) for (let j = i + 1; j < centres.length; j++) {
    const b = centres[j], span = distance(a.p, b.p), affinity = tolerance[i][j];
    if (span > 0.56 || affinity < 0.32) continue;
    const heading = Math.atan2(b.p.y - a.p.y, b.p.x - a.p.x);
    overlaps.push({ p: frame(a.p, heading, span * mix(0.36, 0.64, r()), 0), angle: heading,
      reach: span * 0.61, width: mix(0.053, 0.123, affinity), strength: mix(0.088, 0.20, affinity) });
  }
  const drive = raster((i, p) => {
    const lead = shares[owner[i]][i];
    let neighbor = 0;
    for (const [j, field] of shares.entries()) {
      if (j === owner[i]) continue;
      neighbor = Math.max(neighbor, field[i] * tolerance[owner[i]][j]);
    }
    const curl = noise(p.x * 8.4, p.y * 9.9, 1200) * 0.137 + noise(p.x * 32, p.y * 34, 1205) * 0.044;
    let swell = 0;
    for (const joint of overlaps) {
      const q = coordinates(p, joint.p, joint.angle);
      const bend = noise(p.x * 8.3, p.y * 8.4, 1209) * 0.042;
      const width = joint.width * (0.8 + 0.4 * Math.cos(q.x * 21));
      swell = Math.max(swell, joint.strength * Math.exp(-1.45 * ((q.x / joint.reach) ** 2 + ((q.y + bend) / width) ** 2)));
    }
    const margin = Math.min(p.x, 1.5 - p.x, p.y, 1 - p.y);
    return lead * budgets[owner[i]] + neighbor * 0.46 + curl + swell - 0.34 * (1 - clamp(margin / 0.113));
  });
  const reserve = raster((i, p) => {
    let pocket = 0;
    for (const b of scaffold.pockets) {
      const q = coordinates(p, b.p, b.angle);
      const d = Math.hypot(q.x / b.width, q.y / b.height);
      pocket = Math.max(pocket, b.pressure * Math.exp(-d * d * 2.1) * 0.72);
    }
    return clamp(scaffold.quiet[i] * 1.10 + pocket + Math.max(0, noise(p.x * 6, p.y * 7.2, 1211) - 0.18) * 0.27);
  });
  if (adaptive) return evolveFormations(scaffold, drive, reserve, tolerance);
  let exposed = reserve.slice();
  let occupied = Uint8Array.from(drive, (value, i) => Number(value - reserve[i] > mix(0.63, 0.54, cohesion)));
  const growth = new Uint8Array(count), retreat = new Uint8Array(count);
  const floor = mix(0.286, 0.253, cohesion);
  for (let pass = 0; pass < 24; pass++) {
    const next = occupied.slice();
    const dry = exposed.slice();
    for (let i = 0; i < count; i++) {
      let contact = 0, linkage = 0, exchange = 0;
      for (const j of neighbours(i)) {
        const horizontal = Math.abs(i - j) === 1;
        const flow = 0.56 + 0.44 * Math.cos(orientation[i] + (horizontal ? 0 : Math.PI / 2)) ** 2;
        if (occupied[j]) {
          contact++;
          linkage += (tolerance[owner[i]][owner[j]] - 0.38) * flow;
        }
        exchange += (exposed[j] - exposed[i]) * flow * (occupied[j] ? 0.42 : 1);
      }
      // A gap exchanges pressure readily with the exposed area around it.
      // Newly occupied neighbours can reduce that pressure or seal it off.
      dry[i] = clamp(exposed[i] + 0.13 * exchange + 0.095 * (reserve[i] - exposed[i])
        + (occupied[i] ? -0.018 : 0.018) * (1 - contact / 4));
      const net = drive[i] - dry[i] * 0.85 - floor + clamp(linkage, -0.8, 1.7) * 0.037;
      if (!occupied[i] && contact > 0 && net > -0.010) { next[i] = 1; growth[i] = pass + 1; }
      if (occupied[i] && contact < 4 && net < -0.044) { next[i] = 0; retreat[i] = pass + 1; }
    }
    occupied = next;
    exposed = dry;
  }
  const components = diagnoseMacro(occupied);
  const raw = raster((i) => {
    const net = drive[i] - exposed[i] * 0.85 - floor;
    return components.mass.ids[i] ? Math.max(0.016, net) : Math.min(-0.016, net);
  });
  const activity = raster((i, p) => clamp(0.30 + drive[i] * 0.34 + noise(p.x * 6.3, p.y * 7.2, 1216) * 0.29
    + noise(p.x * 18.7, p.y * 16.2, 1217) * 0.11 - exposed[i] * 0.38));
  return { ...scaffold, raw, quiet: exposed, reserve, drive, activity, growth, retreat };
}

export function resistanceFlow(base, terrain, guide, parents) {
  const { noise, quiet, orientation, drive } = base;
  const { shore, district } = terrain;
  const trace = new Uint8Array(count);
  for (const { points } of guide) for (const p of points) {
    const i = cell(p);
    if (i >= 0) trace[i] = 1;
  }
  const distance = clearance(trace.map((v) => 1 - v));
  const moisture = raster((i, p) => clamp(0.32 + noise(p.x * 8, p.y * 8.2, 1260) * 0.38
    + Math.exp(-distance[i] * 48) * 0.32 + quiet[i] * 0.31));
  const initial = raster((i, p) => clamp(0.38 + drive[i] * 0.29 - quiet[i] * 0.37 + noise(p.x * 14, p.y * 15, 1264) * 0.25));
  let retained = initial;
  for (let t = 0; t < 5; t++) {
    const next = retained.slice();
    for (let i = 0; i < count; i++) {
      const x = i % grid.width;
      for (const j of [x + 1 < grid.width ? i + 1 : -1, i + grid.width < count ? i + grid.width : -1]) {
        if (j < 0 || Math.min(shore[i], shore[j]) < -0.037) continue;
        const axis = j - i === 1 ? 0 : Math.PI / 2;
        const align = (Math.cos(orientation[i] - axis) ** 2 + Math.cos(orientation[j] - axis) ** 2) / 2;
        const gate = district[i] !== district[j] ? 0.16 : parents.labels[i] === parents.labels[j] ? 1 : 0.56;
        const flux = (retained[i] - retained[j]) * (0.12 + align * 0.88) * gate * Math.min(moisture[i], moisture[j]) * 0.225;
        next[i] -= flux;
        next[j] += flux;
      }
    }
    retained = next;
  }
  const transfer = retained.map((v, i) => v - initial[i]);
  return { retained, transfer, moisture, distance };
}

export function settledEdge(base, shaped, transport) {
  const { adjusted, shore, district, register } = shaped;
  const { transfer, moisture, distance } = transport;
  const revised = raster((i) => {
    if (Math.abs(shore[i]) > 0.052 || district[i] && Math.abs(register[i]) < 0.008) return adjusted[i];
    const flux = clamp(transfer[i] * 2.9, -0.062, 0.048);
    const depletion = Math.exp(-distance[i] * 71) * moisture[i] * base.quiet[i] * 0.28;
    return adjusted[i] + (flux - depletion) * clamp(1 - Math.abs(shore[i]) / 0.052);
  });
  const final = terrainFor({ ...base, raw: revised });
  return { ...shaped, coast: final.coast, shore: final.shore, adjusted: revised };
}
