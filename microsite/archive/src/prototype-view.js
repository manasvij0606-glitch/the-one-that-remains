import { compose, generateBase, generateIndependent, makeNetwork, makePattern, transmission } from "./prototype-model.js";
import { clamp, count, grid, point, seeds, size } from "./prototype-spatial.js";

const byId = (id) => document.getElementById(id);
const controls = Object.fromEntries(["seed", "compare", "view", "zoom", "sheet-method"].map((id) => [id, byId(id)]));
const paper = "#f3f1ea";
const panels = [byId("left"), byId("right")];
const sheet = byId("sheet");
const studies = new Map();
const artLabels = {
  ridge: ["Sequential growth", "Weighted ridges"],
  phase: ["Shared domain phase", "Phase restarts at patch boundaries"],
  cover: ["Cover in place", "Cover lifted · same geometry"],
  guides: ["Construction influences structure", "Construction drawn only"],
  placement: ["Attachment grammar", "Independent placement · same shape inventory"],
};
const legends = {
  art: "Select a point on either image to centre a synchronized detail crop.",
  lineage: "Outlined patches carry their IDs. Dashed links join child and parent centres. Open squares mark group anchors.",
  faces: "Dark faces are fully enclosed. Pale faces touch the support boundary. Circles mark junctions, squares mark perimeter contacts and diamonds mark patch crossings. Faces smaller than nine diagnostic cells are omitted.",
  domains: "Dotted contours show domain support. Pale marks indicate repeat and dark paths indicate cellular structure. Open circles mark permitted transfers and diamonds mark crossings.",
  occupancy: "Dark cells belong to at least one patch. Use the cover comparison to observe the change in surface footprint.",
  overlap: "Darker cells contain more underlying patch footprints. The newest visible patch can obscure older footprints.",
  clearance: "Darkness increases with distance from the nearest foreground or background edge. Empty-space clearance is drawn lighter than interior clearance.",
  capacity: "Dark cells have more space in the local detail budget. This field is computed before patterns and the cover are added.",
};
let current = { seed: "", focus: { x: 0.75, y: 0.5 } };

function path(ctx, points, close = false) {
  if (points.length < 2) return;
  ctx.moveTo(points[0].x, points[0].y);
  for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
  if (close) ctx.closePath();
}

