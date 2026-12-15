import { generateFormationIntegration } from "./formation-integration-artwork.js";
import { render } from "./artwork-viewer-render.js";
import { generateComposition, palette } from "./comparison-composition.js";
import { generateHierarchyArtwork } from "./hierarchy-artwork.js";
import { count, grid, seeds } from "./prototype-spatial.js";
import { diagnoseMacro } from "./refined-foundation.js";

const current = (s) => generateFormationIntegration(s, { adaptive: true, profile: true });
const methods = [
  ["Original Field", (s) => generateComposition(s, "field")],
  ["Hierarchy Candidate", generateHierarchyArtwork],
  ["Formation Integration · preserved", generateFormationIntegration],
  ["Formation Integration · multiscale", current],
];
// A and B use opposing locations selected on the coordinate frame.
const scales = [
  ["Full", 1, 0.75, 0.50], ["Macro A", 1.35, 0.59, 0.41], ["Macro B", 1.35, 0.90, 0.61],
  ["Meso A", 2, 0.49, 0.40], ["Meso B", 2, 1.01, 0.63],
  ["Micro A", 4, 0.55, 0.44], ["Micro B", 4, 0.96, 0.56],
];
const scaleKey = (name) => name.toLowerCase().replace(" ", "-");
const query = new URLSearchParams(location.search), seed = query.get("seed"), individual = seeds.includes(seed);
const nav = document.querySelector("#scales"), report = document.querySelector("#report");
const submitted = [];
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
let scale = scales.find(([name]) => scaleKey(name) === query.get("scale")) ?? scales[0];
let ready = false;

function route(key, s = seed) {
  return `?scale=${key}${seeds.includes(s) ? "&seed=" + encodeURIComponent(s) : ""}`;
}

function makeFigure(panel, title, width) {
  const figure = document.createElement("figure"), caption = document.createElement("figcaption");
  const canvas = document.createElement("canvas");
  caption.textContent = title;
  canvas.width = width;
  canvas.height = width * 2 / 3;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", title);
  figure.append(canvas, caption);
  panel.append(figure);
  return canvas;
}

function selectScale(next) {
  scale = next;
  const [name, zoom, x, y] = scale;
  document.querySelector("#position").textContent = `${name} · fixed world centre (${x.toFixed(2)}, ${y.toFixed(2)}) · ${zoom}×`;
  for (const link of nav.querySelectorAll("a[data-scale]")) {
    if (link.dataset.scale === scaleKey(name)) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  for (const link of report.querySelectorAll("a[data-seed]")) link.href = route(scaleKey(name), link.dataset.seed);
  if (individual) nav.querySelector("#all-seeds").href = route(scaleKey(name), "");
}

function repaint() {
  const [, zoom, x, y] = scale;
  for (const { canvas, layers, view } of submitted) render(canvas, { model: { layers } }, { view, zoom, focus: { x, y } });
}

function addRaster(panel, title, color) {
  const canvas = makeFigure(panel, title, 750), ctx = canvas.getContext("2d");
  const step = canvas.width / grid.width;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = color(i);
    ctx.fillRect((i % grid.width) * step, Math.floor(i / grid.width) * step, step + 0.01, step + 0.01);
  }
}

