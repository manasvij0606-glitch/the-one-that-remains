import { noiseFor } from "./comparison-foundations.js";
import { diagnoseMacro } from "./refined-foundation.js";
import { raster } from "./structural-foundation.js";
import { cell, clamp, clearance, coordinates, count, distance, frame, lerp, mix, neighbours, point, stream } from "./prototype-spatial.js";

export function growFormations(seed) {
  const noise = noiseFor(seed), r = stream(seed, "formation grammar");
  const cohesion = r(), centres = [];
  const total = 3 + Math.floor(r() * 3);
  for (let j = 0; j < total; j++) {
    let best;
    for (let k = 0; k < 96; k++) {
      const p = { x: mix(0.13, 1.37, r()), y: mix(0.13, 0.87, r()) };
      const near = centres.length ? Math.min(...centres.map((c) => distance(c.p, p))) : 0.35;
      if (near < 0.24 || near > 0.59) continue;
      const target = mix(0.49, 0.30, cohesion);
      const room = Math.min(p.x, 1.5 - p.x, p.y, 1 - p.y);
      const score = noise(p.x * 2.8, p.y * 3.4, 852) * 0.32 + r() * 0.25
        - Math.abs(near - target) * 0.95 + clamp(room * 4) * (j ? 0.12 : 0.28);
      if (score > (best?.score ?? -Infinity)) best = { p, score };
    }
    if (!best) continue;
    const primary = j === 0, fragment = j >= 3 && r() < 0.53;
    centres.push({ p: best.p, angle: r() * Math.PI, width: mix(0.17, 0.29, r()) * (primary ? 1.18 : fragment ? 0.66 : 1),
      ratio: mix(0.47, 0.91, r()), strength: primary ? mix(0.90, 1.03, r()) : fragment ? 0.53 : mix(0.63, 0.90, r()),
      pigment: Math.floor(r() * 5) });
  }
  const ties = centres.map(() => new Float32Array(centres.length));
  const passages = [];
  for (const [j, a] of centres.entries()) for (let k = j + 1; k < centres.length; k++) {
    const b = centres[k], gap = distance(a.p, b.p);
    const affinity = clamp(cohesion * 0.93 + r() * 0.63 - gap * 0.45);
    ties[j][k] = ties[k][j] = affinity;
    if (gap > 0.60 || affinity > 0.48 || passages.length >= 3) continue;
    const theta = Math.atan2(b.p.y - a.p.y, b.p.x - a.p.x);
    passages.push({ p: lerp(a.p, b.p, mix(0.39, 0.61, r())), angle: theta + Math.PI / 2 + mix(-0.47, 0.47, r()),
      width: mix(0.115, 0.26, r()), height: mix(0.034, 0.076, r()), pressure: mix(0.12, 0.27, r()) });
  }
  const pockets = centres.filter(() => r() < 0.43).map((c) => ({
    p: frame(c.p, c.angle, c.width * mix(-0.65, 0.65, r()), c.width * mix(0.26, 0.62, r())),
    angle: c.angle + mix(-0.82, 0.82, r()), width: mix(0.055, 0.14, r()), height: mix(0.029, 0.071, r()),
    pressure: mix(0.28, 0.46, r()),
  }));
  const owner = new Uint8Array(count), orientation = new Float32Array(count);
  const shares = centres.map(() => new Float32Array(count)), quiet = new Float32Array(count);
  const signal = raster((i, p) => {
    const q = { x: p.x + noise(p.x * 4.9, p.y * 4.5, 855) * 0.103, y: p.y + noise(p.x * 4.3, p.y * 4.8, 856) * 0.106 };
    let a = 0, b = 0, first = 0, second = 0, dx = 0, dy = 0;
    for (const [j, c] of centres.entries()) {
      const z = coordinates(q, c.p, c.angle);
      const e = c.strength * Math.exp(-0.56 * ((z.x / c.width) ** 2 + (z.y / (c.width * c.ratio)) ** 2));
      shares[j][i] = e;
      if (e > a) { b = a; second = first; a = e; first = j; }
      else if (e > b) { b = e; second = j; }
      dx += e * Math.cos(c.angle * 2);
      dy += e * Math.sin(c.angle * 2);
    }
    quiet[i] = Math.max(0, ...[...passages, ...pockets].map((opening) => {
      const z = coordinates(q, opening.p, opening.angle);
      return opening.pressure * Math.exp(-0.73 * ((z.x / opening.width) ** 2 + (z.y / opening.height) ** 2));
    }));
    const affinity = ties[first][second];
    const contest = clamp(1 - (a - b) / 0.21) * Math.min(0.32, b);
    // When similarly strong fronts compete, incompatibility leaves an
    // exposed interface. The width depends on their support gradient.
    const seamOffset = (a - b) / (0.038 + 0.034 * (1 - cohesion));
    const seam = Math.exp(-seamOffset * seamOffset);
    quiet[i] = Math.max(quiet[i], seam * clamp((0.49 - affinity) * 2.45) * clamp(b * 3.7)
      * (0.41 + noise(p.x * 12, p.y * 12, 862) * 0.10));
    const detail = noise(q.x * 10.4, q.y * 12.7, 858) * 0.14 + noise(q.x * 26, q.y * 28, 859) * 0.061;
    const room = Math.min(p.x, 1.5 - p.x, p.y, 1 - p.y);
    orientation[i] = Math.atan2(dy, dx) * 0.5 + noise(p.x * 8, p.y * 7, 860) * 0.53;
    owner[i] = first;
    return a * 0.80 + b * 0.29 + contest * mix(-0.49, 0.49, affinity) + detail
      - quiet[i] - 0.22 * (1 - clamp(room / 0.082));
  });
  const ranked = Array.from(signal).sort((a, b) => b - a);
  const targetLevel = ranked[Math.floor(count * mix(0.37, 0.52, r()))];
  const threshold = Math.min(ranked[Math.floor(count * 0.28)], Math.max(targetLevel, mix(0.46, 0.24, cohesion)));
  let occupied = Uint8Array.from(signal, (v) => Number(v > threshold + 0.080));
  const age = new Uint8Array(count);
  // Each strong lobe starts its own front. A weak saddle fills only when a
  // compatible front can reach it. Pressure can also retire exposed tips.
  for (let pass = 1; pass <= 13; pass++) {
    const next = occupied.slice();
    for (let i = 0; i < count; i++) {
      let active = 0, affinity = 0;
      for (const j of neighbours(i)) if (occupied[j]) {
        active++;
        affinity += owner[i] === owner[j] ? 0.04 : (ties[owner[i]][owner[j]] - 0.32) * 0.12;
      }
      if (!occupied[i] && active && signal[i] - threshold + affinity * 0.22 > -0.009 + quiet[i] * 0.09) {
        next[i] = 1;
        age[i] = pass;
      } else if (occupied[i] && active < 2 && signal[i] < threshold + quiet[i] * 0.26) next[i] = 0;
    }
    occupied = next;
  }
  const components = diagnoseMacro(occupied);
  // Drop specks below a visible formation size. All substantial components
  // survive, irrespective of their rank or their distance to the largest.
  for (let i = 0; i < count; i++) if (!components.mass.ids[i]) occupied[i] = 0;
  const raw = raster((i) => occupied[i] ? Math.max(0.014, signal[i] - threshold) : Math.min(-0.014, signal[i] - threshold));
  const activity = raster((i, p) => clamp(0.46 + 0.58 * (signal[i] - threshold) - quiet[i] * 0.43
    + 0.34 * noise(p.x * 7, p.y * 6.2, 864) + 0.13 * noise(p.x * 18, p.y * 16, 865)));
  return { seed, noise, centres, passages, pockets, owner, orientation, quiet, raw, activity, shares, age, cohesion };
}

