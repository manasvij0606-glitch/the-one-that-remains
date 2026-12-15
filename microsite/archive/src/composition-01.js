import { compareSeed, grid, studySeeds } from "./propagation.js";

const $ = (id) => document.getElementById(id);
const canvases = [$("left"), $("right")];
const modeButtons = [...document.querySelectorAll("[data-mode]")];
const cards = new Map();
const stain = [[57, 77, 72], [169, 136, 95], [100, 120, 130], [152, 116, 104], [124, 133, 98], [133, 111, 127]];
const paper = [239, 235, 224];
const min = (a, b) => Math.min(a, b);
const clamp = (value, end) => Math.max(0, Math.min(value, end));
const percent = (value) => `${(value * 100).toFixed(1)}%`;
const mix = (a, b, amount) => a.map((channel, i) => channel + (b[i] - channel) * amount);
const format = (value) => value.toFixed(3);
const cellX = (cell) => (cell % grid.columns + 0.5) * grid.cellSize;
const cellY = (cell) => (Math.floor(cell / grid.columns) + 0.5) * grid.cellSize;
const raster = document.createElement("canvas");
raster.width = grid.columns;
raster.height = grid.rows;
const rasterContext = raster.getContext("2d");
const pixels = rasterContext.createImageData(grid.columns, grid.rows);
let pair;
let mode = "composition";
let probe = 0;

function paint(target, sample) {
  for (let cell = 0; cell < grid.columns * grid.rows; cell++) {
    const color = sample(cell);
    pixels.data.set(color, cell * 4);
    pixels.data[cell * 4 + 3] = 255;
  }
  rasterContext.putImageData(pixels, 0, 0);
  const context = target.getContext("2d");
  context.setTransform(target.width / grid.width, 0, 0, target.height / grid.height, 0, 0);
  context.imageSmoothingEnabled = false;
  context.drawImage(raster, 0, 0, grid.width, grid.height);
  return context;
}

function composition(target, variant) {
  return paint(target, (cell) => {
    let color = paper;
    for (const { source, distance } of variant.regions) {
      if (distance[cell] <= source.budget) color = mix(color, stain[source.id - 1], 0.69);
    }
    return color;
  });
}

function path(context, points, color, width, dash = []) {
  if (points.length < 2) return;
  context.beginPath();
  context.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length; index++) context.lineTo(points[index].x, points[index].y);
  context.lineWidth = width;
  context.strokeStyle = color;
  context.setLineDash(dash);
  context.stroke();
  context.setLineDash([]);
}

function construction(context, spans, strong = false) {
  for (const span of spans) {
    const at = (t) => ({ x: span.x + t * span.dx, y: span.y + t * span.dy });
    const gaps = [...span.gaps].sort((a, b) => a[0] - b[0]);
    let start = 0;
    for (const [left, right] of gaps) {
      if (left > start) path(context, [at(start), at(left)], strong ? "#3b2d43" : "#45494b", 0.0035);
      path(context, [at(Math.max(start, left)), at(Math.max(start, right))], "#744b72", 0.0026, [0.007, 0.006]);
      start = Math.max(start, right);
    }
    path(context, [at(start), at(1)], strong ? "#3b2d43" : "#45494b", 0.0035);
  }
}

function dot(context, x, y, color, radius) {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fillStyle = color;
  context.fill();
}

function sources(context, current, selected = 0) {
  for (const source of current.sources) {
    if (selected && source.id !== selected) continue;
    dot(context, source.x, source.y, "#fbf7e9", 0.017);
    dot(context, source.x, source.y, "#26352f", 0.0125);
    context.font = "0.015px monospace";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#ffffff";
    context.fillText(source.id, source.x, source.y + 0.0007);
  }
}

function traceRoute(region, destination) {
  const points = [];
  let cell = destination;
  while (cell >= 0) {
    points.push({ x: cellX(cell), y: cellY(cell) });
    cell = region.previous[cell];
  }
  return points;
}

