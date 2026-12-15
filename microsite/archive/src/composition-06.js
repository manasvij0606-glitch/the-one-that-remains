import { configurations, generateIntegrated, grid, methods, seeds, settings } from "./integrated-structures.js";

const $ = (id) => document.getElementById(id);
const descriptions = {
  macro: "Composition 03’s merged formations, warped by the selected Composition 04 boundary.",
  branch: "The free branching paths from Composition 05 undergo constrained curve relaxation. Sampled points move toward their neighbours where clearance permits. Forks and shared-edge transitions are held in place.",
  bg: "Composition 05’s adaptive divisions guide branch origins and growth. Close endpoints snap to the actual guide if the connecting segment stays inside the same formation.",
  bc: "Joins and branch ends seed narrow reaction domains. The concentration gradient deflects nearby paths, and a high concentration can stop a fine branch after its last fork.",
  geometry: "The same limited set of adaptive chords, partial divisions and curves supplies the geometric control.",
  gc: "Construction seeds the reaction near junctions. Chord cells impede diffusion. The narrow domains leave open room between adjacent structures.",
  control: "This uses the integrated version’s exact geometry, reaction domains and contours. Branches use the same paths as Branching + geometry.",
  integrated: "Guide contacts and nearby junctions seed selected reaction domains. Concentration gradients may bend branch segments or stop fine tips. The matched control holds everything except that feedback fixed.",
};
const viewNotes = {
  full: "At 2× or 4×, click either panel to centre both crops on that point.",
  overlay: "The macro silhouette is shown as an outline. Construction, branch hierarchy and cellular contours remain visible.",
  density: "Grey inside each formation shows available growth capacity, reduced near existing guide and branch concentrations. Dark cells show marks in the chosen configuration.",
  guides: "Hollow circles show endpoints snapped to construction. Filled circles mark branch bends or stops caused by cellular activity.",
  cells: "Grey shows final activator concentration inside permitted domains. Contours trace B = 0.205. Hollow circles show the structural events that seeded the domains.",
  crossings: "Light seams show formation interfaces. Hollow circles indicate permitted crossings. Filled circles mark actual crossings on final paths.",
};
const names = new Map(configurations);
const matched = { bg: "branch", bc: "branch", gc: "geometry", control: "bg", integrated: "control" };
const cache = new Map(), rows = new Map();
const { width, height, unit } = grid;
const paper = "#faf9f4";
const raster = document.createElement("canvas");
raster.width = width;
raster.height = height;
const rasterContext = raster.getContext("2d");
const image = rasterContext.createImageData(width, height);
let current, focus = { x: width / 2, y: height / 2 }, build = 0;

function percent(value) { return `${(100 * value).toFixed(1)}%`; }
function labelFor(boundary) { return boundary === "sdfWarp" ? "SDF warp" : "Direct warp"; }
function key(seed, approach, boundary) { return JSON.stringify([seed, approach, boundary]); }
function studyFor(seed, approach, boundary) {
  const id = key(seed, approach, boundary);
  if (cache.has(id)) return cache.get(id);
  const study = generateIntegrated(seed, approach, boundary);
  if (seeds.includes(seed)) cache.set(id, study);
  return study;
}

function contextFor(canvas, zoom) {
  const context = canvas.getContext("2d");
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = paper;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const x = Math.max(width / (2 * zoom), Math.min(width - width / (2 * zoom), focus.x));
  const y = Math.max(height / (2 * zoom), Math.min(height - height / (2 * zoom), focus.y));
  const sx = canvas.width * zoom / width, sy = canvas.height * zoom / height;
  context.setTransform(sx, 0, 0, sy, canvas.width / 2 - x * sx, canvas.height / 2 - y * sy);
  return context;
}

function drawOutline(context, study) {
  context.beginPath();
  for (const path of study.outline) {
    context.moveTo(path[0].x / unit, path[0].y / unit);
    for (const p of path.slice(1)) context.lineTo(p.x / unit, p.y / unit);
    context.closePath();
  }
}

function plot(context, paths, color, lineWidth) {
  context.beginPath();
  for (const points of paths) {
    if (points.length < 2) continue;
    context.moveTo(points[0].x, points[0].y);
    for (const p of points.slice(1)) context.lineTo(p.x, p.y);
  }
  context.strokeStyle = color;
  context.lineWidth = lineWidth;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.stroke();
}

function circles(context, points, radius, filled) {
  context.beginPath();
  for (const p of points) {
    context.moveTo(p.x + radius, p.y);
    context.arc(p.x, p.y, radius, 0, 2 * Math.PI);
  }
  context.strokeStyle = "#292922";
  context.fillStyle = "#292922";
  context.lineWidth = 0.35;
  if (filled) context.fill();
  else context.stroke();
}

