// Shared definitions extracted from the local research module of the same name.

import { count, grid, neighbours } from "./prototype-spatial.js";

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
