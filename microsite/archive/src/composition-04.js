import { generateFormations } from "./formations.js";
import { generateBoundaries, grid, methods, seeds, settings, tests } from "./multiscale-boundaries.js";

const $ = (id) => document.getElementById(id);
const width = grid.width * grid.unit;
const height = grid.height * grid.unit;
const neutral = "#f9f7f0";
const ink = "#2d2d26";
const fixedInputs = new Map();
const cache = new Map();
const tiles = new Map();
const raster = document.createElement("canvas");
raster.width = grid.width;
raster.height = grid.height;
const rasterContext = raster.getContext("2d");
const pixels = rasterContext.createImageData(grid.width, grid.height);
let current;
let generation = 0;
const percent = (value) => value > 0 && value < 0.0005 ? "<0.05%" : `${(100 * value).toFixed(1)}%`;

const explanations = {
  control: "Composition 03’s original polygon members are rasterised at 240 × 160 with their merged formation IDs. The occupied footprint and shared contacts are the reference for every test.",
  low: "Two octaves of seeded gradient noise are summed as f(x) = Σ pᵏ N(f₀ λᵏ x + phaseₖ). A signed-distance gradient supplies the inward unit normal n. The label at x is sampled from q = x + aM(x)f(x)n(x). The distance field supplies a direction here.",
  multi: "Five octaves use the same first two terms as Test 01. A second noise envelope selectively reduces the finer three octaves. The same normal backtrace transports all labels together.",
  warp: "Two successive coordinate maps add an independently seeded x/y gradient-noise vector to the current sample point. The second warp samples the already displaced coordinates at a higher frequency and lower amplitude. Labels are sampled directly from the source grid.",
  sdf: "A separable Euclidean distance transform estimates signed fields, positive inside. Add the same multiscale offset to the union field and to the candidate formation fields. Marching squares traces the union’s shifted zero contour. A single winning formation is assigned at every occupied location, while candidate overlaps and gaps are recorded separately.",
  sdfWarp: "Use the same two-stage coordinate map as Test 03, then bilinearly sample the signed fields at the warped coordinates. Marching squares traces the interpolated union zero contour. The strongest signed formation field supplies ownership.",
};
const notes = {
  forms: "Grey fills show occupied space. Fine seams show changes of formation ownership.",
  lines: "Solid outer lines show the extracted contours, including openings. Fine lines show shared formation boundaries.",
  overlay: "Dashed grey is the original contour. Solid dark is the transformed contour.",
  field: "Arrows point to the sampled coordinates. For the offset SDF, they indicate the equivalent signed normal displacement. Arrows are magnified 1.35×.",
  protect: "Dark background marks sections held still, with a feathered transition into lighter, more active areas. Thick lines mark the selected original geometric sections.",
};

function base(canvas) {
  const ctx = canvas.getContext("2d");
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  ctx.fillStyle = neutral;
  ctx.fillRect(0, 0, width, height);
  return ctx;
}

function path(ctx, points, close = false) {
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  if (close) ctx.closePath();
}

function drawContours(ctx, paths, color, thickness, dash = []) {
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = thickness;
  ctx.lineJoin = "round";
  ctx.setLineDash(dash);
  for (const points of paths) path(ctx, points, true);
  ctx.stroke();
  ctx.setLineDash([]);
}

function fill(ctx, sample, smoothed = true) {
  const data = pixels.data;
  for (let i = 0; i < grid.width * grid.height; i++) {
    const shade = sample(i);
    data[i * 4] = shade;
    data[i * 4 + 1] = shade;
    data[i * 4 + 2] = shade - 5;
    data[i * 4 + 3] = 255;
  }
  rasterContext.putImageData(pixels, 0, 0);
  ctx.imageSmoothingEnabled = smoothed;
  ctx.drawImage(raster, 0, 0, width, height);
}

