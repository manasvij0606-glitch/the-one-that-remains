export const wallSize = Object.freeze({ width: 1.5, height: 1 });

export const defaultParameters = Object.freeze({
  resolution: 144,
  coverage: 0.43,
  connectionStrength: 1,
  quietStrength: 1,
  edgeWarp: 1,
  divisionCount: 2,
});

function hash(value) {
  let state = 2166136261;
  for (const character of value) state = Math.imul(state ^ character.codePointAt(0), 16777619);
  return state >>> 0;
}

function stream(seed, name) {
  let state = hash(JSON.stringify([seed, name]));
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const mix = (a, b, t) => a + (b - a) * t;
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
const smooth = (t) => t * t * (3 - 2 * t);

function noise(x, y, salt) {
  const column = Math.floor(x);
  const row = Math.floor(y);
  const lattice = (i, j) => {
    let value = salt ^ Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1);
    value = Math.imul(value ^ (value >>> 15), 0x85ebca6b);
    return ((value ^ (value >>> 13)) >>> 0) / 2147483648 - 1;
  };
  const u = smooth(x - column);
  const v = smooth(y - row);
  return mix(mix(lattice(column, row), lattice(column + 1, row), u),
    mix(lattice(column, row + 1), lattice(column + 1, row + 1), u), v);
}

function makeLayout(seed) {
  const random = stream(seed, "layout");
  const between = (a, b) => mix(a, b, random());
  const center = { x: between(0.43, 1.07), y: between(0.32, 0.68) };
  const direction = between(-1.48, 1.48);
  const reach = between(0.44, 0.74) - 0.15 * Math.abs(Math.sin(direction));
  const anchors = [];
  function anchor(id, role, along, across, length, breadth, strength, turn) {
    const point = {
      id, role, length, breadth, strength, angle: direction + turn,
      x: clamp(center.x + along * Math.cos(direction) - across * Math.sin(direction), 0.11, 1.39),
      y: clamp(center.y + along * Math.sin(direction) + across * Math.cos(direction), 0.10, 0.90),
    };
    anchors.push(point);
    return point;
  }
  const bend = between(-0.19, 0.19);
  const side = random() < 0.5 ? -1 : 1;
  const core = anchor("core", "primary", 0, 0, between(0.26, 0.42), between(0.16, 0.27), 1.12, bend);
  const near = anchor("near", "primary", -reach * 0.48, bend, between(0.20, 0.34), between(0.11, 0.22), 0.94, -bend * 3);
  const far = anchor("far", "primary", reach * 0.53, -bend, between(0.19, 0.33), between(0.10, 0.19), 0.92, bend * 3);
  const branch = anchor("branch", "secondary", between(-0.23, 0.30), side * between(0.18, 0.34),
    between(0.15, 0.26), between(0.075, 0.14), 0.86, side * between(0.42, 1.05));
  const outer = anchor("outer", "secondary", -reach * between(0.72, 1.00), side * between(0.05, 0.25),
    between(0.13, 0.24), between(0.06, 0.13), 0.77, -side * between(0.15, 0.8));
  if (random() < 0.68) {
    anchor("opposite", "secondary", reach * between(0.23, 0.68), -side * between(0.19, 0.32),
      between(0.13, 0.23), between(0.07, 0.13), 0.82, -side * between(0.22, 0.95));
  }
  const fragmentCount = 2 + Math.floor(random() * 3);
  for (let index = 0; index < fragmentCount; index++) {
    const sign = index % 2 === 0 ? side : -side;
    anchor(`fragment-${index + 1}`, "fragment", between(-reach, reach), sign * between(0.28, 0.50),
      between(0.065, 0.14), between(0.038, 0.075), between(0.68, 0.83), between(-0.85, 0.85));
  }
  anchor("inlet", "quiet", between(-0.17, 0.22), -side * between(0.085, 0.23),
    between(0.12, 0.26), between(0.065, 0.115), between(0.27, 0.56), -side * between(0.85, 1.5));
  anchor("opening", "quiet", -reach * between(0.30, 0.80), side * between(0.10, 0.26),
    between(0.12, 0.23), between(0.06, 0.105), between(0.16, 0.42), side * between(0.55, 1.3));
  const links = [
    { from: core, to: near, weight: between(0.47, 0.61), width: between(0.044, 0.074) },
    { from: core, to: far, weight: between(0.43, 0.64), width: between(0.035, 0.073) },
    { from: core, to: branch, weight: between(0.36, 0.63), width: between(0.036, 0.067) },
    { from: near, to: outer, weight: between(0.36, 0.59), width: between(0.034, 0.062) },
  ];
  const arrangement = stream(seed, "extent");
  const extent = arrangement();
  if (extent < 0.46) {
    // Extend one influence toward the nearest edge, so the frame can interrupt the structure.
    const source = arrangement() < 0.5 ? near : far;
    const edges = [
      { distance: source.x, x: 0.025, y: source.y },
      { distance: wallSize.width - source.x, x: wallSize.width - 0.025, y: source.y },
      { distance: source.y, x: source.x, y: 0.025 },
      { distance: 1 - source.y, x: source.x, y: 0.975 },
    ];
    const edge = edges.sort((a, b) => a.distance - b.distance)[0];
    const extension = {
      id: "edge", role: "secondary", x: edge.x, y: edge.y, angle: direction + 0.9,
      length: mix(0.20, 0.34, arrangement()), breadth: mix(0.105, 0.17, arrangement()), strength: 0.94,
    };
    anchors.push(extension);
    links.push({ from: source, to: extension, weight: mix(0.46, 0.60, arrangement()), width: 0.060 });
  } else if (extent > 0.77) {
    anchor("counterpart", "secondary", reach * between(0.30, 0.80), -side * between(0.29, 0.45),
      between(0.22, 0.35), between(0.11, 0.16), 0.97, side * between(0.45, 1.1));
  }
  return { anchors, links };
}