function strokes(ctx, paths, width, color) {
  ctx.beginPath();
  for (const points of paths) path(ctx, points);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

function tone(value) {
  const t = Math.round(clamp(value, 0, 255));
  return `rgb(${t} ${t} ${t})`;
}

function patchColor(patch) {
  if (patch.cover) return tone(217 + patch.tone * 39);
  const contrast = patch.depth === 0 ? 77 : 92;
  return tone(129 + patch.tone * contrast + (patch.kind === "organic" ? 10 : 0));
}

function maskPath(ctx, mask) {
  ctx.beginPath();
  for (let y = 0; y < grid.height; y++) {
    const offset = y * grid.width;
    let x = 0;
    while (x < grid.width) {
      while (x < grid.width && !mask[offset + x]) x++;
      const a = x;
      while (x < grid.width && mask[offset + x]) x++;
      if (x > a) ctx.rect(a * grid.step, y * grid.step, (x - a) * grid.step, grid.step);
    }
  }
}

function boxField(ctx, values, mapper) {
  const masks = Array.from({ length: 16 }, () => new Uint8Array(count));
  for (let i = 0; i < count; i++) {
    const value = mapper(values[i], i);
    if (value > 0) masks[Math.min(15, Math.floor(value * 15))][i] = 1;
  }
  for (const [level, mask] of masks.entries()) {
    maskPath(ctx, mask);
    ctx.fillStyle = tone(234 - level * 11);
    ctx.fill();
  }
}

function artwork(ctx, scene, lifted, accent) {
  const layers = [...scene.patches, ...scene.traces].sort((a, b) => a.layer - b.layer);
  for (const element of layers) {
    if (!element.present || (lifted && element.id === "cover")) continue;
    ctx.globalAlpha = element.strength * element.opacity;
    const value = element.geometry;
    if (element.id === "cellular") {
      strokes(ctx, value.paths.filter((p) => p.kind !== "tip").map((p) => p.points), 0.00132 * accent, "#42423e");
      strokes(ctx, value.paths.filter((p) => p.kind === "tip").map((p) => p.points), 0.00095 * accent, "#4c4c47");
    } else if (element.id === "repeat") {
      for (const section of value.sections) {
        ctx.save();
        maskPath(ctx, section.mask);
        ctx.clip();
        strokes(ctx, section.motifs.flatMap((m) => m.paths), 0.0010 * accent, "#5e5e57");
        ctx.restore();
      }
    } else if (element.id === "construction") {
      strokes(ctx, value.flatMap((guide) => guide.paths), 0.00105 * accent, "#484844");
    } else {
      ctx.beginPath();
      path(ctx, value.polygon, true);
      ctx.fillStyle = patchColor(value);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function mark(ctx, p, radius, kind, fill) {
  ctx.beginPath();
  if (kind === "square") ctx.rect(p.x - radius, p.y - radius, radius * 2, radius * 2);
  else if (kind === "diamond") path(ctx, [
    { x: p.x, y: p.y - radius }, { x: p.x + radius, y: p.y },
    { x: p.x, y: p.y + radius }, { x: p.x - radius, y: p.y },
  ], true);
  else ctx.arc(p.x, p.y, radius, 0, 2 * Math.PI);
  if (fill) { ctx.fillStyle = "#363631"; ctx.fill(); }
  else { ctx.strokeStyle = "#44443d"; ctx.lineWidth = 0.0012; ctx.stroke(); }
}

function outline(ctx, scene, lifted) {
  for (const element of scene.patches) {
    if (lifted && element.id === "cover") continue;
    ctx.beginPath();
    path(ctx, element.geometry.polygon, true);
    ctx.lineWidth = 0.00095;
    ctx.strokeStyle = "#a6a59b";
    ctx.stroke();
  }
}

function lineage(ctx, scene, lifted) {
  const centers = new Map();
  for (const { id, geometry } of scene.patches) {
    centers.set(id, geometry.polygon.reduce((sum, p) => ({
      x: sum.x + p.x / geometry.polygon.length, y: sum.y + p.y / geometry.polygon.length,
    }), { x: 0, y: 0 }));
  }
  outline(ctx, scene, lifted);
  ctx.setLineDash([0.008, 0.004]);
  for (const { id, geometry } of scene.patches) {
    if ((lifted && id === "cover") || !centers.has(geometry.parent)) continue;
    strokes(ctx, [[centers.get(geometry.parent), centers.get(id)]], 0.00125, "#53534b");
  }
  ctx.setLineDash([]);
  ctx.fillStyle = "#30302a";
  ctx.font = "0.021px monospace";
  for (const [id, p] of centers) {
    if (lifted && id === "cover") continue;
    ctx.fillText(id, p.x + 0.008, p.y - 0.008);
  }
  for (const group of scene.base.patchwork.groups) mark(ctx, group.origin, 0.008, "square", false);
}

function faces(ctx, scene, lifted) {
  for (const [faces, color] of [[scene.network.boundaryFaces, "#dcdad2"], [scene.network.internalFaces, "#adaba0"]]) {
    const mask = new Uint8Array(count);
    for (const face of faces) for (const i of face.cells) mask[i] = 1;
    maskPath(ctx, mask);
    ctx.fillStyle = color;
    ctx.fill();
  }
  outline(ctx, scene, lifted);
  strokes(ctx, scene.network.paths.map((p) => p.points), 0.0014, "#2a2a25");
  for (const p of scene.network.contacts) mark(ctx, p, 0.005, "square", false);
  for (const p of scene.network.joints) mark(ctx, p, 0.004, "circle", true);
  for (const { p } of scene.network.crossings) mark(ctx, p, 0.007, "diamond", false);
}

function boundaryPaths(mask) {
  const segments = [];
  const step = grid.step;
  for (let i = 0; i < count; i++) {
    if (!mask[i]) continue;
    const x = i % grid.width, y = Math.floor(i / grid.width);
    const a = { x: x * step, y: y * step }, b = { x: (x + 1) * step, y: y * step };
    const c = { x: x * step, y: (y + 1) * step }, d = { x: (x + 1) * step, y: (y + 1) * step };
    if (y === 0 || !mask[i - grid.width]) segments.push([a, b]);
    if (x === 0 || !mask[i - 1]) segments.push([a, c]);
    if (x === grid.width - 1 || !mask[i + 1]) segments.push([b, d]);
    if (y === grid.height - 1 || !mask[i + grid.width]) segments.push([c, d]);
  }
  return segments;
}

function domains(ctx, scene, lifted) {
  outline(ctx, scene, lifted);
  ctx.setLineDash([0.003, 0.003]);
  strokes(ctx, boundaryPaths(scene.base.network.mask), 0.0015, "#34342d");
  strokes(ctx, boundaryPaths(scene.repeat.footprint), 0.0013, "#73736a");
  ctx.setLineDash([]);
  for (const section of scene.repeat.sections) {
    ctx.save();
    maskPath(ctx, section.mask);
    ctx.clip();
    strokes(ctx, section.motifs.flatMap((m) => m.paths), 0.0009, "#88877e");
    ctx.restore();
  }
  strokes(ctx, scene.network.paths.map((p) => p.points), 0.0013, "#4b4b43");
  for (const gate of scene.base.network.allowed.values()) mark(ctx, gate.origin, 0.011, "circle", false);
  for (const { p } of scene.network.crossings) mark(ctx, p, 0.006, "diamond", true);
}

function paint(canvas, scene, view = "art", lifted = false, zoom = 1, focus = current.focus) {
  const ctx = canvas.getContext("2d");
  const scale = canvas.height / size.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const x = clamp(focus.x, size.width / (2 * zoom), size.width - size.width / (2 * zoom));
  const y = clamp(focus.y, size.height / (2 * zoom), size.height - size.height / (2 * zoom));
  ctx.setTransform(scale * zoom, 0, 0, scale * zoom, canvas.width / 2 - x * scale * zoom, canvas.height / 2 - y * scale * zoom);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (view === "art") artwork(ctx, scene, lifted, canvas.width < 500 ? 1.43 : 1);
  else if (view === "lineage") lineage(ctx, scene, lifted);
  else if (view === "faces") faces(ctx, scene, lifted);
  else if (view === "domains") domains(ctx, scene, lifted);
  else {
    const f = lifted ? scene.base.fields : scene.base.surfaceFields;
    if (view === "occupancy") boxField(ctx, f.occupied, (v) => v * 0.73);
    if (view === "overlap") boxField(ctx, f.depth, (v) => clamp(v / 4.8));
    if (view === "capacity") boxField(ctx, scene.base.fields.capacity, (v) => v);
    if (view === "clearance") boxField(ctx, f.interior, (v, i) => v ? clamp(v / 0.16) : 0.51 * clamp(f.exterior[i] / 0.27));
    outline(ctx, scene, lifted);
  }
}

function study(seed) {
  if (studies.has(seed)) return studies.get(seed);
  const base = generateBase(seed), network = makeNetwork(base, "sequential"), repeat = makePattern(base);
  const primary = compose(base, network, repeat);
  const result = { primary, scenes: new Map([["sequential", primary]]) };
  studies.set(seed, result);
  if (studies.size > seeds.length + 5) {
    const expired = [...studies.keys()].find((key) => !seeds.includes(key) && key !== seed && key !== current.seed);
    if (expired) studies.delete(expired);
  }
  return result;
}

function alternative(result, key) {
  if (result.scenes.has(key)) return result.scenes.get(key);
  const { base, network, repeat } = result.primary;
  let scene;
  if (key === "ridge") scene = compose(base, makeNetwork(base, "ridge", { targetLength: network.metrics.length }), repeat);
  if (key === "phase") scene = compose(base, network, makePattern(base, { localPhase: true }));
  if (key === "guides") scene = compose(base, makeNetwork(base, "sequential", { guideActive: false }), makePattern(base, { guideActive: false }));
  if (key === "placement") {
    const independent = generateIndependent(base);
    scene = compose(independent, makeNetwork(independent, "sequential"), makePattern(independent));
  }
  result.scenes.set(key, scene);
  return scene;
}

function percent(value) { return `${Math.round(value * 100)}%`; }
function summary(scene, name, lifted) {
  const m = scene.network.metrics;
  const f = lifted ? scene.base.fields : scene.base.surfaceFields;
  const occupied = f.occupied.reduce((sum, value) => sum + value, 0);
  const overlap = f.depth.reduce((sum, value) => sum + Number(value > 1), 0);
  const quiet = scene.base.fields.capacity.reduce((sum, value, i) => sum + Number(f.occupied[i] && value < 0.32), 0);
  const repeats = scene.repeat.sections.flatMap((section) => section.motifs);
  const hidden = repeats.filter((motif) => transmission(scene, scene.traces[1], motif.center, lifted) === 0).length;
  return `${name} · ${percent(occupied / count)} occupied · ${percent(overlap / count)} overlapping · ${percent(quiet / Math.max(1, occupied))} of occupied area quiet · ${m.enclosed} interior faces · ${m.boundaryFaces} perimeter faces · ${m.openTips} open tips · ${m.crossings} crossings · ${percent(m.connected)} in largest sampled network · ${hidden} concealed motif centres`;
}

function renderCurrent() {
  const result = study(current.seed), key = controls.compare.value;
  const right = key === "cover" ? result.primary : alternative(result, key);
  const view = controls.view.value, zoom = Number(controls.zoom.value);
  const names = artLabels[key];
  byId("left-label").textContent = names[0];
  byId("right-label").textContent = names[1];
  paint(panels[0], result.primary, view, false, zoom);
  paint(panels[1], right, view, key === "cover", zoom);
  byId("legend").textContent = legends[view];
  byId("metrics").replaceChildren(...[result.primary, right].map((scene, i) => {
    const entry = document.createElement("div");
    entry.textContent = summary(scene, names[i], key === "cover" && i === 1);
    return entry;
  }));
  byId("decisions").replaceChildren(...result.primary.base.patchwork.groups.map((group) => {
    const line = document.createElement("p");
    const operations = group.history.map((op) => `${op.op} ${op.id}${op.parent && op.parent !== op.id ? ` from ${op.parent}` : ""}${op.target ? ` to ${op.target}` : ""}`);
    line.textContent = `${group.id} · ${operations.join(" → ")}. ${group.stop}. ${Math.round(group.area - group.used)} area cells and ${group.remaining} complexity units remaining.`;
    return line;
  }));
}

function pickSeed(seed, jump = false) {
  current = { seed, focus: { x: 0.75, y: 0.5 } };
  controls.seed.value = seed;
  controls.zoom.value = "1";
  renderCurrent();
  for (const tile of sheet.querySelectorAll("button")) tile.setAttribute("aria-current", String(tile.dataset.seed === seed));
  if (jump) byId("inspect").scrollIntoView({ block: "start" });
}

controls.seed.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const seed = controls.seed.value.trim();
  if (seed) pickSeed(seed);
});
controls.compare.addEventListener("change", () => {
  const cover = study(current.seed).primary.base.cover;
  if (controls.compare.value === "cover" && cover) {
    current.focus = cover.polygon.reduce((sum, p) => ({
      x: sum.x + p.x / cover.polygon.length, y: sum.y + p.y / cover.polygon.length,
    }), { x: 0, y: 0 });
  }
  renderCurrent();
});
for (const name of ["view", "zoom"]) controls[name].addEventListener("change", renderCurrent);
for (const panel of panels) panel.addEventListener("click", (event) => {
  const bounds = panel.getBoundingClientRect();
  const zoom = Number(controls.zoom.value);
  const centerX = clamp(current.focus.x, size.width / (2 * zoom), size.width - size.width / (2 * zoom));
  const centerY = clamp(current.focus.y, size.height / (2 * zoom), size.height - size.height / (2 * zoom));
  current.focus = {
    x: centerX + ((event.clientX - bounds.left) / bounds.width - 0.5) * size.width / zoom,
    y: centerY + ((event.clientY - bounds.top) / bounds.height - 0.5) * size.height / zoom,
  };
  if (zoom === 1) controls.zoom.value = "2";
  renderCurrent();
});

for (const seed of seeds) {
  const option = document.createElement("option");
  option.value = seed;
  byId("seeds").append(option);
  const tile = document.createElement("button");
  tile.type = "button";
  tile.dataset.seed = seed;
  tile.className = "tile";
  tile.setAttribute("aria-label", `Inspect ${seed}`);
  const canvas = document.createElement("canvas");
  canvas.width = 390; canvas.height = 260;
  const label = document.createElement("span");
  label.textContent = seed;
  tile.append(canvas, label);
  tile.addEventListener("click", () => pickSeed(seed, true));
  sheet.append(tile);
}

let sheetRun = 0;
async function renderSheet() {
  const run = ++sheetRun, method = controls["sheet-method"].value;
  const tiles = [...sheet.querySelectorAll("button")];
  for (const [i, tile] of tiles.entries()) {
    if (run !== sheetRun) return;
    byId("status").textContent = `Rendering seed ${i + 1} of ${tiles.length}`;
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (run !== sheetRun) return;
    const result = study(tile.dataset.seed);
    const scene = method === "ridge" ? alternative(result, "ridge") : result.primary;
    paint(tile.querySelector("canvas"), scene);
  }
  byId("status").textContent = "";
}

controls["sheet-method"].addEventListener("change", renderSheet);
pickSeed(seeds[0]);
renderSheet();
