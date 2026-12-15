import { clamp, clearance, count, grid, mix, neighbours } from "./prototype-spatial.js";
import { raster } from "./structural-foundation.js";

function components(mask) {
  const labels = new Uint16Array(count), areas = [0], queue = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    if (!mask[i] || labels[i]) continue;
    const id = areas.length;
    queue[0] = i;
    labels[i] = id;
    let length = 1;
    for (let k = 0; k < length; k++) for (const j of neighbours(queue[k])) {
      if (!mask[j] || labels[j]) continue;
      labels[j] = id;
      queue[length++] = j;
    }
    areas.push(length);
  }
  return { labels, areas };
}

// Count events by overlap between successive masks. A disappearing island
// is a loss, not a separation, and an unrelated new island is not a merger.
export function compareOccupancy(before, after, minimum = 28) {
  const previous = components(before), next = components(after);
  const oldLinks = previous.areas.map(() => new Set()), newLinks = next.areas.map(() => new Set());
  let advance = 0, retreat = 0;
  for (let i = 0; i < count; i++) {
    const a = previous.labels[i], b = next.labels[i];
    if (!a && b) advance++;
    if (a && !b) retreat++;
    if (!a || !b || previous.areas[a] < minimum || next.areas[b] < minimum) continue;
    oldLinks[a].add(b);
    newLinks[b].add(a);
  }
  return {
    advance, retreat, merges: newLinks.filter((entries) => entries.size > 1).length,
    separations: oldLinks.filter((entries) => entries.size > 1).length,
  };
}

function opposingBanks(mask, pressure, cohesion) {
  const depth = clearance(mask), radius = mix(0.064, 0.041, cohesion);
  const cores = components(Uint8Array.from(depth, (d) => Number(d >= radius)));
  const reach = new Uint16Array(count), queue = [];
  for (let i = 0; i < count; i++) {
    const core = cores.labels[i];
    if (cores.areas[core] < 105) continue;
    reach[i] = core;
    queue.push(i);
  }
  // Extend ownership only through the existing occupied formation.
  for (let k = 0; k < queue.length; k++) for (const j of neighbours(queue[k])) {
    if (!mask[j] || reach[j]) continue;
    reach[j] = reach[queue[k]];
    queue.push(j);
  }
  const seams = new Map();
  for (let i = 0; i < count; i++) {
    if (!reach[i] || depth[i] > radius) continue;
    for (const j of neighbours(i)) {
      if (j <= i || !reach[j] || reach[i] === reach[j] || depth[j] > radius) continue;
      const id = [reach[i], reach[j]].sort((a, b) => a - b).join("/");
      if (!seams.has(id)) seams.set(id, new Set());
      seams.get(id).add(i); seams.get(id).add(j);
    }
  }
  const vulnerable = [...seams.values()].filter((s) => s.size >= 3 && s.size <= 38)
    .map((s) => ({ s, load: [...s].reduce((n, i) => n + pressure[i] + depth[i] * -2.1, 0) / s.size }))
    .sort((a, b) => b.load - a.load);
  return [...(vulnerable[0]?.load > mix(0.022, 0.20, cohesion) ? vulnerable[0].s : [])];
}