function measureAnchor(x, y, anchor) {
  const dx = x - anchor.x;
  const dy = y - anchor.y;
  const cosine = Math.cos(anchor.angle);
  const sine = Math.sin(anchor.angle);
  const u = (dx * cosine + dy * sine) / anchor.length;
  const v = (-dx * sine + dy * cosine) / anchor.breadth;
  const distance = 0.56 * (u * u + v * v) + 0.44 * Math.max(u * u, v * v);
  return anchor.strength * Math.max(0, 1 - distance);
}

function measureLink(x, y, { from, to, width, weight }) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const t = clamp(((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy), 0, 1);
  const across = Math.hypot(x - from.x - t * dx, y - from.y - t * dy) / width;
  return weight * Math.max(0, 1 - across * across);
}

function makeField(seed, layout, parameters) {
  const columns = Math.max(12, Math.round(parameters.resolution));
  const rows = Math.round(columns / wallSize.width);
  const salt = hash(JSON.stringify([seed, "boundaries"]));
  const values = new Float32Array((columns + 1) * (rows + 1));
  const active = layout.anchors.filter((anchor) => anchor.role !== "quiet");
  const quiet = layout.anchors.filter((anchor) => anchor.role === "quiet");
  const patches = active.filter((anchor) => anchor.role !== "fragment")
    .map((anchor) => ({ anchor, values: new Float32Array(values.length) }));
  for (let row = 1; row < rows; row++) {
    for (let column = 1; column < columns; column++) {
      const x = column / columns * wallSize.width;
      const y = row / rows;
      const warp = parameters.edgeWarp;
      const wx = x + warp * (0.065 * noise(x * 4, y * 4, salt) + 0.023 * noise(x * 13, y * 13, salt + 1)
        + 0.009 * noise(x * 36, y * 36, salt + 5));
      const wy = y + warp * (0.068 * noise(x * 4, y * 4, salt + 2) + 0.025 * noise(x * 13, y * 13, salt + 3)
        + 0.008 * noise(x * 36, y * 36, salt + 6));
      let strongest = 0;
      let combined = 0;
      for (const anchor of active) {
        const strength = measureAnchor(wx, wy, anchor);
        strongest = Math.max(strongest, strength);
        combined += strength;
      }
      let corridor = 0;
      for (const link of layout.links) corridor = Math.max(corridor, measureLink(wx, wy, link));
      const recess = quiet.reduce((sum, anchor) => sum + measureAnchor(wx, wy, anchor), 0)
        * parameters.quietStrength;
      const density = Math.max(strongest + 0.19 * (combined - strongest), corridor * parameters.connectionStrength);
      const detail = warp * (0.12 * noise(x * 22, y * 22, salt + 4) + 0.055 * noise(x * 54, y * 54, salt + 7));
      const index = row * (columns + 1) + column;
      values[index] = Math.max(0, density - recess + detail);
      for (const patch of patches) {
        // A local footprint can cross another footprint while the main mass remains continuous.
        const local = measureAnchor(wx, wy, patch.anchor) - recess * 0.60 + detail * 1.45;
        patch.values[index] = Math.max(0, Math.min(local, values[index] + 0.075));
      }
    }
  }
  return { columns, rows, values, patches };
}