function renderField(context, variant, fields, view) {
  for (let i = 0; i < width * height; i++) {
    const v = variant.cellular?.values[i] ?? 0;
    let shade = 249;
    if (view === "density" && fields.labels[i]) shade = variant.marks[i] ? 49 : 238 - 96 * fields.available[i];
    if (view === "cells" && variant.cellular?.domains[i]) shade = 236 - 156 * Math.min(1, v / 0.39);
    image.data[i * 4] = shade;
    image.data[i * 4 + 1] = shade;
    image.data[i * 4 + 2] = shade - 5;
    image.data[i * 4 + 3] = 255;
  }
  rasterContext.putImageData(image, 0, 0);
  context.imageSmoothingEnabled = true;
  context.drawImage(raster, 0, 0);
}

function seams(context, labels) {
  context.beginPath();
  for (let i = 0; i < labels.length; i++) {
    const col = i % width, row = Math.floor(i / width);
    if (!labels[i]) continue;
    if (col < width - 1 && labels[i + 1] && labels[i + 1] !== labels[i]) {
      context.moveTo(col + 1, row); context.lineTo(col + 1, row + 1);
    }
    if (row < height - 1 && labels[i + width] && labels[i + width] !== labels[i]) {
      context.moveTo(col, row + 1); context.lineTo(col + 1, row + 1);
    }
  }
  context.strokeStyle = "#929387";
  context.lineWidth = 0.25;
  context.stroke();
}

function paint(canvas, study, id, view = "full", zoom = 1) {
  const context = contextFor(canvas, zoom);
  const variant = study.variants[id];
  const thumbnail = canvas.width < 400;
  const accent = thumbnail ? 1.24 : 1;
  if (view === "density" || view === "cells") renderField(context, variant, study.fields, view);
  drawOutline(context, study);
  if (view === "full" || view === "guides" || view === "crossings") {
    context.fillStyle = "#d4d2c8";
    context.fill("evenodd");
  }
  context.lineWidth = thumbnail ? 0.43 : 0.26;
  context.strokeStyle = "#9c998b";
  context.stroke();
  if (view === "density") return;
  if (view === "crossings") seams(context, study.fields.labels);
  context.save();
  drawOutline(context, study);
  context.clip("evenodd");
  plot(context, variant.cellular?.edges ?? [], "#51544c", 0.33 * accent);
  if (view !== "cells") {
    plot(context, variant.geometry.filter((path) => path.kind === "chord").map((p) => p.points), "#292b25", 0.54 * accent);
    plot(context, variant.geometry.filter((path) => path.kind !== "chord").map((p) => p.points), "#3a3a31", 0.34 * accent);
    const branching = variant.network?.paths ?? [];
    for (const weight of new Set(branching.map((p) => p.weight))) {
      plot(context, branching.filter((p) => p.weight === weight).map((p) => p.points), "#3b3d33", weight * accent * 0.87);
    }
  }
  context.restore();
  if (view === "guides") {
    circles(context, variant.network?.anchors ?? [], 0.95, false);
    circles(context, variant.network?.signals ?? [], 0.64, true);
  }
  if (view === "cells") circles(context, variant.cellular?.sources ?? [], 1.10, false);
  if (view === "crossings") {
    circles(context, [...study.fields.gates.values()].filter((gate) => gate.enabled).map((gate) => gate.point), 1.32, false);
    circles(context, variant.crossingPoints, 0.67, true);
  }
}

function inspect(seed) {
  current = studyFor(seed, $("approach").value, $("boundary").value);
  $("seed").value = seed;
  focus = { x: width / 2, y: height / 2 };
  renderInspection(); renderStats();
}

function renderInspection() {
  if (!current) return;
  const version = $("version").value;
  const compare = $("compare").value;
  const mode = $("view").value;
  const zoom = Number($("zoom").value);
  const other = compare === "warp" ? studyFor(current.seed, current.approach, current.boundary === "sdfWarp" ? "warp" : "sdfWarp") : current;
  const before = compare === "warp" ? version : compare === "macro" ? "macro" : matched[version] ?? "macro";
  $("left-label").textContent = `${names.get(before)} · ${labelFor(other.boundary)}`;
  $("right-label").textContent = `${names.get(version)} · ${labelFor(current.boundary)}`;
  $("explanation").textContent = descriptions[version];
  $("note").textContent = viewNotes[mode];
  paint($("left"), other, before, mode, zoom);
  paint($("right"), current, version, mode, zoom);
  const m = current.variants[version].metrics;
  $("readout").textContent = m.occupied === 0
    ? `${current.seed} · This partition has no occupied macro geometry.`
    : `${current.seed} · ${percent(m.marked)} marked · ${percent(m.quiet)} quiet neighbourhoods · ${m.crossings} crossings · ${m.contacts} guide contacts · ${m.bends} bends / ${m.stops} stops from cellular feedback`;
  for (const [seed, entries] of rows) for (const tile of entries) {
    tile.button.setAttribute("aria-pressed", String(seed === current.seed && tile.id === version));
  }
}

