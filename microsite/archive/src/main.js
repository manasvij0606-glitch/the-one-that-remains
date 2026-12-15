import { generateWall, wallSize } from "./wall.js";

const contactSeeds = [
  "lintel", "threshold", "alcove", "abutment",
  "partition", "sill", "jamb", "pier",
  "return", "bay", "setback", "recess",
];

const canvas = document.getElementById("wall");
const sheet = document.getElementById("sheet");
const input = document.getElementById("seed");
const seedLabel = document.getElementById("current-seed");
const summary = document.getElementById("wall-summary");
const key = document.getElementById("diagnostic-key");
const viewButtons = [...document.querySelectorAll("[data-view]")];
const studies = new Map();
const thumbnails = new Map();
const heatmaps = new WeakMap();
let view = "composition";
let wall;

function traceRegion(context, region) {
  context.beginPath();
  for (const ring of region.rings) {
    context.moveTo(ring[0].x, ring[0].y);
    for (const point of ring.slice(1)) context.lineTo(point.x, point.y);
    context.closePath();
  }
}

function drawPaths(context, paths) {
  context.beginPath();
  for (const [start, ...rest] of paths) {
    context.moveTo(start.x, start.y);
    for (const point of rest) context.lineTo(point.x, point.y);
  }
  context.stroke();
}

function drawComposition(context, model) {
  context.fillStyle = "#eeebe2";
  context.fillRect(0, 0, wallSize.width, wallSize.height);
  const massColors = ["#6e7976", "#939a8e", "#9e9e90", "#a5a69a"];
  let massIndex = 0;
  for (const region of model.regions) {
    if (region.kind !== "mass") continue;
    traceRegion(context, region);
    context.fillStyle = massColors[Math.min(massIndex, massColors.length - 1)];
    context.fill("evenodd");
    massIndex++;
  }
  const footprintColors = {
    core: "#e9dec8", near: "#bda587", far: "#566461",
    branch: "#c1beab", outer: "#c7b49e", opposite: "#a49176",
    edge: "#888e7f", counterpart: "#afa991",
  };
  const footprints = model.regions.filter((region) => region.kind === "footprint");
  for (const region of footprints.sort((a, b) => b.area - a.area)) {
    traceRegion(context, region);
    context.fillStyle = footprintColors[region.sourceId];
    context.globalAlpha = 0.84;
    context.fill("evenodd");
  }
  context.globalAlpha = 1;
  context.strokeStyle = "#343e3b";
  context.lineWidth = 0.0018;
  for (const division of model.divisions) drawPaths(context, division.paths);
}

function densityImage(model) {
  if (heatmaps.has(model)) return heatmaps.get(model);
  const { columns, rows, values } = model.density;
  const image = document.createElement("canvas");
  image.width = columns + 1;
  image.height = rows + 1;
  const context = image.getContext("2d");
  const pixels = context.createImageData(image.width, image.height);
  const low = [240, 234, 224];
  const high = [29, 79, 75];
  for (let index = 0; index < values.length; index++) {
    const strength = Math.min(1, values[index] / 1.17);
    for (let channel = 0; channel < 3; channel++) {
      pixels.data[index * 4 + channel] = low[channel] + (high[channel] - low[channel]) * strength;
    }
    pixels.data[index * 4 + 3] = 255;
  }
  context.putImageData(pixels, 0, 0);
  heatmaps.set(model, image);
  return image;
}

function drawDiagnostics(context, model) {
  const { columns, rows } = model.density;
  const dx = wallSize.width / columns;
  const dy = wallSize.height / rows;
  context.drawImage(densityImage(model), -dx / 2, -dy / 2, wallSize.width + dx, wallSize.height + dy);
  context.lineWidth = 0.002;
  for (const region of model.regions) {
    traceRegion(context, region);
    context.strokeStyle = region.kind === "mass" ? "#faf4db" : "#273e38";
    context.setLineDash(region.kind === "mass" ? [] : [0.008, 0.006]);
    context.stroke();
  }
  context.setLineDash([0.008, 0.009]);
  context.strokeStyle = "#f4e2bb";
  const anchors = new Map(model.anchors.map((anchor) => [anchor.id, anchor]));
  drawPaths(context, model.connections.map((link) => link.anchorIds.map((id) => anchors.get(id))));
  context.setLineDash([]);
  for (const anchor of model.anchors) {
    const quiet = anchor.role === "quiet";
    context.beginPath();
    if (quiet) {
      const radius = 0.011;
      context.moveTo(anchor.x, anchor.y - radius);
      context.lineTo(anchor.x + radius, anchor.y);
      context.lineTo(anchor.x, anchor.y + radius);
      context.lineTo(anchor.x - radius, anchor.y);
      context.closePath();
    } else {
      context.arc(anchor.x, anchor.y, anchor.role === "fragment" ? 0.006 : 0.009, 0, Math.PI * 2);
    }
    context.fillStyle = quiet ? "#92452e" : "#f1cc82";
    context.strokeStyle = "#233b36";
    context.fill();
    context.stroke();
  }
}

function draw(target, model, mode = "composition") {
  const context = target.getContext("2d");
  context.setTransform(target.width / wallSize.width, 0, 0, target.height / wallSize.height, 0, 0);
  if (mode === "diagnostics") drawDiagnostics(context, model);
  else drawComposition(context, model);
}

function resizePreview() {
  if (!wall) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
  const height = Math.max(1, Math.round(width / wallSize.width));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  draw(canvas, wall, view);
}

function selectWall(seed) {
  wall = studies.get(seed) ?? generateWall(seed);
  input.value = wall.seed;
  seedLabel.textContent = wall.seed;
  for (const [name, button] of thumbnails) button.setAttribute("aria-pressed", String(name === seed));
  const activeArea = wall.regions.filter((region) => region.kind === "mass").reduce((area, region) => area + region.area, 0);
  const open = Math.round(100 * (1 - activeArea / wallSize.width));
  summary.textContent = `${wall.regions.length} regions · ${open}% open surface`;
  resizePreview();
}

function setView(mode) {
  view = mode;
  key.hidden = mode !== "diagnostics";
  canvas.setAttribute("aria-label", mode === "diagnostics"
    ? "Density field, spatial anchors and region boundaries" : "Generated wall composition");
  for (const button of viewButtons) button.setAttribute("aria-pressed", String(button.dataset.view === mode));
  resizePreview();
}

for (const seed of contactSeeds) {
  const model = generateWall(seed);
  studies.set(seed, model);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "study";
  button.setAttribute("aria-label", `Inspect seed ${seed}`);
  button.setAttribute("aria-pressed", "false");
  const image = document.createElement("canvas");
  image.width = 600;
  image.height = 400;
  image.setAttribute("aria-hidden", "true");
  const caption = document.createElement("span");
  caption.textContent = seed;
  button.append(image, caption);
  button.addEventListener("click", () => {
    selectWall(seed);
    setView("composition");
    canvas.scrollIntoView({ block: "nearest" });
  });
  sheet.append(button);
  thumbnails.set(seed, button);
  draw(image, model);
}

document.getElementById("seed-form").addEventListener("submit", (event) => {
  event.preventDefault();
  selectWall(input.value.trim() || contactSeeds[0]);
});
document.getElementById("new-seed").addEventListener("click", () => {
  const random = crypto.getRandomValues(new Uint32Array(2));
  selectWall(`wall-${random[0].toString(36)}${random[1].toString(36)}`);
});
for (const button of viewButtons) button.addEventListener("click", () => setView(button.dataset.view));

selectWall(contactSeeds[0]);
const observer = new ResizeObserver(resizePreview);
observer.observe(canvas);
