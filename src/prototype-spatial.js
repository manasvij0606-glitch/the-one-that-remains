// Shared definitions extracted from the local research module of the same name.

export { seeds, size } from "./spatial-organisation.js";
export const grid = { width: 180, height: 120, step: 1 / 120 };
export const count = grid.width * grid.height;
export const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
export const mix = (a, b, t) => a + (b - a) * t;
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export const lerp = (a, b, t) => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) });

export const point = (i) => ({ x: (i % grid.width + 0.5) * grid.step, y: (Math.floor(i / grid.width) + 0.5) * grid.step });
export function cell(p) {
  const x = Math.floor(p.x / grid.step), y = Math.floor(p.y / grid.step);
  return x >= 0 && x < grid.width && y >= 0 && y < grid.height ? y * grid.width + x : -1;
}

export function stream(seed, ...keys) {
  let state = 2166136261;
  for (const char of JSON.stringify([seed, ...keys])) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ state >>> 15, state | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

export function* neighbours(i) {
  const x = i % grid.width;
  if (x) yield i - 1;
  if (x + 1 < grid.width) yield i + 1;
  if (i >= grid.width) yield i - grid.width;
  if (i + grid.width < count) yield i + grid.width;
}

// Chamfer clearance in world units, with diagonal steps.
export function clearance(mask) {
  const w = grid.width;
  const d = Float32Array.from(mask, (value) => value ? Infinity : 0);
  for (let i = 0; i < count; i++) {
    const x = i % w;
    if (x) d[i] = Math.min(d[i], d[i - 1] + 1);
    if (i < w) continue;
    d[i] = Math.min(d[i], d[i - w] + 1);
    if (x) d[i] = Math.min(d[i], d[i - w - 1] + Math.SQRT2);
    if (x + 1 < w) d[i] = Math.min(d[i], d[i - w + 1] + Math.SQRT2);
  }
  for (let i = count - 1; i >= 0; i--) {
    const x = i % w;
    if (x + 1 < w) d[i] = Math.min(d[i], d[i + 1] + 1);
    if (i + w >= count) continue;
    d[i] = Math.min(d[i], d[i + w] + 1);
    if (x) d[i] = Math.min(d[i], d[i + w - 1] + Math.SQRT2);
    if (x + 1 < w) d[i] = Math.min(d[i], d[i + w + 1] + Math.SQRT2);
  }
  return d.map((value) => value * grid.step);
}

export function frame(origin, angle, u, v) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: origin.x + u * c - v * s, y: origin.y + u * s + v * c };
}

export function coordinates(p, origin, angle) {
  return frame({ x: 0, y: 0 }, -angle, p.x - origin.x, p.y - origin.y);
}