function travel(target, current, variant, sourceIndex) {
  const region = variant.regions[sourceIndex];
  const budget = region.source.budget;
  const context = paint(target, (cell) => {
    const cost = region.distance[cell] / budget;
    return cost <= 1
      ? mix([34, 73, 66], [161, 183, 167], cost)
      : mix([221, 202, 175], paper, min(1, (cost - 1) / 1.35));
  });
  construction(context, current.construction.spans);
  const route = traceRoute(region, probe);
  path(context, route, "#fcf8ef", 0.010);
  path(context, route, "#982e20", 0.004);
  dot(context, cellX(probe), cellY(probe), "#fcf8ef", 0.014);
  dot(context, cellX(probe), cellY(probe), "#982e20", 0.009);
  sources(context, current, region.source.id);
}

function inputs(current) {
  const activity = paint(canvases[0], (cell) => mix(paper, [47, 90, 72], current.fields.activity[cell]));
  construction(activity, current.construction.spans);
  sources(activity, current);
  const barriers = paint(canvases[1], (cell) =>
    mix(paper, [135, 159, 175], clamp((current.fields.baseCost[cell] - 0.82) / 2.75, 1)));
  construction(barriers, current.construction.spans, true);
  for (const crossing of current.crossings) dot(barriers, crossing.x, crossing.y, "#88486d", 0.003);
  sources(barriers, current);
}

function changes(current) {
  const loss = paint(canvases[0], (cell) => {
    const off = current.off.coverage[cell];
    const on = current.on.coverage[cell];
    if (off && !on) return [170, 77, 52];
    if (off > on) return [180, 136, 57];
    return on ? [183, 195, 177] : paper;
  });
  construction(loss, current.construction.spans);
  const sourceIndex = Number($("source").value);
  const from = current.off.regions[sourceIndex];
  const to = current.on.regions[sourceIndex];
  const delay = paint(canvases[1], (cell) => {
    const increase = to.distance[cell] - from.distance[cell];
    return mix(paper, [101, 58, 111], clamp(increase / from.source.budget, 1));
  });
  construction(delay, current.construction.spans, true);
  sources(delay, current, from.source.id);
}

const viewTexts = {
  composition: ["Crossing resistance off", "Crossing resistance on", "Colour distinguishes sources. Blended areas are reached by more than one source."],
  inputs: ["Shared activity and source positions", "Shared terrain cost and crossing edges", "Green shows higher activity. Blue shows higher terrain cost. Dotted spans are gaps; purple points mark graph edges charged a crossing penalty when resistance is on."],
  travel: ["Travel costs · resistance off", "Travel costs · resistance on", "Green is within this source’s fixed budget. Choose a source and click either panel to compare the cheapest routes to the same destination."],
  changes: ["Change in area reached", "Added cost for the selected source", "Red lost all coverage; ochre lost at least one source but remains covered. Purple shows the increase in travel cost, scaled by the selected source’s budget."],
};

function render() {
  const [left, right, note] = viewTexts[mode];
  $("left-label").textContent = left;
  $("right-label").textContent = right;
  $("view-note").textContent = note;
  $("overlay-control").hidden = mode !== "composition";
  $("source-control").hidden = mode !== "travel" && mode !== "changes";
  $("probe-control").hidden = mode !== "travel";
  $("comparison").dataset.probe = String(mode === "travel");
  for (const button of modeButtons) button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  const sourceIndex = Number($("source").value);
  if (mode === "composition") {
    for (const [index, variant] of [pair.off, pair.on].entries()) {
      const context = composition(canvases[index], variant);
      if ($("overlay").checked) construction(context, pair.construction.spans);
    }
  } else if (mode === "inputs") {
    inputs(pair);
  } else if (mode === "travel") {
    travel(canvases[0], pair, pair.off, sourceIndex);
    travel(canvases[1], pair, pair.on, sourceIndex);
    const before = pair.off.regions[sourceIndex].distance[probe];
    const after = pair.on.regions[sourceIndex].distance[probe];
    const budget = pair.sources[sourceIndex].budget;
    $("probe-status").textContent = `Cost ${format(before)} → ${format(after)} · Budget ${format(budget)} · ${before <= budget ? "reached" : "outside"} → ${after <= budget ? "reached" : "outside"}`;
  } else {
    changes(pair);
  }
}

