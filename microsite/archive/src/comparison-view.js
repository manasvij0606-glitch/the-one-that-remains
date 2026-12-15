import { comparisonSeeds, generateComposition, modes, palette } from "./comparison-composition.js";
import { cell, clamp, grid, point, size } from "./prototype-spatial.js";
import { parseSeedValue, randomIndex, randomSeedValue, resolveSeed } from "./seed-values.js";

const byId = (id) => document.getElementById(id);
const ui = Object.fromEntries(["art", "detail", "mode", "system", "seed", "zoom", "status", "sheets"].map((id) => [id, byId(id)]));
const cache = new Map();
const standard = new Set(comparisonSeeds);
let current, activeSeed, focus, request = 0;

function path(ctx, points, close = false) {
  if (!points.length) return;
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  if (close) ctx.closePath();
}

function drawLayers(ctx, layers, system) {
  for (const item of layers) {
    if (system !== "art" && item.system !== system) continue;
    const { type, geometry, color, opacity, width } = item;
    if (!geometry.length) continue;
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    if (type === "dots") {
      for (const p of geometry) {
        ctx.moveTo(p.x + p.radius, p.y);
        ctx.arc(p.x, p.y, p.radius, 0, 2 * Math.PI);
      }
    } else {
      for (const points of geometry) path(ctx, points, type === "fill");
    }
    if (type === "stroke") {
      ctx.lineWidth = width;
      ctx.strokeStyle = palette[color];
      ctx.stroke();
    } else {
      ctx.fillStyle = palette[color];
      ctx.fill(type === "fill" ? "evenodd" : "nonzero");
    }
  }
  ctx.globalAlpha = 1;
}

function diagnostic(ctx, model) {
  const { land, intent, density, plates, branches, roots, joins, stops, obstructions } = model.foundation;
  const p = grid.step;
  for (let i = 0; i < land.length; i++) {
    const x = i % grid.width, y = (i - x) / grid.width;
    ctx.fillStyle = palette.ochre;
    ctx.globalAlpha = intent[i] * 0.49;
    ctx.fillRect(x * p, y * p, p + 0.00009, p + 0.00009);
    ctx.fillStyle = palette.slate;
    ctx.globalAlpha = land[i] * (0.46 + density[i] * 0.31);
    ctx.fillRect(x * p, y * p, p + 0.00009, p + 0.00009);
  }
  ctx.globalAlpha = 1;
  ctx.beginPath();
  for (const plate of plates) path(ctx, plate.polygon, true);
  ctx.strokeStyle = palette.rust;
  ctx.lineWidth = 0.00185;
  ctx.stroke();
  ctx.beginPath();
  for (const branch of branches) path(ctx, branch.points);
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = 0.0011;
  ctx.stroke();
  for (const [points, color, r] of [[roots, "paper", 0.008], [stops, "rust", 0.0035], [obstructions, "ochre", 0.004], [joins, "moss", 0.005]]) {
    ctx.beginPath();
    for (const p of points) { ctx.moveTo(p.x + r, p.y); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); }
    ctx.fillStyle = palette[color];
    ctx.fill();
  }
}

function paint(canvas, model, system = "art", zoom = 1, at = { x: 0.75, y: 0.5 }) {
  const ctx = canvas.getContext("2d");
  const x = clamp(at.x, size.width / (2 * zoom), size.width - size.width / (2 * zoom));
  const y = clamp(at.y, 1 / (2 * zoom), 1 - 1 / (2 * zoom));
  const scale = canvas.height * zoom;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = palette.paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, canvas.width / 2 - x * scale, canvas.height / 2 - y * scale);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (system === "foundation") diagnostic(ctx, model);
  else drawLayers(ctx, model.layers, system);
}

function get(seed, mode) {
  const generatorSeed = resolveSeed(seed)?.key ?? seed;
  const key = JSON.stringify([generatorSeed, mode]);
  if (!cache.has(key)) {
    cache.set(key, generateComposition(generatorSeed, mode));
    if (cache.size > 24) {
      const old = [...cache.entries()].find(([id, model]) => id !== key && !standard.has(model.seed));
      if (old) cache.delete(old[0]);
    }
  }
  return cache.get(key);
}

function detailFocus(model) {
  const candidates = model.foundation.plates.map((p) => p.center).filter((p) => cell(p) >= 0);
  let best, score = -Infinity;
  for (const p of candidates) {
    const i = cell(p), value = model.foundation.land[i] * 0.42 + model.foundation.density[i] * 0.39
      + Number(model.networkMask[i]) * 0.18;
    if (value > score) { best = p; score = value; }
  }
  return best ?? point(model.foundation.land.indexOf(Math.max(...model.foundation.land)));
}