function drawSeams(ctx, labels) {
  ctx.beginPath();
  ctx.strokeStyle = "#78796f";
  ctx.lineWidth = 0.0018;
  const cell = grid.unit;
  const stride = grid.width;
  for (let i = 0; i < labels.length; i++) {
    const id = labels[i];
    if (!id) continue;
    const col = i % stride;
    const row = Math.floor(i / stride);
    const x = col * cell;
    const y = row * cell;
    if (col < stride - 1 && labels[i + 1] && labels[i + 1] !== id) {
      ctx.moveTo(x + cell, y);
      ctx.lineTo(x + cell, y + cell);
    }
    if (row < grid.height - 1 && labels[i + stride] && labels[i + stride] !== id) {
      ctx.moveTo(x, y + cell);
      ctx.lineTo(x + cell, y + cell);
    }
  }
  ctx.stroke();
}

function drawVectors(ctx, variant) {
  if (!variant.dx) return;
  ctx.beginPath();
  ctx.lineWidth = 0.0017;
  ctx.strokeStyle = ink;
  const unit = grid.unit;
  for (let row = 5; row < grid.height; row += 10) {
    for (let col = 5; col < grid.width; col += 10) {
      const i = row * grid.width + col;
      const dx = variant.dx[i] * 1.35;
      const dy = variant.dy[i] * 1.35;
      const length = Math.hypot(dx, dy);
      if (length < 0.004) continue;
      const x = (col + 0.5) * unit;
      const y = (row + 0.5) * unit;
      const head = Math.min(0.010, length * 0.45);
      const u = dx / length;
      const v = dy / length;
      const endX = x + dx;
      const endY = y + dy;
      ctx.moveTo(x, y);
      ctx.lineTo(endX, endY);
      ctx.moveTo(endX - head * (u + 0.53 * v), endY - head * (v - 0.53 * u));
      ctx.lineTo(endX, endY);
      ctx.lineTo(endX - head * (u - 0.53 * v), endY - head * (v + 0.53 * u));
    }
  }
  ctx.stroke();
}

function draw(canvas, study, id, view = "forms") {
  const ctx = base(canvas);
  const variant = study.variants[id];
  const original = study.variants.control;
  const scale = Math.max(0.0019, width * 0.58 / canvas.width);
  if (view === "forms") {
    fill(ctx, (index) => variant.labels[index] ? 161 : 249);
    drawSeams(ctx, variant.labels);
    drawContours(ctx, variant.paths, "#595b50", scale);
  } else if (view === "lines") {
    drawSeams(ctx, variant.labels);
    drawContours(ctx, variant.paths, ink, scale * 1.30);
  } else if (view === "overlay") {
    drawContours(ctx, original.paths, "#96978a", scale * 1.30, [0.012, 0.009]);
    if (id !== "control") drawContours(ctx, variant.paths, ink, scale);
  } else if (view === "field") {
    drawContours(ctx, original.paths, "#8e9080", scale, [0.012, 0.009]);
    drawVectors(ctx, variant);
  } else if (view === "protect") {
    fill(ctx, (index) => 74 + 173 * study.protection[index]);
    drawContours(ctx, original.paths, "#74766a", scale, [0.010, 0.008]);
    ctx.beginPath();
    for (const edge of study.protect) path(ctx, [edge.a, edge.b]);
    ctx.strokeStyle = neutral;
    ctx.lineWidth = 0.006;
    ctx.stroke();
  }
}

function getStudy(seed, approach) {
  const key = JSON.stringify([seed, approach]);
  if (cache.has(key)) return cache.get(key);
  const input = fixedInputs.get(seed) ?? generateFormations(seed);
  const study = generateBoundaries(seed, approach, settings, input);
  if (seeds.includes(seed)) {
    fixedInputs.set(seed, input);
    cache.set(key, study);
  }
  return study;
}

function renderInspector() {
  if (!current) return;
  const id = $("test").value;
  const view = $("view").value;
  const metrics = current.variants[id].metrics;
  $("result-label").textContent = tests.find((test) => test.id === id).label;
  $("view-note").textContent = notes[view];
  draw($("control"), current, "control", view);
  draw($("result"), current, id, view);
  $("summary").textContent = metrics.occupied === 0 && current.variants.control.metrics.occupied === 0
    ? `${current.seed} · This starting partition has no occupied Composition 03 formations.`
    : `${current.seed} · Changed ${percent(metrics.added + metrics.removed)} · ${current.protect.length} protected sections · ${metrics.connected} connected · ${metrics.openings} enclosed`;
  for (const [seed, row] of tiles) {
    for (const tile of row) tile.button.setAttribute("aria-pressed", String(seed === current.seed && tile.id === id));
  }
}

