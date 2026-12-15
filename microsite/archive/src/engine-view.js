import { generateEngine, updateDomain } from "./engine.js";
import { resolveScene, visibilityAt } from "./engine-scene.js";
import { clamp, count, grid, seeds, size } from "./prototype-spatial.js";

const byId = (id) => document.getElementById(id);
const ui = Object.fromEntries(["seed", "compare", "domain", "zoom", "left", "right", "sheet", "status"].map((id) => [id, byId(id)]));
const paper = "#f3f1ea";
const saved = new Map();
let current, crop = { x: 0.75, y: 0.5 }, renderRequest = 0;
const names = {
  cellular: "Cellular",
  "seam-repeat": "Cross-seam repeat",
  "interior-repeat": "Interior repeat",
  "overlap-repeat": "Overlap repeat",
  "substrate-repeat": "Exposed repeat",
};

function geometryPath(ctx, points, closed = false) {
  if (!points.length) return;
  ctx.moveTo(points[0].x, points[0].y);
  for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
  if (closed) ctx.closePath();
}

function maskPath(ctx, mask) {
  ctx.beginPath();
  for (let y = 0; y < grid.height; y++) {
    const row = y * grid.width;
    for (let x = 0; x < grid.width;) {
      if (!mask[row + x]) { x++; continue; }
      const a = x++;
      while (x < grid.width && mask[row + x]) x++;
      ctx.rect(a * grid.step, y * grid.step, (x - a) * grid.step, grid.step);
    }
  }
}

function gray(n) { return `rgb(${n} ${n} ${n})`; }

function drawElements(ctx, resolved, accent) {
  for (const { element, alpha } of resolved) {
    if (!alpha) continue;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (element.support) {
      maskPath(ctx, element.support);
      ctx.clip();
    }
    ctx.beginPath();
    if (element.primitive === "fill") {
      geometryPath(ctx, element.geometry, true);
      ctx.fillStyle = gray(element.appearance.gray);
      ctx.fill("evenodd");
    } else if (element.primitive === "stroke") {
      for (const points of element.geometry) geometryPath(ctx, points);
      ctx.strokeStyle = gray(element.appearance.gray);
      ctx.lineWidth = element.appearance.width * accent;
      ctx.stroke();
    }
    ctx.restore();
  }
}

function outlineFormations(ctx, engine) {
  ctx.beginPath();
  for (const patch of engine.patchwork.patches) geometryPath(ctx, patch.polygon, true);
  ctx.strokeStyle = "#b4b1a8";
  ctx.lineWidth = 0.0012;
  ctx.stroke();
}

function outlineSupport(ctx, support) {
  ctx.beginPath();
  for (const i of support.cells) {
    const x = i % grid.width, y = (i - x) / grid.width, step = grid.step;
    const a = { x: x * step, y: y * step }, b = { x: (x + 1) * step, y: y * step };
    const c = { x: x * step, y: (y + 1) * step }, d = { x: (x + 1) * step, y: (y + 1) * step };
    if (!y || !support.mask[i - grid.width]) geometryPath(ctx, [a, b]);
    if (!x || !support.mask[i - 1]) geometryPath(ctx, [a, c]);
    if (x === grid.width - 1 || !support.mask[i + 1]) geometryPath(ctx, [b, d]);
    if (y === grid.height - 1 || !support.mask[i + grid.width]) geometryPath(ctx, [c, d]);
  }
  ctx.strokeStyle = "#605d55";
  ctx.lineWidth = 0.0011;
  ctx.stroke();
}

function mark(ctx, p, type, label) {
  ctx.beginPath();
  if (type === "continuation") ctx.arc(p.x, p.y, 0.0075, 0, 2 * Math.PI);
  else ctx.rect(p.x - 0.005, p.y - 0.005, 0.010, 0.010);
  ctx.strokeStyle = "#2e2c27";
  ctx.lineWidth = 0.0012;
  ctx.stroke();
  if (label) {
    ctx.fillStyle = "#2e2c27";
    ctx.font = "0.014px monospace";
    ctx.fillText(label, p.x + 0.011, p.y - 0.005);
  }
}

function relationshipOverlay(ctx, engine) {
  outlineFormations(ctx, engine);
  for (const [i, domain] of [...engine.domains.values()].entries()) {
    maskPath(ctx, domain.support.mask);
    ctx.fillStyle = "rgba(70, 67, 60, 0.10)";
    ctx.fill();
    outlineSupport(ctx, domain.support);
    mark(ctx, domain.frame.origin, "origin", `D${i + 1}`);
  }
  for (const relation of engine.relationships) {
    if (relation.type === "continuation") {
      ctx.beginPath();
      for (const { point } of relation.samples) {
        ctx.moveTo(point.x + 0.0023, point.y);
        ctx.arc(point.x, point.y, 0.0023, 0, 2 * Math.PI);
      }
      ctx.fillStyle = "#322f29";
      ctx.fill();
    } else if (relation.type === "domain-overlap") mark(ctx, relation.origin, relation.type);
  }
}