function ringArea(points) {
  let area = 0;
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index++) {
    area += points[previous].x * points[index].y - points[index].x * points[previous].y;
  }
  return area / 2;
}

function ringContains(ring, x, y) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const a = ring[index];
    const b = ring[previous];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function contourRegions(field, values, threshold, prefix, kind, minimumArea, sourceId = null) {
  const { columns, rows } = field;
  const stride = columns + 1;
  const nodes = new Map();
  const segments = [];
  const level = threshold + 1e-8;

  function crossing(a, b) {
    const first = Math.min(a, b);
    const last = Math.max(a, b);
    const key = first * values.length + last;
    if (!nodes.has(key)) {
      const t = (level - values[first]) / (values[last] - values[first]);
      nodes.set(key, {
        x: mix(first % stride, last % stride, t) / columns * wallSize.width,
        y: mix(Math.floor(first / stride), Math.floor(last / stride), t) / rows,
        edges: [],
      });
    }
    return nodes.get(key);
  }

  function triangle(a, b, c) {
    const crossings = [];
    if ((values[a] > level) !== (values[b] > level)) crossings.push(crossing(a, b));
    if ((values[b] > level) !== (values[c] > level)) crossings.push(crossing(b, c));
    if ((values[c] > level) !== (values[a] > level)) crossings.push(crossing(c, a));
    if (crossings.length === 2) {
      const edge = { a: crossings[0], b: crossings[1], used: false };
      edge.a.edges.push(edge);
      edge.b.edges.push(edge);
      segments.push(edge);
    }
  }

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const first = row * stride + column;
      triangle(first, first + 1, first + stride + 1);
      triangle(first, first + stride + 1, first + stride);
    }
  }
  const rings = [];
  for (const edge of segments) {
    if (edge.used) continue;
    const first = edge.a;
    const points = [];
    let here = first;
    let next = edge;
    do {
      points.push({ x: here.x, y: here.y });
      next.used = true;
      here = next.a === here ? next.b : next.a;
      next = here.edges.find((candidate) => !candidate.used);
    } while (here !== first && next);
    const area = Math.abs(ringArea(points));
    if (here === first && area >= minimumArea) rings.push({ points, area });
  }

  rings.sort((a, b) => b.area - a.area);
  const regions = [];
  const classified = [];
  for (const ring of rings) {
    const point = ring.points[0];
    const parent = classified.findLast((candidate) => ringContains(candidate.points, point.x, point.y));
    const depth = parent ? parent.depth + 1 : 0;
    let region = parent?.region;
    if (depth % 2 === 0) {
      region = {
        id: `${prefix}-${regions.length + 1}`, kind, sourceId, rings: [ring.points], area: ring.area,
        bounds: ring.points.reduce((bounds, point) => ({
          left: Math.min(bounds.left, point.x), right: Math.max(bounds.right, point.x),
          top: Math.min(bounds.top, point.y), bottom: Math.max(bounds.bottom, point.y),
        }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }),
      };
      regions.push(region);
    } else {
      region.rings.push(ring.points);
      region.area -= ring.area;
    }
    classified.push({ ...ring, depth, region });
  }
  return regions;
}

function contains(region, x, y) {
  const { bounds, rings } = region;
  return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom
    && ringContains(rings[0], x, y) && !rings.slice(1).some((ring) => ringContains(ring, x, y));
}

