import { generateFormations, grid, methods, operations, seeds } from "./formations.js";

const $ = (id) => document.getElementById(id);
const fixed = new Map();
const tiles = [];
const extent = { width: grid.width * grid.unit, height: grid.height * grid.unit };
const raster = document.createElement("canvas");
raster.width = grid.width;
raster.height = grid.height;
const rasterContext = raster.getContext("2d");
const pixels = rasterContext.createImageData(grid.width, grid.height);
let study;

const baselineFor = {
  source: "raw", merge: "source", deform: "source", retain: "merge", topology: "source",
  erode: "source", formed: "merge", combined: "formed",
};
const names = {
  raw: "Full partition", source: "Original occupied regions", merge: "Merged formations",
  deform: "Deformed original regions", retain: "Merged + retained edges", topology: "After gap closing",
  erode: "After interior erosion", formed: "Merged + deformed", combined: "Combined result",
};
const descriptions = {
  source: "The full Composition 02 partition and its original occupied regions.",
  merge: "Adjacent occupied regions join if shared contact, size balance and local continuity score well enough. A cap limits the size of each group.",
  deform: "A shared, activity-weighted displacement field bends the existing boundaries. The same map moves both sides of a shared edge.",
  retain: "The same merged formations, with selected fragments of their original shared edges restored.",
  topology: "Dilation followed by erosion can bridge a narrow channel. An enclosed space is counted if the remaining cavity loses its connection to the frame.",
  erode: "A high quiet score can remove material deep inside an occupied area. Distance to the outer boundary protects a rim.",
  formed: "The same merged formations with the shared deformation applied.",
  combined: "The merged and deformed control gains gap closing, interior erosion and retained edge fragments.",
};
const viewNotes = {
  forms: "Fine lines distinguish adjacent regions or formations. Dark segments inside formations are retained divisions.",
  edges: "Dashed lines show original shared edges. Solid dark segments show retained portions. The underlying fills show the current formations.",
  topology: "Dark grey marks enclosed empty pockets. Light grey marks empty areas connected to the frame.",
  change: "Dark grey was added and light grey was removed. The result is compared with the occupied control, or with the full partition in Original partitions.",
};
const percent = (value) => value > 0 && value < 0.001 ? "<0.1%" : `${(value * 100).toFixed(1)}%`;
const ink = "#292921";

function baseContext(canvas) {
  const context = canvas.getContext("2d");
  context.setTransform(canvas.width / extent.width, 0, 0, canvas.height / extent.height, 0, 0);
  return context;
}

function trace(context, a, b) {
  context.moveTo(a.x, a.y);
  context.lineTo(b.x, b.y);
}

function drawRaw(canvas, run) {
  const context = baseContext(canvas);
  context.fillStyle = "#d1cfc4";
  context.fillRect(0, 0, extent.width, extent.height);
  context.beginPath();
  for (const { a, b } of run.edges) trace(context, a, b);
  context.strokeStyle = "#56574e";
  context.lineWidth = Math.max(0.002, 0.65 * extent.width / canvas.width);
  context.stroke();
}

function isTransition(labels, index) {
  const value = labels[index];
  const x = index % grid.width;
  const y = Math.floor(index / grid.width);
  return (x + 1 < grid.width && labels[index + 1] && labels[index + 1] !== value)
    || (y + 1 < grid.height && labels[index + grid.width] && labels[index + grid.width] !== value);
}

function paint(canvas, variant, view, control) {
  const open = view === "topology" ? new Set(variant.openParts.filter((part) => part.touchesFrame).map((part) => part.id)) : null;
  const data = pixels.data;
  for (let i = 0; i < variant.labels.length; i++) {
    const isOccupied = Boolean(variant.labels[i]);
    let tone;
    if (view === "change") {
      const wasOccupied = Boolean(control[i]);
      if (isOccupied && !wasOccupied) tone = 60;
      else if (!isOccupied && wasOccupied) tone = 182;
      else tone = isOccupied ? 220 : 250;
    } else if (view === "topology") {
      tone = isOccupied ? 242 : open.has(variant.voidLabels[i]) ? 214 : 72;
    } else {
      tone = isOccupied ? (isTransition(variant.labels, i) ? 103 : 195) : 250;
    }
    data[i * 4] = tone;
    data[i * 4 + 1] = tone;
    data[i * 4 + 2] = tone - 4;
    data[i * 4 + 3] = 255;
  }
  rasterContext.putImageData(pixels, 0, 0);
  const context = baseContext(canvas);
  context.imageSmoothingEnabled = view === "forms" || view === "edges";
  context.drawImage(raster, 0, 0, extent.width, extent.height);
  return context;
}

function draw(canvas, run, id, view, control) {
  if (id === "raw") {
    drawRaw(canvas, run);
    return;
  }
  const variant = run.variants[id];
  const context = paint(canvas, variant, view, control);
  if (view === "edges") {
    context.beginPath();
    for (const { a, b } of run.edges) trace(context, a, b);
    context.setLineDash([0.010, 0.009]);
    context.strokeStyle = "#545449";
    context.lineWidth = 0.002;
    context.stroke();
    context.setLineDash([]);
  }
  if (view === "forms" || view === "edges") {
    context.beginPath();
    for (const { a, b } of variant.traces) trace(context, a, b);
    context.strokeStyle = ink;
    context.lineWidth = Math.max(0.0037, extent.width / canvas.width);
    context.stroke();
  }
}