function canvasTransform(canvas, zoom, focus) {
  const scale = canvas.height;
  const x = clamp(focus.x, size.width / (2 * zoom), size.width - size.width / (2 * zoom));
  const y = clamp(focus.y, 1 / (2 * zoom), 1 - 1 / (2 * zoom));
  return [scale * zoom, 0, 0, scale * zoom, canvas.width / 2 - x * scale * zoom, canvas.height / 2 - y * scale * zoom];
}

function paint(canvas, engine, { mode = "art", zoom = 1, focus = crop, domain, overrides } = {}) {
  const ctx = canvas.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(...canvasTransform(canvas, zoom, focus));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (mode === "relationships") { relationshipOverlay(ctx, engine); return; }
  let elements = resolveScene(engine.scene, overrides);
  if (mode === "isolate" && domain) {
    outlineFormations(ctx, engine);
    outlineSupport(ctx, domain.support);
    elements = elements.filter(({ element }) => element.domainId === domain.id);
  }
  drawElements(ctx, elements, canvas.width < 500 ? 1.36 : 1);
}

function study(seed) {
  if (saved.has(seed)) return saved.get(seed);
  const data = { engine: generateEngine(seed), variants: new Map() };
  saved.set(seed, data);
  if (saved.size > seeds.length + 4) {
    const oldest = [...saved.keys()].find((key) => key !== seed && !seeds.includes(key));
    if (oldest) saved.delete(oldest);
  }
  return data;
}

function coverOverrides(engine) {
  return new Map(engine.scene.elements.filter((element) => element.role === "cover").map((element) => [element.id, { present: false }]));
}

function recovered(engine, overrides) {
  const before = resolveScene(engine.scene), after = resolveScene(engine.scene, overrides);
  let result = 0;
  for (const domain of engine.domains.values()) {
    if (domain.family !== "repeat") continue;
    const id = `trace/${domain.id}`;
    for (const motif of domain.output.motifs) if (motif.paths.some((path) => path.some((p) =>
      visibilityAt(before, id, p)?.exposure === 0 && visibilityAt(after, id, p)?.visibility > 0))) result++;
  }
  return result;
}

function variant(study, domain, mode) {
  if (!domain) return study.engine;
  const key = `${mode}/${domain.id}`;
  if (!study.variants.has(key)) {
    study.variants.set(key, mode === "ridge" ? updateDomain(study.engine, domain.id, {}, "ridge")
      : updateDomain(study.engine, domain.id, { spacing: domain.parameters.spacing * 1.28 }));
  }
  return study.variants.get(key);
}

function compareOptions() {
  const { engine } = current;
  const mode = ui.compare.value;
  const previous = ui.domain.value;
  const domains = [...engine.domains.values()].filter((d) => mode !== "edit" || d.family === "repeat");
  ui.domain.replaceChildren(...domains.map((domain, i) => {
    const option = document.createElement("option");
    option.value = domain.id;
    option.textContent = `${names[domain.role] ?? domain.family} · ${domain.anchor}`;
    if (previous === domain.id || (!previous && !i)) option.selected = true;
    return option;
  }));
  if (mode === "edit" && !domains.some((d) => d.id === previous)) {
    ui.domain.value = domains.find((d) => d.role === "seam-repeat")?.id ?? domains[0]?.id ?? "";
  }
  ui.domain.disabled = mode !== "isolate" && mode !== "edit";
}

function showRecords(engine) {
  const lines = [];
  for (const [i, d] of [...engine.domains.values()].entries()) {
    const phase = d.frame.phase.map((x) => x.toFixed(2)).join(", ");
    lines.push(`D${i + 1} · ${names[d.role] ?? d.family} · ${d.id} · ${d.support.cells.length} support cells · frame ${(d.frame.angle * 180 / Math.PI).toFixed(0)}° · phase ${phase} · ${d.support.seam.length} authorised seam samples`);
  }
  for (const r of engine.relationships) {
    if (r.type === "continuation") lines.push(`Continuation · ${r.domainId} · ${r.a} ↔ ${r.b} · ${r.samples.length} samples`);
    if (r.type === "domain-overlap") lines.push(`Domain overlap · ${r.a} and ${r.b} · ${r.cells.length} cells`);
  }
  byId("decisions").replaceChildren(...lines.map((line) => {
    const p = document.createElement("p");
    p.textContent = line;
    return p;
  }));
}

