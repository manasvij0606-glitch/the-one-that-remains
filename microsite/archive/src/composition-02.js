import { generateComparison, methods, seeds, size, sizeEffects } from "./spatial-organisation.js";

const $ = (id) => document.getElementById(id);
const fixed = new Map();
const cards = new Map();
const panels = new Map();
const canvasArea = size.width * size.height;
const paper = "#faf8f2";
const ink = "#282923";
let selected;
let view = "regions";
let inspected = null;

const percent = (value) => `${(value * 100).toFixed(1)}%`;
const score = (value) => value === null ? "—" : value.toFixed(3);
const proportion = (part, whole) => whole ? percent(part / whole) : "—";
const viewNotes = {
  regions: "Raw shows every region. Occupied shows only regions that pass the quiet-field rule.",
  geometry: "Power shows sites and signed weights (×100). Subdivision labels cuts in generation order. Hybrid uses solid inherited edges and dashed cuts; dots mark where the cuts meet their guide edges.",
  quiet: "Darker tones in the raw view mean higher quiet scores. The occupied view shows the average score of each retained region. Click either view to read a region’s area and quiet score.",
  connections: "Lines link the centres of regions with a shared edge. In the occupied view, occupied groups use graded fills; frame-connected open areas have dashed outlines and enclosed openings have dotted outlines.",
};

function polygonPath(context, polygon, begin = true) {
  if (begin) context.beginPath();
  context.moveTo(polygon[0].x, polygon[0].y);
  for (const point of polygon.slice(1)) context.lineTo(point.x, point.y);
  context.closePath();
}

function line(context, a, b, color, width, dash = []) {
  context.beginPath();
  context.moveTo(a.x, a.y);
  context.lineTo(b.x, b.y);
  context.strokeStyle = color;
  context.lineWidth = width;
  context.setLineDash(dash);
  context.stroke();
  context.setLineDash([]);
}

function mark(context, point, radius, fill, outline = ink) {
  context.beginPath();
  context.arc(point.x, point.y, radius, 0, 2 * Math.PI);
  context.fillStyle = fill;
  context.strokeStyle = outline;
  context.lineWidth = 0.0016;
  context.fill();
  context.stroke();
}

function label(context, point, text, color = ink) {
  context.font = "0.025px monospace";
  context.textBaseline = "middle";
  context.textAlign = "center";
  context.strokeStyle = paper;
  context.lineWidth = 0.007;
  context.strokeText(text, point.x, point.y);
  context.fillStyle = color;
  context.fillText(text, point.x, point.y);
}

const grey = (tone) => `rgb(${tone} ${tone} ${tone - 4})`;

function field(context, fields) {
  const dx = size.width / fields.columns;
  const dy = size.height / fields.rows;
  for (let row = 0; row < fields.rows; row++) {
    for (let column = 0; column < fields.columns; column++) {
      context.fillStyle = grey(Math.round(240 - 152 * fields.quiet[row * fields.columns + column]));
      context.fillRect(column * dx, row * dy, dx + 0.002, dy + 0.002);
    }
  }
}

function geometry(context, study, id, run, occupied) {
  context.save();
  if (occupied) {
    context.beginPath();
    for (const cell of run.regions) if (cell.occupied) polygonPath(context, cell.polygon, false);
    context.clip();
  }
  if (id === "power") {
    for (const site of study.placement.sites) {
      const hidden = study.hiddenSites.includes(site.id);
      mark(context, site, 0.010, hidden ? paper : ink);
      const text = `${site.weight >= 0 ? "+" : ""}${(100 * site.weight).toFixed(1)}${hidden ? "*" : ""}`;
      label(context, { x: Math.max(0.045, Math.min(size.width - 0.045, site.x)), y: Math.max(0.017, site.y - 0.023) }, text);
    }
  } else if (id === "subdivision") {
    for (const cut of run.cuts) {
      line(context, cut.a, cut.b, ink, 0.006 / Math.sqrt(cut.depth));
      label(context, { x: (cut.a.x + cut.b.x) / 2, y: (cut.a.y + cut.b.y) / 2 }, String(cut.order));
    }
  } else {
    for (const edge of study.inherited) line(context, edge.a, edge.b, ink, 0.003);
    for (const cut of run.cuts) {
      line(context, cut.a, cut.b, paper, 0.008);
      line(context, cut.a, cut.b, ink, 0.003, [0.013, 0.009]);
      mark(context, cut.through, 0.009, paper);
    }
  }
  context.restore();
}

