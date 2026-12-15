import { cell, clamp, inside } from "./prototype-spatial.js";

export const schemaVersion = 1;

export function createElement({ id, layer, primitive, geometry, support, domainId, appearance, state, role }) {
  return {
    id, layer, primitive, geometry, support, domainId, role, appearance,
    state: { present: true, strength: 1, opacity: 1, ...state },
  };
}

export function createScene(seed, elements) {
  const sorted = [...elements].sort((a, b) => a.layer - b.layer || a.id.localeCompare(b.id));
  const byId = new Map(sorted.map((element) => [element.id, element]));
  if (byId.size !== sorted.length) throw new Error("Scene element IDs must be unique");
  return { version: schemaVersion, seed, elements: sorted, byId };
}

// Overrides are view state. Geometry and the authored state remain in scene.
export function resolveScene(scene, overrides = new Map()) {
  return scene.elements.map((element) => {
    const state = { ...element.state, ...overrides.get(element.id) };
    const alpha = state.present ? clamp(state.opacity) * clamp(state.strength) : 0;
    return { element, state, alpha };
  });
}

function distanceSquaredToSegment(p, a, b) {
  const x = b.x - a.x, y = b.y - a.y, squared = x * x + y * y;
  const t = squared ? clamp(((p.x - a.x) * x + (p.y - a.y) * y) / squared) : 0;
  return (p.x - a.x - t * x) ** 2 + (p.y - a.y - t * y) ** 2;
}

export function coversPoint(element, p) {
  const i = cell(p);
  if (i < 0 || (element.support && !element.support[i])) return false;
  if (element.primitive === "fill") return inside(p, element.geometry);
  if (element.primitive === "stroke") {
    const limit = (element.appearance.width / 2) ** 2;
    return element.geometry.some((path) => path.some((a, j) =>
      j + 1 < path.length && distanceSquaredToSegment(p, a, path[j + 1]) <= limit));
  }
  return false;
}

export function visibilityAt(resolved, id, point) {
  const index = resolved.findIndex(({ element }) => element.id === id);
  if (index < 0) return undefined;
  const target = resolved[index];
  let exposure = 1;
  for (let j = index + 1; j < resolved.length && exposure > 0; j++) {
    const above = resolved[j];
    if (above.alpha && coversPoint(above.element, point)) exposure *= 1 - above.alpha;
  }
  const coverage = Number(coversPoint(target.element, point));
  return { present: target.state.present, strength: target.state.strength, opacity: target.state.opacity,
    coverage, exposure, visibility: coverage * target.alpha * exposure };
}