export function evolveFormations(scaffold, drive, reserve, tolerance) {
  const { owner, orientation, noise, cohesion, shares } = scaffold;
  const strength = raster((i, p) => {
    const local = noise(p.x * 5.6, p.y * 5.2, 2231) * 0.069 + noise(p.x * 21, p.y * 19, 2234) * 0.036;
    return drive[i] + local;
  });
  const grain = raster((_, p) => noise(p.x * 13, p.y * 15, 2242) * 0.5 + 0.5);
  const surface = raster((_, p) => noise(p.x * 4, p.y * 5, 2246) * 0.5 + 0.5);
  const conflict = raster((i) => {
    const id = owner[i], primary = shares[id][i];
    let peer = 0;
    for (let j = 0; j < shares.length; j++) {
      if (j === id) continue;
      const difference = (primary - shares[j][i]) / 0.070;
      peer = Math.max(peer, Math.exp(-difference * difference) * clamp((0.60 - tolerance[id][j]) * 3.4)
        * clamp(shares[j][i] * 3.7));
    }
    return peer;
  });
  let exposed = reserve.slice(), stress = new Float32Array(count);
  let occupied = Uint8Array.from(strength, (v, i) => Number(v - reserve[i] * 0.77 > mix(0.52, 0.46, cohesion)));
  const growth = new Uint8Array(count), retreat = new Uint8Array(count), ages = new Uint8Array(count);
  const history = [];
  for (let pass = 1; pass <= 26; pass++) {
    const lifted = occupied.slice(), next = occupied.slice(), dry = exposed.slice(), load = stress.slice();
    let anyGrowth = false, anyRetreat = false;
    for (let i = 0; i < count; i++) {
      let contacts = 0, tie = 0, resistance = 0, exchange = 0;
      for (const j of neighbours(i)) {
        const horizontal = Math.abs(i - j) === 1;
        const t = Math.cos(orientation[i] + (horizontal ? 0 : Math.PI / 2));
        const direction = 0.48 + 0.52 * t * t;
        if (occupied[j]) {
          contacts++;
          tie += direction * (tolerance[owner[i]][owner[j]] - 0.31);
          resistance = Math.max(resistance, 1 - tolerance[owner[i]][owner[j]]);
        }
        exchange += direction * (exposed[j] - exposed[i]) * (occupied[j] ? 0.48 : 1);
      }
      const open = 1 - contacts / 4;
      dry[i] = clamp(exposed[i] + 0.15 * exchange + 0.09 * (reserve[i] - exposed[i])
        + (occupied[i] ? -0.012 : 0.030) * open);
      const support = strength[i] - 0.74 * dry[i] - mix(0.281, 0.243, cohesion) + clamp(tie, -0.64, 1.9) * 0.035;
      const pressure = open * (0.11 + reserve[i] * 0.46 + 0.25 * dry[i] + resistance * 0.145)
        + (grain[i] - 0.5) * 0.07;
      const weather = conflict[i] * clamp((pass - 9) / 9);
      load[i] = occupied[i] ? clamp(stress[i] * 0.95 + pressure * 0.22 + weather * 0.18 - Math.max(0, support) * 0.45)
        : Math.max(0, stress[i] - 0.008);
      if (!occupied[i] && contacts && support > 0.005 + load[i] * 0.48) {
        next[i] = 1;
        growth[i] = pass;
        ages[i] = pass;
        anyGrowth = true;
      } else if (occupied[i] && contacts < 4 && pass - ages[i] > 3) {
        const x = i % grid.width;
        const alongX = Boolean(x && x < grid.width - 1 && occupied[i - 1] && occupied[i + 1]);
        const alongY = Boolean(occupied[i - grid.width] && occupied[i + grid.width]);
        // Opposing exposed banks concentrate stress at a narrow neck.
        // Broad transitions retain support from a third occupied side.
        const neck = contacts === 2 && (alongX || alongY);
        const release = load[i] + weather * 0.38 + (surface[i] - 0.5) * 0.11 - Math.max(0, support) * 0.62
          + (neck ? 0.10 + dry[i] * 0.32 : 0);
        if (release > 0.15 && support < (neck ? 0.24 : 0.18) + weather * 0.45) {
          next[i] = lifted[i] = 0;
          retreat[i] = pass;
          anyRetreat = true;
        }
      }
    }
    if (pass === 19) {
      for (const i of opposingBanks(lifted, dry, cohesion)) {
        lifted[i] = next[i] = 0;
        dry[i] = Math.max(dry[i], 0.37);
        load[i] = Math.max(load[i], 0.56);
        retreat[i] = pass;
        anyRetreat = true;
      }
    }
    const removed = anyRetreat ? compareOccupancy(occupied, lifted) : { retreat: 0, separations: 0 };
    const added = anyGrowth ? compareOccupancy(lifted, next) : { advance: 0, merges: 0 };
    history.push({ pass, advance: added.advance, retreat: removed.retreat, merges: added.merges, separations: removed.separations });
    occupied = next;
    exposed = dry;
    stress = load;
  }
  const final = components(occupied);
  const raw = raster((i) => {
    const response = strength[i] - 0.74 * exposed[i] - mix(0.281, 0.243, cohesion) - stress[i] * 0.16;
    return final.areas[final.labels[i]] >= 24 ? Math.max(0.012, response) : Math.min(-0.012, response);
  });
  const activity = raster((i, p) => clamp(0.35 + strength[i] * 0.29 - exposed[i] * 0.46
    + noise(p.x * 6.3, p.y * 7.2, 1216) * 0.26 + noise(p.x * 18.7, p.y * 16.2, 1217) * 0.10));
  return { ...scaffold, raw, quiet: exposed, reserve, drive: strength, activity, growth, retreat, stress, history,
    eventCounts: history.reduce((totals, h) => ({
      advance: totals.advance + h.advance, retreat: totals.retreat + h.retreat,
      merges: totals.merges + h.merges, separations: totals.separations + h.separations,
    }), { advance: 0, retreat: 0, merges: 0, separations: 0 }),
    coarse: { width: grid.width, height: grid.height },
  };
}