function selectSeed(seed) {
  pair = compareSeed(seed);
  $("seed").value = pair.seed;
  const list = pair.sources.map(({ id, budget }, index) => new Option(`${id} · budget ${format(budget)}`, index));
  $("source").replaceChildren(...list);
  const changedCell = pair.off.coverage.findIndex((count, cell) => count && !pair.on.coverage[cell]);
  probe = changedCell >= 0 ? changedCell : Math.floor(grid.rows / 2) * grid.columns + Math.floor(grid.columns / 2);
  // Begin with a source directly affected at the default probe whenever one is available.
  const affected = pair.off.regions.findIndex(({ source, distance }, index) =>
    distance[probe] <= source.budget && pair.on.regions[index].distance[probe] > source.budget);
  $("source").value = String(Math.max(0, affected));
  const { arrangement, spans } = pair.construction;
  const { off, on } = pair;
  $("seed-summary").textContent =
    `${arrangement} · ${spans.length} spans · ${pair.sources.length} sources · Occupied ${percent(off.metrics.occupied)} → ${percent(on.metrics.occupied)}`;
  for (const [name, card] of cards) card.setAttribute("aria-pressed", String(name === seed));
  render();
}

function addStudy(current) {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "study";
  card.setAttribute("aria-label", `Inspect seed ${current.seed}`);
  card.setAttribute("aria-pressed", String(current.seed === pair.seed));
  const visuals = document.createElement("span");
  visuals.className = "pair";
  for (const variant of [current.off, current.on]) {
    const image = document.createElement("canvas");
    image.width = 240;
    image.height = 160;
    image.setAttribute("aria-hidden", "true");
    composition(image, variant);
    visuals.append(image);
  }
  const caption = document.createElement("span");
  caption.className = "study-name";
  const name = document.createElement("span");
  name.textContent = current.seed;
  const arrangement = document.createElement("small");
  arrangement.textContent = current.construction.arrangement;
  caption.append(name, arrangement);
  card.append(visuals, caption);
  card.addEventListener("click", () => {
    mode = "composition";
    selectSeed(current.seed);
    $("inspect-title").scrollIntoView({ block: "start" });
  });
  cards.set(current.seed, card);
  $("sheet").append(card);
}

function addMeasurement(current) {
  const a = current.off.metrics;
  const b = current.on.metrics;
  const arrow = (metric, formatter = String) => `${formatter(a[metric])} → ${formatter(b[metric])}`;
  const oneDecimal = (value) => value > 0 && value < 0.001 ? "<0.1%" : percent(value);
  const row = $("results").insertRow();
  const label = document.createElement("th");
  label.scope = "row";
  label.textContent = current.seed;
  row.append(label);
  for (const value of [
    `${current.construction.arrangement} · ${current.construction.spans.length}`, arrow("occupied", percent),
    arrow("overlap", percent), arrow("components"), arrow("openings"), arrow("openingArea", oneDecimal),
    percent(current.boundaryChange),
  ]) row.insertCell().textContent = value;
}

$("seed-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const seed = $("seed").value.trim();
  if (seed) selectSeed(seed);
});
$("overlay").addEventListener("change", render);
$("source").addEventListener("change", render);
for (const button of modeButtons) {
  button.addEventListener("click", () => {
    mode = button.dataset.mode;
    render();
  });
}
for (const canvas of canvases) {
  canvas.addEventListener("click", (event) => {
    if (mode !== "travel") return;
    const bounds = canvas.getBoundingClientRect();
    const col = clamp(Math.floor((event.clientX - bounds.left) / bounds.width * grid.columns), grid.columns - 1);
    const row = clamp(Math.floor((event.clientY - bounds.top) / bounds.height * grid.rows), grid.rows - 1);
    probe = row * grid.columns + col;
    render();
  });
}
for (const button of document.querySelectorAll("[data-step]")) {
  button.addEventListener("click", () => {
    const [dx, dy] = button.dataset.step.split(",").map(Number);
    const col = clamp(probe % grid.columns + 4 * dx, grid.columns - 1);
    const row = clamp(Math.floor(probe / grid.columns) + 4 * dy, grid.rows - 1);
    probe = row * grid.columns + col;
    render();
  });
}

selectSeed(studySeeds[0]);
for (const seed of studySeeds) {
  const current = compareSeed(seed);
  addStudy(current);
  addMeasurement(current);
}
$("sheet").setAttribute("aria-busy", "false");