function connections(context, run, occupied) {
  const byId = new Map(run.regions.map((cell) => [cell.id, cell]));
  for (const edge of run.edges) {
    const [a, b] = edge.ids.map((id) => byId.get(id));
    if (occupied && (!a.occupied || !b.occupied)) continue;
    const midpoint = { x: (edge.a.x + edge.b.x) / 2, y: (edge.a.y + edge.b.y) / 2 };
    line(context, a.center, midpoint, "#35352e", 0.0024);
    line(context, midpoint, b.center, "#35352e", 0.0024);
  }
  for (const cell of run.regions) {
    if (!occupied || cell.occupied) mark(context, cell.center, 0.007, "#35352e");
  }
  if (!occupied) return;
  for (const component of run.metrics.openParts) {
    for (const id of component.regionIds) {
      polygonPath(context, byId.get(id).polygon);
      context.strokeStyle = component.edge ? "#8a897e" : ink;
      context.lineWidth = component.edge ? 0.0025 : 0.004;
      context.setLineDash(component.edge ? [0.011, 0.008] : [0.003, 0.009]);
      context.stroke();
    }
  }
  context.setLineDash([]);
}

function draw(canvas, study, id, occupied, mode = "regions") {
  const run = study.runs[id];
  const context = canvas.getContext("2d");
  context.setTransform(canvas.width / size.width, 0, 0, canvas.height / size.height, 0, 0);
  context.fillStyle = paper;
  context.fillRect(0, 0, size.width, size.height);
  if (mode === "quiet" && !occupied) field(context, study.fields);
  const groupShades = new Map();
  if (mode === "connections" && occupied) {
    const groups = [...run.metrics.occupiedParts].sort((a, b) => b.area - a.area);
    groups.forEach((part, index) => part.regionIds.forEach((regionId) => groupShades.set(regionId, 158 + 22 * (index % 4))));
  }
  for (const cell of run.regions) {
    if (occupied && !cell.occupied) continue;
    polygonPath(context, cell.polygon);
    if (mode !== "quiet" || occupied) {
      const shade = mode === "quiet" ? Math.round(240 - 152 * cell.quietMean) : groupShades.get(cell.id);
      context.fillStyle = shade === undefined ? "#c8c7be" : grey(shade);
      context.fill();
    }
  }
  context.strokeStyle = "#595a50";
  context.lineWidth = Math.max(0.0022, 0.75 * size.width / canvas.width);
  for (const cell of run.regions) {
    if (occupied && !cell.occupied) continue;
    polygonPath(context, cell.polygon);
    context.stroke();
  }
  if (mode === "geometry") geometry(context, study, id, run, occupied);
  if (mode === "connections") connections(context, run, occupied);
  if (inspected?.method === id && inspected.seed === study.seed && mode === "quiet") {
    polygonPath(context, inspected.region.polygon);
    context.lineWidth = 0.007;
    context.strokeStyle = ink;
    context.setLineDash([0.015, 0.005]);
    context.stroke();
    context.setLineDash([]);
  }
  context.strokeStyle = "#a3a095";
  context.lineWidth = Math.max(0.0022, size.width / canvas.width);
  context.strokeRect(0, 0, size.width, size.height);
}

function pickRegion(event, method) {
  if (view !== "quiet") return;
  const bounds = event.target.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / bounds.width * size.width;
  const y = (event.clientY - bounds.top) / bounds.height * size.height;
  const region = selected.runs[method.id].regions.find(({ polygon }) => polygon.every((point, i) => {
    const next = polygon[(i + 1) % polygon.length];
    return (next.x - point.x) * (y - point.y) - (next.y - point.y) * (x - point.x) >= -1e-8;
  }));
  if (!region) return;
  inspected = { method: method.id, seed: selected.seed, region };
  render();
  $("seed-stats").textContent = `${method.label} · ${region.id} · Area ${percent(region.area / canvasArea)} · Quiet score ${score(region.quietMean)} · ${region.occupied ? "occupied" : "open"}`;
}

function makePair(method, width, interactive = false) {
  const pair = document.createElement("div");
  pair.className = "pair";
  const canvases = ["Raw", "Occupied"].map((name) => {
    const figure = document.createElement("figure");
    const caption = document.createElement("figcaption");
    caption.textContent = name;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = width * 2 / 3;
    if (interactive) {
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `${method.label} · ${name.toLowerCase()}`);
      canvas.addEventListener("click", (event) => pickRegion(event, method));
    } else canvas.setAttribute("aria-hidden", "true");
    figure.append(caption, canvas);
    pair.append(figure);
    return canvas;
  });
  return { pair, canvases };
}

function methodDescription(study, id) {
  const run = study.runs[id];
  if (id === "power") {
    const { sites, clustering, weightRange } = study.placement;
    return `${sites.length} sites · ${study.hiddenSites.length} hidden (*) · Clustering ${clustering.toFixed(2)} · Weight scale ${weightRange.toFixed(3)}`;
  }
  if (id === "subdivision") {
    return `${run.cuts.length} cuts · Depth ${Math.max(...run.regions.map((cell) => cell.depth))}/${run.settings.maxDepth} · Minimum child ${percent(run.settings.minimum / canvasArea)}`;
  }
  const parents = new Set(run.cuts.map((cut) => cut.guide.ids.find((id) =>
    cut.parentId === id || cut.parentId.startsWith(`${id}.`))));
  return `${study.runs.power.regions.length} inherited cells · ${parents.size} subdivided · ${run.cuts.length} guided cuts`;
}