function makeSheet() {
  for (const seed of seeds) {
    const row = document.createElement("article");
    row.className = "boundary-row";
    const heading = document.createElement("h3");
    heading.textContent = seed;
    row.append(heading);
    const cells = [];
    for (const { id, label } of tests) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tile";
      button.disabled = true;
      button.setAttribute("aria-label", `Inspect ${seed} · ${label}`);
      const title = document.createElement("span");
      title.textContent = label;
      const canvas = document.createElement("canvas");
      canvas.width = 252;
      canvas.height = 168;
      canvas.setAttribute("aria-hidden", "true");
      button.append(title, canvas);
      button.addEventListener("click", () => {
        $("test").value = id;
        inspect(seed);
        $("inspect-title").scrollIntoView({ block: "start" });
      });
      row.append(button);
      cells.push({ id, button, canvas });
    }
    $("sheet").append(row);
    tiles.set(seed, cells);
  }
}

function inspect(seed) {
  current = getStudy(seed, $("approach").value);
  $("seed").value = current.seed;
  renderInspector();
  renderStats();
}

async function renderSheet() {
  const request = ++generation;
  const approach = $("approach").value;
  $("sheet").setAttribute("aria-busy", "true");
  for (const row of tiles.values()) {
    for (const { button, canvas } of row) {
      button.disabled = true;
      base(canvas);
    }
  }
  for (const [index, seed] of seeds.entries()) {
    $("progress").textContent = `Preparing studies · ${index} of ${seeds.length}`;
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (request !== generation) return;
    const study = getStudy(seed, approach);
    for (const { id, button, canvas } of tiles.get(seed)) {
      draw(canvas, study, id);
      button.disabled = false;
    }
  }
  $("progress").textContent = "";
  $("sheet").setAttribute("aria-busy", "false");
  renderStats();
}

function appendStats(label, m) {
  const row = $("stats").insertRow();
  const heading = document.createElement("th");
  heading.scope = "row";
  heading.textContent = label;
  row.append(heading);
  for (const value of [
    percent(m.occupied), `${percent(m.added)} / ${percent(m.removed)}`, m.length.toFixed(2), `${m.curvature.toFixed(1)}°`,
    `${m.connected} / ${m.microParts}`, `${m.openings} / ${percent(m.openingArea)}`, m.frameOpen,
    `${m.lostFormations} / ${m.lostSmall}`, `${m.adjacencyLost} / ${m.adjacencyGained}`,
    `${percent(m.overlap)} / ${percent(m.seamGap)}`, m.folds === null ? "—" : percent(m.folds), percent(m.protectedChanged),
  ]) row.insertCell().textContent = value;
}

function renderStats() {
  if (!current) return;
  $("stats").replaceChildren();
  if ($("scope").value === "seed") {
    for (const { id, label } of tests) appendStats(label, current.variants[id].metrics);
  } else {
    const id = $("test").value;
    const approach = $("approach").value;
    for (const seed of seeds) {
      const study = cache.get(JSON.stringify([seed, approach]));
      if (study) appendStats(seed, study.variants[id].metrics);
    }
  }
}

for (const { id, label } of methods) $("approach").add(new Option(label, id));
for (const { id, label } of tests) {
  $("test").add(new Option(label, id));
  const article = document.createElement("article");
  const heading = document.createElement("h3");
  heading.textContent = label;
  const text = document.createElement("p");
  text.textContent = explanations[id];
  article.append(heading, text);
  $("methods").append(article);
}
$("config").textContent = JSON.stringify(settings, null, 2);
$("approach").value = "hybrid";
$("test").value = "sdfWarp";
$("seed-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const seed = $("seed").value.trim();
  if (seed) inspect(seed);
});
$("test").addEventListener("change", () => {
  renderInspector();
  renderStats();
});
$("view").addEventListener("change", renderInspector);
$("scope").addEventListener("change", renderStats);
$("approach").addEventListener("change", () => {
  inspect(current.seed);
  renderSheet();
});

makeSheet();
inspect("sill");
renderSheet();