function makeDivisions(seed, masses, count) {
  const random = stream(seed, "construction");
  const divisions = [];
  for (const mass of masses.filter((region) => region.area > 0.035).slice(0, Math.max(0, count))) {
    const { left, right, top, bottom } = mass.bounds;
    const angle = (random() < 0.5 ? 0 : Math.PI / 2) + mix(-0.42, 0.42, random());
    const direction = { x: Math.cos(angle), y: Math.sin(angle) };
    const candidates = [];
    for (let attempt = 0; attempt < 10; attempt++) {
      const center = { x: mix(left, right, 0.22 + random() * 0.56), y: mix(top, bottom, 0.22 + random() * 0.56) };
      const intersections = [];
      for (const ring of mass.rings) {
        for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
          const a = ring[previous];
          const b = ring[index];
          const side = (point) => (point.x - center.x) * direction.y - (point.y - center.y) * direction.x;
          const first = side(a);
          const last = side(b);
          if ((first > 0) === (last > 0)) continue;
          const t = first / (first - last);
          const point = { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) };
          intersections.push({ point, distance: (point.x - center.x) * direction.x + (point.y - center.y) * direction.y });
        }
      }
      intersections.sort((a, b) => a.distance - b.distance);
      for (let index = 1; index < intersections.length; index += 2) {
        const start = intersections[index - 1];
        const end = intersections[index];
        const span = end.distance - start.distance;
        if (span >= 0.11 && span <= 0.66) candidates.push({ points: [start.point, end.point], span });
      }
    }
    const division = candidates.sort((a, b) => b.span - a.span)[Math.floor(random() * Math.min(4, candidates.length))];
    if (division) {
      const [start, end] = division.points;
      const origin = { x: mix(start.x, end.x, 0.43), y: mix(start.y, end.y, 0.43) };
      const branch = { x: -direction.y, y: direction.x };
      const side = random() < 0.5 ? -1 : 1;
      const maxLength = mix(0.08, 0.23, random());
      let length = 0;
      while (length < maxLength && contains(mass, origin.x + branch.x * side * (length + 0.008),
        origin.y + branch.y * side * (length + 0.008))) length += 0.008;
      const paths = [division.points];
      if (length > 0.055) paths.push([origin, { x: origin.x + branch.x * side * length, y: origin.y + branch.y * side * length }]);
      divisions.push({ id: `division-${mass.id}`, regionId: mass.id, paths });
    }
  }
  return divisions;
}

function spatialRelationships(regions, anchors) {
  const relationships = [];
  const membership = new Map(regions.map((region) => [region.id, new Set()]));
  // Sample in wall coordinates so the same relationships are available at any render size.
  const columns = 108;
  const rows = 72;
  for (const region of regions) {
    const cells = membership.get(region.id);
    for (let row = 0; row < rows; row++) {
      const y = (row + 0.5) / rows;
      if (y < region.bounds.top || y > region.bounds.bottom) continue;
      for (let column = 0; column < columns; column++) {
        if (contains(region, (column + 0.5) / columns * wallSize.width, y)) cells.add(row * columns + column);
      }
    }
    region.anchorIds = anchors.filter((anchor) => contains(region, anchor.x, anchor.y)).map((anchor) => anchor.id);
  }
  for (let index = 0; index < regions.length; index++) {
    const first = regions[index];
    const firstCells = membership.get(first.id);
    for (const second of regions.slice(index + 1)) {
      const secondCells = membership.get(second.id);
      let overlap = 0;
      let adjacent = false;
      for (const cell of secondCells) {
        if (firstCells.has(cell)) overlap++;
        else if (firstCells.has(cell - columns) || firstCells.has(cell + columns)
          || (cell % columns > 0 && firstCells.has(cell - 1))
          || (cell % columns < columns - 1 && firstCells.has(cell + 1))) adjacent = true;
      }
      if (overlap || adjacent) relationships.push({
        regionIds: [first.id, second.id],
        type: overlap ? "overlap" : "adjacent",
        sampledOverlapArea: overlap * wallSize.width / (rows * columns),
      });
    }
  }
  return relationships;
}

export function generateWall(seed, options = {}) {
  const parameters = { ...defaultParameters, ...options };
  const key = String(seed);
  const layout = makeLayout(key);
  const field = makeField(key, layout, parameters);
  const masses = contourRegions(field, field.values, parameters.coverage, "mass", "mass", 0.0008);
  const random = stream(key, "footprints");
  const regions = [...masses];
  for (const patch of field.patches) {
    if (random() > 0.22 || patch.anchor.id === "core") {
      const level = Math.max(parameters.coverage - 0.015, mix(0.53, 0.70, random()));
      regions.push(...contourRegions(field, patch.values, level, `footprint-${patch.anchor.id}`,
        "footprint", 0.0028, patch.anchor.id));
    }
  }
  return {
    seed: key, size: wallSize, parameters,
    density: { columns: field.columns, rows: field.rows, values: field.values },
    anchors: layout.anchors,
    connections: layout.links.map(({ from, to, width, weight }) => ({ anchorIds: [from.id, to.id], width, weight })),
    regions,
    relationships: spatialRelationships(regions, layout.anchors),
    divisions: makeDivisions(key, masses, parameters.divisionCount),
  };
}