export function terrainFor(base, axes = [], network = [], { refined = false } = {}) {
  const { quiet, noise, activity, raw: previous } = base;
  const inside = Uint8Array.from(previous, (v) => Number(v > 0));
  const inward = clearance(inside), outward = clearance(inside.map((v) => 1 - v));
  const district = new Uint8Array(count), adjusted = previous.slice();
  const crease = new Uint8Array(count);
  for (const { points } of network) for (const p of points) {
    const i = cell(p);
    if (i >= 0) crease[i] = 1;
  }
  const ridge = clearance(crease.map((v) => 1 - v));
  const register = raster((i, p) => {
    let signal = -0.09, selected;
    for (const a of axes) {
      const q = coordinates(p, a.origin, a.angle);
      const t = q.x / a.length + 0.5;
      const rag = noise(p.x * 36, p.y * 36, 872 + a.id) * Math.max(0, Math.abs(t - 0.5) - 0.23) * 0.069;
      let v = Math.min(q.x + a.length * 0.5, a.length * 0.5 - q.x, -q.y, q.y + a.depth * (t > 0.55 ? a.step : 1));
      if (a.kind === "arc") {
        const theta = Math.atan2(q.y, q.x);
        v = Math.min(a.depth * 0.43 - Math.abs(Math.hypot(q.x, q.y) - a.length * 0.44), a.length * (theta + 1.93), a.length * (0.68 - theta));
      }
      if (v + rag > signal) { signal = v + rag; selected = a; }
    }
    if (selected && signal > 0 && (inside[i] || outward[i] < 0.045 && quiet[i] < 0.16 && previous[i] > -0.085)) {
      district[i] = selected.id + 1;
      if (selected.role === "advance" && previous[i] < 0) adjusted[i] += Math.min(0.074, signal * 2.7);
      if (selected.role === "retreat" && inward[i] < 0.043) adjusted[i] -= Math.min(0.074, signal * 3.4);
    } else if (Math.abs(inward[i] - outward[i]) < 0.047) {
      adjusted[i] += Math.exp(-ridge[i] * 73) * (noise(p.x * 24, p.y * 27, 881) * 0.074 + (activity[i] - 0.45) * 0.104 - quiet[i] * 0.15);
    }
    return signal;
  });
  if (refined) {
    const shaped = adjusted.slice();
    for (let i = 0; i < count; i++) {
      const distanceToShore = inward[i] - outward[i];
      if (Math.abs(distanceToShore) > 0.062) continue;
      const p = point(i), angle = base.orientation[i];
      const c = Math.cos(angle), s = Math.sin(angle);
      const u = p.x * c + p.y * s, v = p.y * c - p.x * s;
      const shoulder = noise(p.x * 9, p.y * 9, 891);
      const strata = noise(u * 12 + shoulder * 0.34, v * 25, 892);
      const wash = noise(p.x * 31, p.y * 34, 893);
      const creek = Math.max(0, quiet[i] - 0.11);
      // Cut into some banks at the scale of a small compartment, with
      // shorter steps mainly where those banks already expose strata.
      const cut = Math.min(0, shoulder + 0.16) * 0.099;
      const delta = cut + strata * (0.043 - 0.038 * shoulder) + wash * 0.014;
      const lock = district[i] ? 0.36 : 1;
      adjusted[i] = shaped[i] + clamp(1 - Math.abs(distanceToShore) / 0.07) * lock
        * (delta - creek * 0.085);
    }
  }
  const mask = Uint8Array.from(adjusted, (v) => Number(v > 0));
  const a = clearance(mask), b = clearance(mask.map((v) => 1 - v));
  const shore = raster((i) => a[i] - b[i]);
  const coast = raster((i, p) => {
    const distanceWeight = refined ? 0.55 : 0.81;
    const grain = (noise(p.x * 44, p.y * 47, 895) * 0.013 + noise(p.x * 92, p.y * 87, 898) * 0.004)
      * (district[i] ? 0.37 : 1);
    const signalWeight = refined ? 0.45 : 0.19;
    return distanceWeight * shore[i] + signalWeight * clamp(adjusted[i] * 0.34, -0.11, 0.11)
      + grain * (refined ? 0.68 : 1);
  });
  return { shore, district, coast, adjusted, register, ridge };
}
