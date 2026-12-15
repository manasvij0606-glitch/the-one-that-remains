import { render } from "./artwork-viewer-render.js";
import { contours } from "./artwork-topology.js";
import { composeFoundation, generateComposition, palette } from "./comparison-composition.js";
import { developedFoundation } from "./formation-development.js";
import { generateHierarchyArtwork } from "./hierarchy-artwork.js";
import { generateIntegratedArtwork } from "./integrated-artwork.js";
import { count, grid, seeds } from "./prototype-spatial.js";
import { diagnoseMacro, refinedFoundation } from "./refined-foundation.js";
import { generateStructuralArtwork } from "./structural-artwork.js";

const query = new URLSearchParams(location.search);
const comparison = query.get("compare");
const finalReview = comparison === "final";
const refinementReview = finalReview || comparison === "refinement";
const reviewSeeds = refinementReview ? ["lintel", "threshold", "bay", "recess", "sill", "partition"] : seeds;
const methods = refinementReview ? [
  ["Hierarchy Candidate · original", generateHierarchyArtwork],
  [finalReview ? "Hierarchy Candidate · previous refinement" : "Hierarchy Candidate · refined",
    (seed) => generateHierarchyArtwork(seed, { version: "refined" })],
  ...(finalReview ? [["Hierarchy Candidate · final refinement", (seed) => generateHierarchyArtwork(seed, { version: "final" })]] : []),
] : [
  ["Original Field", (s) => generateComposition(s, "field")],
  ["Refined Field", (s) => composeFoundation(s, "field", refinedFoundation(s))],
  ["Growth", (s) => generateComposition(s, "growth")],
  ["Hybrid", (s) => generateComposition(s, "hybrid")],
  ["Formation Development", (s) => composeFoundation(s, "field", developedFoundation(s))],
  ["Integrated Candidate", generateIntegratedArtwork],
  ["Structural Refinement", generateStructuralArtwork],
  ["Hierarchy Candidate", generateHierarchyArtwork],
];
// A and B use opposing locations selected on the coordinate frame.
const scales = [
  ["Full", 1, 0.75, 0.50], ["Macro A", 1.35, 0.59, 0.41], ["Macro B", 1.35, 0.90, 0.61],
  ["Meso A", 2, 0.49, 0.40], ["Meso B", 2, 1.01, 0.63],
  ["Micro A", 4, 0.55, 0.44], ["Micro B", 4, 0.96, 0.56],
];
if (refinementReview) scales.push(["Footprint", 1, 0.75, 0.50]);
const scaleKey = (name) => name.toLowerCase().replace(" ", "-");
const seed = query.get("seed"), individual = reviewSeeds.includes(seed);
const nav = document.querySelector("#scales"), report = document.querySelector("#report");
const submitted = [];
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
let scale = scales.find(([name]) => scaleKey(name) === query.get("scale")) ?? scales[0];
let ready = false;

function route(key, s = seed) {
  return `?scale=${key}${refinementReview ? "&compare=" + comparison : ""}${reviewSeeds.includes(s) ? "&seed=" + encodeURIComponent(s) : ""}`;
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
  for (const { canvas, layers, view, footprint } of submitted) {
    const visible = scale[0] === "Footprint" ? footprint : layers;
    render(canvas, { model: { layers: visible } }, { view, zoom, focus: { x, y } });
  }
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
  heading.textContent = "Hierarchy Candidate diagnostics";
  text.textContent = `${(stats.occupied * 100).toFixed(1)}% occupied · ${(stats.largest * 100).toFixed(1)}% share of largest formation · ${stats.holes} enclosed openings · ${model.fine.intersections.length} fine-trace intersections`;
  panel.className = "plates";
  section.append(heading, text, panel);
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
  const control = generateHierarchyArtwork(seed, { coupling: false });
  submitted.push({ canvas: makeFigure(panel, "Coupling off · same seed and provisional graph", 900), layers: control.layers });
  submitted.push({ canvas: makeFigure(panel, "Coupling on · shore and ownership recomputed", 900), layers: model.layers });
}

async function run() {
  if (refinementReview) {
    const title = finalReview ? "Hierarchy Candidate · final refinement" : "Hierarchy Candidate refinement";
    document.title = `${title} · The One That Remains`;
    document.querySelector("h1").textContent = title;
    document.querySelector("body > p").textContent = "The One That Remains · Six seeds · Common palette, renderer and fixed world crops";
  }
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
    all.textContent = refinementReview ? "Six-seed sheet" : "Twelve-seed sheet";
    nav.append(all);
  }
  selectScale(scale);
  for (const s of individual ? [seed] : reviewSeeds) {
    const section = document.createElement("section"), panel = document.createElement("div");
    const heading = document.createElement("h2"), link = document.createElement("a");
    link.dataset.seed = s;
    link.href = route(scaleKey(scale[0]), s);
    link.textContent = s;
    heading.append(link);
    panel.className = "plates";
    if (refinementReview || !individual) panel.style.setProperty("--columns", String(methods.length));
    section.append(heading, panel);
    report.append(section);
    for (const [title, generate] of methods) {
      const start = performance.now(), model = generate(s);
      const label = refinementReview ? `${title} · ${Math.round(performance.now() - start)} ms` : title;
      const canvas = makeFigure(panel, label, individual ? 1500 : refinementReview ? 750 : 360);
      const footprint = refinementReview ? [{ system: "formations", type: "fill", geometry: contours(model.macroFootprint),
        color: "slate", opacity: 1 }] : undefined;
      submitted.push({ canvas, layers: model.layers, footprint });
      const [, zoom, x, y] = scale;
      render(canvas, { model: scale[0] === "Footprint" ? { layers: footprint } : model }, { zoom, focus: { x, y } });
      if (!refinementReview && individual && generate === generateHierarchyArtwork) diagnostics(section, model);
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