function createSheet() {
  for (const seed of seeds) {
    const row = document.createElement("article");
    row.className = "integrated-row";
    const title = document.createElement("h3");
    title.textContent = seed;
    row.append(title);
    const entries = [];
    for (const [id, label] of configurations) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tile";
      button.disabled = true;
      button.setAttribute("aria-label", `Inspect ${seed} · ${label}`);
      const name = document.createElement("span");
      name.textContent = label;
      const canvas = document.createElement("canvas");
      canvas.width = 252; canvas.height = 168;
      canvas.setAttribute("aria-hidden", "true");
      button.append(name, canvas);
      button.addEventListener("click", () => {
        $("version").value = id;
        inspect(seed);
        $("inspect-title").scrollIntoView({ block: "start" });
      });
      row.append(button);
      entries.push({ id, canvas, button });
    }
    rows.set(seed, entries);
    $("sheet").append(row);
  }
}

async function contactSheet() {
  const request = ++build;
  const approach = $("approach").value, boundary = $("boundary").value;
  $("sheet").setAttribute("aria-busy", "true");
  for (const entries of rows.values()) for (const tile of entries) {
    tile.button.disabled = true;
    contextFor(tile.canvas, 1);
  }
  for (const [i, seed] of seeds.entries()) {
    $("progress").textContent = `Preparing studies · ${i} of 12`;
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (request !== build) return;
    const study = studyFor(seed, approach, boundary);
    for (const tile of rows.get(seed)) {
      paint(tile.canvas, study, tile.id);
      tile.button.disabled = false;
    }
  }
  $("progress").textContent = "";
  $("sheet").setAttribute("aria-busy", "false");
  renderStats();
}

function metricRow(label, m) {
  const row = $("stats").insertRow();
  const name = document.createElement("th");
  name.scope = "row";
  name.textContent = label;
  row.append(name);
  for (const value of [
    `${percent(m.occupied)} / ${percent(m.negative)}`, percent(m.marked),
    `${percent(m.quiet)} / ${percent(m.dense)}`, `${m.paths} / ${m.branchComponents}`,
    m.contacts, m.crossings, `${m.domains} / ${m.cellComponents}`, `${m.bends} / ${m.stops}`,
  ]) row.insertCell().textContent = value;
}

function renderStats() {
  if (!current) return;
  $("stats").replaceChildren();
  if ($("scope").value === "seed") {
    for (const [id, label] of configurations) metricRow(label, current.variants[id].metrics);
  } else {
    for (const seed of seeds) {
      const study = cache.get(key(seed, current.approach, current.boundary));
      if (study) metricRow(seed, study.variants[$("version").value].metrics);
    }
  }
}

for (const { id, label } of methods) $("approach").add(new Option(label, id));
for (const [id, label] of configurations) {
  $("version").add(new Option(label, id));
  const card = document.createElement("article");
  const title = document.createElement("h3");
  title.textContent = label;
  const text = document.createElement("p");
  text.textContent = descriptions[id];
  card.append(title, text); $("methods").append(card);
}
$("settings").textContent = JSON.stringify(settings, null, 2);
$("approach").value = "hybrid";
$("version").value = "integrated";
for (const id of ["approach", "boundary"]) $(id).addEventListener("change", () => {
  inspect(current.seed); contactSheet();
});
for (const id of ["version", "compare", "view", "zoom"]) $(id).addEventListener("change", () => {
  renderInspection(); renderStats();
});
$("scope").addEventListener("change", renderStats);
$("seed-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const seed = $("seed").value.trim();
  if (seed) inspect(seed);
});
for (const id of ["left", "right"]) $(id).addEventListener("click", (event) => {
  const zoom = Number($("zoom").value);
  if (zoom === 1) return;
  const rect = event.target.getBoundingClientRect();
  const x = Math.max(width / (2 * zoom), Math.min(width - width / (2 * zoom), focus.x));
  const y = Math.max(height / (2 * zoom), Math.min(height - height / (2 * zoom), focus.y));
  focus = { x: x + ((event.clientX - rect.left) / rect.width - 0.5) * width / zoom,
    y: y + ((event.clientY - rect.top) / rect.height - 0.5) * height / zoom };
  renderInspection();
});
createSheet();
inspect("bay");
contactSheet();