function renderInspector() {
  const operation = $("operation").value;
  const method = $("method").value;
  const view = $("view").value;
  const baseline = baselineFor[operation];
  const run = study.methods[method];
  const control = baseline === "raw" ? run.raw : run.variants[baseline].labels;
  $("baseline-label").textContent = names[baseline];
  $("result-label").textContent = names[operation];
  $("operation-note").textContent = descriptions[operation];
  $("view-note").textContent = viewNotes[view];
  draw($("baseline"), run, baseline, view, control);
  draw($("result"), run, operation, view, control);
  const m = run.variants[operation].metrics;
  const settings = run.settings;
  const radius = ["topology", "erode", "combined"].includes(operation)
    ? ` · Distance radius ${settings.radius} cells` : "";
  const quiet = operation === "erode" || operation === "combined"
    ? ` · Interior threshold ${settings.threshold.toFixed(3)}` : "";
  $("summary").textContent = `${study.seed} · ${m.groups} groups · ${m.connected} connected · ${m.holes} enclosed (${percent(m.holeArea)}) · χ ${m.euler}${radius}${quiet}`;
}

function select(seed) {
  study = fixed.get(seed) ?? generateFormations(seed);
  $("seed").value = study.seed;
  updateSelection();
  renderInspector();
  renderMetrics();
}

function updateSelection() {
  for (const tile of tiles) {
    tile.button.setAttribute("aria-pressed", String(tile.study.seed === study.seed && tile.method === $("method").value));
  }
}

function addRow(current) {
  const row = document.createElement("article");
  row.className = "sheet-row";
  const title = document.createElement("h3");
  title.textContent = current.seed;
  row.append(title);
  for (const method of methods) {
    const button = document.createElement("button");
    button.className = "tile";
    button.type = "button";
    button.setAttribute("aria-label", `Inspect ${current.seed} · ${method.label}`);
    const label = document.createElement("span");
    label.textContent = method.label;
    const pair = document.createElement("span");
    pair.className = "pair";
    const canvases = Array.from({ length: 2 }, () => {
      const canvas = document.createElement("canvas");
      canvas.width = 252;
      canvas.height = 168;
      canvas.setAttribute("aria-hidden", "true");
      pair.append(canvas);
      return canvas;
    });
    button.append(label, pair);
    button.addEventListener("click", () => {
      $("method").value = method.id;
      select(current.seed);
      $("inspect-title").scrollIntoView({ block: "start" });
    });
    row.append(button);
    tiles.push({ button, study: current, method: method.id, canvases });
  }
  $("sheet").append(row);
}

function renderSheet() {
  const operation = $("operation").value;
  const baseline = baselineFor[operation];
  for (const tile of tiles) {
    const run = tile.study.methods[tile.method];
    draw(tile.canvases[0], run, baseline, "forms");
    draw(tile.canvases[1], run, operation, "forms");
  }
}

function areaRange(values) {
  if (!values.length) return "—";
  const mid = (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
  return [values[0], mid, values.at(-1)].map(percent).join(" / ");
}

function addStats(label, variant) {
  const row = $("measurements").insertRow();
  const heading = document.createElement("th");
  heading.scope = "row";
  heading.textContent = label;
  row.append(heading);
  const { metrics, formationAreas } = variant;
  for (const value of [
    metrics.groups, areaRange(formationAreas), percent(metrics.occupied), metrics.connected,
    `${metrics.open} / ${percent(metrics.openArea)}`, `${metrics.holes} / ${percent(metrics.holeArea)}`, metrics.euler,
    `${metrics.perimeter.toFixed(2)} / ${metrics.boundaryRatio.toFixed(2)}`,
    metrics.retained === null ? "—" : percent(metrics.retained),
  ]) row.insertCell().textContent = value;
}

function renderMetrics() {
  $("measurements").replaceChildren();
  if ($("stats-scope").value === "seeds") {
    const operation = $("operation").value;
    const baseline = baselineFor[operation] === "raw" ? "source" : baselineFor[operation];
    for (const current of fixed.values()) {
      for (const { id, label } of methods) {
        if (baseline !== operation) addStats(`${current.seed} · ${label} · control`, current.methods[id].variants[baseline]);
        addStats(`${current.seed} · ${label}`, current.methods[id].variants[operation]);
      }
    }
    return;
  }
  const run = study.methods[$("method").value];
  const areas = run.regions.map((region) => region.area / (extent.width * extent.height)).sort((a, b) => a - b);
  const row = $("measurements").insertRow();
  const header = document.createElement("th");
  header.scope = "row";
  header.textContent = "Full partition";
  row.append(header);
  for (const value of [areas.length, areaRange(areas), "100.0%", "1", "0 / 0.0%", "0 / 0.0%", "1", "—", "—"]) {
    row.insertCell().textContent = value;
  }
  for (const op of operations) addStats(names[op.id], run.variants[op.id]);
}

for (const { id, label } of operations) $("operation").add(new Option(label, id));
for (const { id, label } of methods) $("method").add(new Option(label, id));
$("operation").value = "combined";

$("operation").addEventListener("change", () => {
  renderInspector();
  renderSheet();
  renderMetrics();
});
$("method").addEventListener("change", () => {
  updateSelection();
  renderInspector();
  renderMetrics();
});
$("view").addEventListener("change", renderInspector);
$("stats-scope").addEventListener("change", renderMetrics);
$("seed-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const seed = $("seed").value.trim();
  if (seed) select(seed);
});

for (const seed of seeds) {
  const current = generateFormations(seed);
  fixed.set(seed, current);
  addRow(current);
}
select("sill");
renderSheet();
$("sheet").setAttribute("aria-busy", "false");