function renderDetails() {
  if (!current) return;
  paint(ui.detail, current, ui.system.value, Number(ui.zoom.value), focus);
  byId("detail-label").textContent = ui.system.selectedOptions[0].textContent + (ui.zoom.value === "1" ? "" : ` · ${ui.zoom.value}×`);
  byId("legend").textContent = ui.system.value === "foundation"
    ? "Ochre shading shows field activity or accumulated growth. Slate shows mass strength. Rust outlines constructions. Pale dots are starts, rust dots are stops, moss dots are joins and ochre dots mark blocked growth steps."
    : "Click the full composition to move the detail crop. Select an individual system to see what it contributes.";
}

async function inspect(seed, mode, scroll = false) {
  const numeric = parseSeedValue(seed);
  if (numeric !== null) seed = String(numeric);
  const id = ++request;
  ui.status.textContent = `Generating ${seed}`;
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (id !== request) return;
  current = get(seed, mode);
  activeSeed = seed;
  focus = detailFocus(current);
  ui.seed.value = seed;
  ui.mode.value = mode;
  const config = modes.find((m) => m.id === mode);
  byId("art-label").textContent = `${config.label} · ${seed}`;
  paint(ui.art, current);
  renderDetails();
  const { area, plates, branches, joins, obstructions, granules } = current.metrics;
  const growth = branches ? ` · ${branches} growth paths · ${joins} joins · ${obstructions} blocked growth steps` : "";
  byId("readout").textContent = `${config.description} ${Math.round(area * 100)}% sampled occupancy · ${plates} constructions${growth} · ${granules} granules.`;
  for (const tile of ui.sheets.querySelectorAll("button")) {
    tile.setAttribute("aria-current", String(tile.dataset.seed === seed && tile.dataset.mode === mode));
  }
  const url = new URL(location.href);
  url.searchParams.set("seed", seed);
  url.searchParams.set("mode", mode);
  history.replaceState(null, "", url);
  ui.status.textContent = "";
  if (scroll) byId("inspect").scrollIntoView({ block: "start" });
}

for (const mode of modes) {
  const option = document.createElement("option");
  option.value = mode.id; option.textContent = mode.label;
  ui.mode.append(option);
}
byId("seed-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const seed = ui.seed.value.trim();
  if (seed) inspect(seed, ui.mode.value);
});
ui.mode.addEventListener("change", () => inspect(ui.seed.value.trim() || comparisonSeeds[0], ui.mode.value));
byId("randomize").addEventListener("click", () => {
  const otherModes = modes.filter(({ id }) => id !== ui.mode.value);
  const seed = randomSeedValue(resolveSeed(activeSeed)?.value);
  inspect(String(seed), otherModes[randomIndex(otherModes.length)].id);
});
for (const select of [ui.system, ui.zoom]) select.addEventListener("change", renderDetails);
ui.art.addEventListener("click", (e) => {
  const bounds = ui.art.getBoundingClientRect();
  focus = { x: (e.clientX - bounds.left) / bounds.width * size.width, y: (e.clientY - bounds.top) / bounds.height };
  if (ui.zoom.value === "1") ui.zoom.value = "2";
  renderDetails();
});
byId("download").addEventListener("click", () => {
  if (!current) return;
  const name = `${current.mode}-${current.seed.replace(/[^a-z0-9_-]/gi, "-")}.png`;
  ui.art.toBlob((blob) => {
    if (!blob) return;
    const link = document.createElement("a"), url = URL.createObjectURL(blob);
    link.download = name; link.href = url; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
});

async function sheets() {
  const tiles = [];
  for (const mode of modes) {
    const section = document.createElement("section");
    section.className = "comparison-sheet";
    const heading = document.createElement("h3"); heading.textContent = mode.label;
    const summary = document.createElement("p"); summary.className = "subtle"; summary.textContent = mode.description;
    const row = document.createElement("div"); row.className = "sheet";
    for (const seed of comparisonSeeds) {
      const tile = document.createElement("button"), canvas = document.createElement("canvas"), label = document.createElement("span");
      tile.className = "tile"; tile.type = "button";
      tile.dataset.seed = seed; tile.dataset.mode = mode.id;
      tile.setAttribute("aria-label", `Inspect ${mode.label}, ${seed}`);
      tile.setAttribute("aria-current", String(current?.seed === seed && current?.mode === mode.id));
      canvas.width = 390; canvas.height = 260;
      label.textContent = seed;
      tile.append(canvas, label); row.append(tile);
      tile.addEventListener("click", () => inspect(seed, mode.id, true));
      tiles.push({ canvas, seed, mode: mode.id });
    }
    section.append(heading, summary, row);
    ui.sheets.append(section);
  }
  for (const { canvas, seed, mode } of tiles) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    paint(canvas, get(seed, mode));
  }
  ui.sheets.dataset.ready = "true";
}

const query = new URLSearchParams(location.search);
const initial = modes.find((m) => m.id === query.get("mode"))?.id ?? modes[0].id;
inspect(query.get("seed")?.trim().slice(0, 120) || comparisonSeeds[0], initial).then(sheets);