function renderCurrent() {
  const { engine } = current;
  const mode = ui.compare.value, zoom = Number(ui.zoom.value);
  const domain = engine.domains.get(ui.domain.value);
  const cellular = [...engine.domains.values()].find((d) => d.family === "cellular");
  const overrides = mode === "cover" ? coverOverrides(engine) : undefined;
  const right = mode === "edit" || mode === "ridge" ? variant(current, mode === "edit" ? domain : cellular, mode) : engine;
  const rightLabel = { relationships: "Domain relationships", isolate: names[domain?.role] ?? "Isolated domain", cover: "Cover lifted",
    edit: "Repeat spacing increased by 28%", ridge: "Weighted ridge control" }[mode];
  const options = { mode: mode === "relationships" || mode === "isolate" ? mode : "art", domain, zoom, overrides };
  paint(ui.left, engine, { zoom });
  paint(ui.right, right, options);
  byId("right-label").textContent = rightLabel;
  byId("legend").textContent = {
    relationships: "D labels identify domain frames. Dots mark authorised formation seams. Small squares mark overlapping domain supports.",
    isolate: "The isolated trace is shown in its authored domain. Pale outlines show the surrounding formations.",
    cover: "The right panel lifts the cover through a visibility override. Both views use the same stored geometry.",
    edit: "Only the selected repeat is regenerated. Formation geometry, other domains and the cover stay fixed.",
    ridge: "Weighted Voronoi ridges use the same support and transfers as the sequential network.",
  }[mode];
  const links = engine.relationships.filter((r) => r.type === "continuation").length;
  const overlap = engine.relationships.filter((r) => r.type === "domain-overlap").length;
  const covered = Math.round(engine.spatial.fields.occupied.reduce((a, b) => a + b, 0) / count * 100);
  byId("metrics").textContent = `${engine.domains.size} domains · ${links} continuation interfaces · ${overlap} domain overlaps · ${covered}% formation coverage${overrides ? ` · ${recovered(engine, overrides)} motif traces recovered in sampled points` : ""}`;
  showRecords(engine);
}

async function inspect(seed, jump = false) {
  const run = ++renderRequest;
  ui.status.textContent = `Preparing ${seed}`;
  await new Promise((r) => setTimeout(r, 0));
  if (run !== renderRequest) return;
  current = study(seed);
  crop = { x: 0.75, y: 0.5 };
  ui.seed.value = seed;
  ui.zoom.value = "1";
  compareOptions();
  renderCurrent();
  ui.status.textContent = "";
  for (const tile of ui.sheet.querySelectorAll("button")) tile.setAttribute("aria-current", String(tile.dataset.seed === seed));
  if (jump) byId("inspect").scrollIntoView({ block: "start" });
}

byId("seed-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const seed = ui.seed.value.trim();
  if (seed) inspect(seed);
});
ui.compare.addEventListener("change", () => {
  if (!current) return;
  compareOptions();
  if (ui.compare.value === "cover") {
    const polygon = current.engine.scene.elements.find((element) => element.role === "cover")?.geometry;
    if (polygon) crop = polygon.reduce((p, q) => ({ x: p.x + q.x / polygon.length, y: p.y + q.y / polygon.length }), { x: 0, y: 0 });
  }
  renderCurrent();
});
for (const select of [ui.domain, ui.zoom]) select.addEventListener("change", () => current && renderCurrent());
for (const canvas of [ui.left, ui.right]) canvas.addEventListener("click", (event) => {
  if (!current) return;
  const rect = canvas.getBoundingClientRect(), zoom = Number(ui.zoom.value);
  const [scale, , , , tx, ty] = canvasTransform(canvas, zoom, crop);
  crop = { x: ((event.clientX - rect.left) / rect.width * canvas.width - tx) / scale,
    y: ((event.clientY - rect.top) / rect.height * canvas.height - ty) / scale };
  if (zoom === 1) ui.zoom.value = "2";
  renderCurrent();
});

async function contactSheet() {
  const tiles = seeds.map((seed) => {
    const tile = document.createElement("button");
    const canvas = document.createElement("canvas"), label = document.createElement("span");
    tile.type = "button";
    tile.className = "tile";
    tile.dataset.seed = seed;
    tile.setAttribute("aria-label", `Inspect ${seed}`);
    tile.setAttribute("aria-current", String(seed === current.engine.seed));
    tile.addEventListener("click", () => inspect(seed, true));
    canvas.width = 390; canvas.height = 260;
    label.textContent = seed;
    tile.append(canvas, label);
    return tile;
  });
  ui.sheet.append(...tiles);
  for (const [i, tile] of tiles.entries()) {
    await new Promise((r) => setTimeout(r, 0));
    byId("sheet-title").textContent = `Twelve-seed contact sheet · ${i + 1}/12`;
    paint(tile.querySelector("canvas"), study(tile.dataset.seed).engine);
  }
  byId("sheet-title").textContent = "Twelve-seed contact sheet";
}

inspect(seeds[0]).then(contactSheet);