function diagnostics(section, model) {
  const heading = document.createElement("h3"), panel = document.createElement("div");
  const stats = diagnoseMacro(model.macroFootprint), text = document.createElement("p");
  heading.textContent = "Multiscale formation diagnostics";
  text.textContent = `${(stats.occupied * 100).toFixed(1)}% occupied · ${(stats.largest * 100).toFixed(1)}% share of largest formation · ${stats.holes} enclosed openings · ${model.fine.intersections.length} fine-trace intersections`;
  panel.className = "plates";
  const info = document.createElement("p");
  const { stats: resolution } = model.spatial;
  info.textContent = `${resolution.coarse.toLocaleString()} coarse cells · ${resolution.mediumTiles.toLocaleString()} medium tiles · ${resolution.fineTiles.toLocaleString()} fine tiles · ${resolution.samples.toLocaleString()} local samples`;
  const timings = document.createElement("p");
  timings.textContent = Object.entries(model.timing).map(([name, ms]) => `${name} ${Math.round(ms)} ms`).join(" · ");
  const trace = document.createElement("details"), caption = document.createElement("summary"), rows = document.createElement("ol");
  caption.textContent = "Per-pass occupancy events";
  for (const { pass, advance, retreat, merges, separations } of model.base.history) {
    if (!advance && !retreat && !merges && !separations) continue;
    const row = document.createElement("li");
    row.value = pass;
    row.textContent = `Advance ${advance} · Retreat ${retreat} · Merges ${merges} · Separations ${separations}`;
    rows.append(row);
  }
  trace.append(caption, rows);
  section.append(heading, text, info, timings, trace, panel);
  addRaster(panel, "Local spatial tiers · chalk coarse, ochre medium, slate fine", (i) =>
    [palette.paper, palette.chalk, palette.ochre, palette.paper, palette.slate][model.spatial.tierAt(i)]);
  const colors = [palette.rust, palette.slate, palette.moss, palette.ochre, palette.clay];
  addRaster(panel, "Formation ownership and exposed regions · full frame",
    (i) => model.terrain.shore[i] <= 0 ? palette.paper : colors[model.base.owner[i] % colors.length]);
  addRaster(panel, "Reservation pressure · darker means stronger resistance · full frame",
    (i) => `rgb(${Math.round(242 - 230 * model.base.quiet[i])},${Math.round(233 - 245 * model.base.quiet[i])},${Math.round(214 - 245 * model.base.quiet[i])})`);
  addRaster(panel, "Construction districts and advances or retreats · full frame", (i) => {
    const was = model.base.raw[i] > 0, now = model.terrain.adjusted[i] > 0;
    if (was !== now) return now ? palette.slate : palette.rust;
    return model.terrain.district[i] ? colors[model.terrain.district[i] % colors.length] : now ? palette.chalk : palette.paper;
  });
  addRaster(panel, "Parent compartments and fine traces · full frame", (i) => {
    if (model.fine.near[i] < 0.008) return palette.ink;
    return model.terrain.shore[i] > 0 ? colors[model.parents.labels[i] % colors.length] : palette.paper;
  });
  for (const [title, view] of [["Pigment and geometry", "macro"], ["Networks and directional traces", "cellular"], ["Grain and striations", "grain"],
    ["Construction", "construction"], ["Repeated motifs", "repeat"]]) {
    submitted.push({ canvas: makeFigure(panel, title, 750), layers: model.layers, view });
  }
  addRaster(panel, "Material feedback · retreat in rust, advance in slate · full frame", (i) => {
    const before = model.shaped.adjusted[i] > 0, after = model.terrain.adjusted[i] > 0;
    return before !== after ? (after ? palette.slate : palette.rust) : after ? palette.chalk : palette.paper;
  });
  addRaster(panel, "Exposed front retreat and growth · full frame", (i) => {
    if (model.base.retreat[i]) return palette.rust;
    if (model.base.growth[i]) return palette.slate;
    return model.base.raw[i] > 0 ? palette.chalk : palette.paper;
  });
  const control = generateFormationIntegration(seed, { adaptive: true, coupling: false });
  submitted.push({ canvas: makeFigure(panel, "Coupling off · same seed and provisional graph", 900), layers: control.layers });
  submitted.push({ canvas: makeFigure(panel, "Coupling on · shore, ownership and relays recomputed", 900), layers: model.layers });
}

async function run() {
  const position = document.createElement("p");
  position.id = "position";
  report.append(position);
  for (const proposed of scales) {
    const key = scaleKey(proposed[0]), link = document.createElement("a");
    link.dataset.scale = key;
    link.href = route(key);
    link.textContent = proposed[0];
    link.addEventListener("click", (event) => {
      if (!ready || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      history.replaceState(null, "", route(key));
      selectScale(proposed);
      repaint();
    });
    nav.append(link);
  }
  if (individual) {
    const all = document.createElement("a");
    all.id = "all-seeds";
    all.textContent = "Twelve-seed sheet";
    nav.append(all);
  }
  selectScale(scale);
  for (const s of individual ? [seed] : seeds) {
    const section = document.createElement("section"), panel = document.createElement("div");
    const heading = document.createElement("h2"), link = document.createElement("a");
    link.dataset.seed = s;
    link.href = route(scaleKey(scale[0]), s);
    link.textContent = s;
    heading.append(link);
    panel.className = "plates";
    panel.style.setProperty("--columns", individual ? "2" : String(methods.length));
    section.append(heading, panel);
    report.append(section);
    for (const [title, generate] of methods) {
      const model = generate(s), canvas = makeFigure(panel, title, individual ? 1500 : 360);
      submitted.push({ canvas, layers: model.layers });
      const [, zoom, x, y] = scale;
      render(canvas, { model }, { zoom, focus: { x, y } });
      if (generate === current) {
        const events = document.createElement("p");
        const { advance, retreat, merges, separations } = model.base.eventCounts;
        events.textContent = `Advance ${advance.toLocaleString()} · Retreat ${retreat.toLocaleString()} · Merges ${merges} · Separations ${separations}`;
        section.append(events);
        if (individual) diagnostics(section, model);
      }
      await nextFrame();
    }
  }
  if (individual) repaint();
  ready = true;
  report.setAttribute("aria-busy", "false");
}

run().catch((error) => {
  report.setAttribute("aria-busy", "false");
  const message = document.createElement("p");
  message.textContent = `Comparison interrupted. ${error.message}`;
  report.append(message);
  throw error;
});