function render() {
  $("view-note").textContent = viewNotes[view];
  $("panels").dataset.view = view;
  $("seed-stats").textContent = "";
  for (const button of document.querySelectorAll("[data-view]")) {
    button.setAttribute("aria-pressed", String(button.dataset.view === view));
  }
  for (const { id } of methods) {
    const { canvases, detail } = panels.get(id);
    const stats = selected.runs[id].metrics;
    detail.textContent = `${methodDescription(selected, id)}. ${stats.rawCount} raw, ${stats.occupiedCount} occupied (${percent(stats.occupiedArea)}).`;
    draw(canvases[0], selected, id, false, view);
    draw(canvases[1], selected, id, true, view);
  }
}

function insertRow(table, heading, values) {
  const row = table.insertRow();
  const header = document.createElement("th");
  header.scope = "row";
  header.textContent = heading;
  row.append(header);
  for (const value of values) row.insertCell().textContent = value;
}

function renderBands() {
  const pooled = $("band-scope").value === "all";
  const studies = pooled ? [...fixed.values()] : [selected];
  $("bands").replaceChildren();
  $("band-caption").textContent = pooled
    ? "Results pooled across the 12 fixed seeds. Proportions count cells equally."
    : `Seed ${selected.seed}. Proportions count cells equally.`;
  for (const { id, label } of methods) {
    for (const band of sizeEffects(studies.flatMap((study) => study.runs[id].regions))) {
      insertRow($("bands"), label, [
        band.label, band.count, proportion(band.occupied, band.count), score(band.mean), score(band.spread),
        proportion(band.nearThreshold, band.count),
      ]);
    }
  }
}

function selectSeed(seed) {
  selected = fixed.get(seed) ?? generateComparison(seed);
  inspected = null;
  $("seed").value = selected.seed;
  for (const [name, button] of cards) button.setAttribute("aria-pressed", String(name === seed));
  render();
  renderBands();
}

function addContact(study) {
  const row = document.createElement("article");
  row.className = "sheet-row";
  const heading = document.createElement("div");
  heading.className = "seed-row-header";
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = study.seed;
  button.setAttribute("aria-label", `Inspect seed ${study.seed}`);
  button.addEventListener("click", () => {
    selectSeed(study.seed);
    $("inspect-heading").scrollIntoView({ block: "start" });
  });
  cards.set(study.seed, button);
  heading.append(button);
  row.append(heading);
  for (const method of methods) {
    const tile = document.createElement("div");
    tile.className = "tile";
    const title = document.createElement("h3");
    title.className = "method-name";
    title.textContent = method.label;
    const { pair, canvases } = makePair(method, 270);
    draw(canvases[0], study, method.id, false);
    draw(canvases[1], study, method.id, true);
    tile.append(title, pair);
    row.append(tile);
  }
  $("sheet").append(row);
}

for (const method of methods) {
  const card = document.createElement("article");
  card.className = "inspect-card";
  const heading = document.createElement("header");
  const title = document.createElement("h3");
  title.className = "method-name";
  title.textContent = method.label;
  const detail = document.createElement("p");
  detail.className = "method-detail";
  const { pair, canvases } = makePair(method, 720, true);
  heading.append(title, detail);
  card.append(heading, pair);
  $("panels").append(card);
  panels.set(method.id, { canvases, detail });
}

for (const seed of seeds) {
  const study = generateComparison(seed);
  fixed.set(seed, study);
  addContact(study);
  for (const { id, label } of methods) {
    const stats = study.runs[id].metrics;
    const degrees = Object.entries(stats.adjacency).map(([degree, count]) => `${degree}×${count}`).join(", ");
    insertRow($("measurements"), seed, [
      label, `${stats.rawCount} → ${stats.occupiedCount}`,
      [stats.smallest, stats.median, stats.largest].map(percent).join(" / "), degrees,
      percent(stats.occupiedArea), `${stats.occupiedParts.length} / ${percent(stats.largestOccupied)}`,
      percent(stats.openArea), `${stats.frameOpen} / ${stats.enclosedOpen}`, percent(stats.largestOpen),
    ]);
  }
}
$("sheet").setAttribute("aria-busy", "false");
for (const button of document.querySelectorAll("[data-view]")) {
  button.addEventListener("click", () => {
    view = button.dataset.view;
    inspected = null;
    render();
  });
}
$("band-scope").addEventListener("change", renderBands);
$("seed-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const seed = $("seed").value.trim();
  if (seed) selectSeed(seed);
});
selectSeed(seeds[0]);
