import { contours } from "./artwork-topology.js";
import { render } from "./artwork-viewer-render.js";
import { palette } from "./comparison-composition.js";
import { footprintDifference, frontContours, labelFrontSpace, simulateFronts, validationSeeds } from "./competing-fronts.js";
import { generateFormationIntegration } from "./formation-integration-artwork.js";
import { generateHierarchyArtwork } from "./hierarchy-artwork.js";
import { grid } from "./prototype-spatial.js";

const cameras = {
  full: ["Full composition", 1, .75, .50],
  "macro-a": ["Macro A", 1.35, .59, .41], "macro-b": ["Macro B", 1.35, .90, .61],
  "meso-a": ["Meso A", 2, .49, .40], "meso-b": ["Meso B", 2, 1.01, .63],
  "micro-a": ["Micro A", 4, .55, .44], "micro-b": ["Micro B", 4, .96, .56],
};
const views = { ...Object.fromEntries(Object.entries(cameras).map(([key, [title]]) => [key, title])),
  footprint: "Occupancy only", topology: "Topology", fronts: "Front diagnostics", ablations: "Ablations" };
const titles = ["Hierarchy Candidate", "Adaptive Formation Integration", "Competing Fronts"];
const colors = ["slate", "ochre", "rust", "moss", "clay", "chalk"];
const switches = [
  ["Curvature disabled", { curvature: 0 }], ["Exposure pressure disabled", { exposureWeight: 0, neckExposure: 0 }],
  ["Contact influence disabled", { contact: 0 }], ["Finer grid", { resolution: 156 }],
];
const query = new URLSearchParams(location.search);
const activeSeed = validationSeeds.includes(query.get("seed")) ? query.get("seed") : "";
const view = Object.hasOwn(views, query.get("view")) ? query.get("view") : "full";
const root = document.querySelector("#results");
const percent = (v, digits = 1) => `${(100 * v).toFixed(digits)}%`;
const elapsed = (generate) => {
  const start = performance.now(), model = generate();
  return { model, ms: Math.round(performance.now() - start) };
};

function append(parent, tag, text = "") {
  const child = document.createElement(tag);
  child.textContent = text;
  parent.append(child);
  return child;
}

function link(nav, text, seed, mode, current) {
  const a = append(nav, "a", text);
  a.href = `?view=${mode}${seed ? "&seed=" + seed : ""}`;
  if (current) a.setAttribute("aria-current", "page");
}

function plates(parent) {
  const panel = append(parent, "div");
  panel.className = "plates";
  return panel;
}

function canvasFor(panel, title) {
  const figure = append(panel, "figure"), canvas = append(figure, "canvas");
  canvas.width = activeSeed ? 1500 : 450;
  canvas.height = canvas.width * 2 / 3;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", title);
  append(figure, "figcaption", title);
  return canvas;
}

function fill(geometry, color) {
  return { type: "fill", system: "formations", opacity: 1, color, geometry };
}

function show(panel, title, layers, camera = cameras.full) {
  const [, zoom, x, y] = camera;
  render(canvasFor(panel, title), { model: { layers } }, { zoom, focus: { x, y } });
}

function raster(panel, title, lattice, color) {
  const canvas = canvasFor(panel, title), ctx = canvas.getContext("2d");
  const scratch = document.createElement("canvas");
  scratch.width = lattice.width;
  scratch.height = lattice.height;
  const cells = scratch.getContext("2d");
  for (let i = 0; i < lattice.width * lattice.height; i++) {
    cells.fillStyle = color(i);
    cells.fillRect(i % lattice.width, Math.floor(i / lattice.width), 1, 1);
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(scratch, 0, 0, canvas.width, canvas.height);
}

function fieldTone(value, color) {
  const ink = parseInt(palette[color].slice(1), 16);
  return `rgba(${ink >> 16},${ink >> 8 & 255},${ink & 255},${value})`;
}

function diagnostics(section, model) {
  const panel = plates(section), l = model.lattice;
  const ownerTone = (id) => id ? palette[colors[(id - 1) % colors.length]] : palette.paper;
  raster(panel, "Initial interfaces by material identity", l, i => ownerTone(model.initial[i]));
  raster(panel, "Final material availability · higher stock in ochre", l, i => fieldTone(model.supply[i], "ochre"));
  raster(panel, "Final exposure pressure · higher pressure in slate", l, i => fieldTone(model.pressure[i], "slate"));
  raster(panel, "Movement history · slate advance, rust retreat, ink both", l, i =>
    model.advances[i] ? model.retreats[i] ? palette.ink : palette.slate : model.retreats[i] ? palette.rust : ownerTone(0));
  raster(panel, "Contact history · slate compatible, rust resistant, ink both", l, i =>
    [palette.paper, palette.slate, palette.rust, palette.ink][model.contactMap[i]]);
  raster(panel, "Final material identities", l, i => ownerTone(model.owner[i]));
  const details = append(section, "details");
  append(details, "summary", "Per-pass events and contact pairs");
  const table = append(details, "table"), head = append(table, "tr");
  for (const title of ["Pass", "Advance", "Retreat", "Merge", "Separate", "Contact pairs · edge count"]) append(head, "th", title);
  for (const event of model.history) {
    const row = append(table, "tr");
    for (const value of [event.pass, event.advance, event.retreat, event.merges.length, event.separations.length,
      event.contacts.map(({ a, b, edges }) => `${a}–${b} (${edges})`).join(", ")]) append(row, "td", value);
  }
  const config = append(section, "details");
  append(config, "summary", "Parameter values and initial interface records");
  append(config, "pre", JSON.stringify({ parameters: model.settings, sources: model.sources }, null, 2));
  append(section, "p", "Component lineage · " + model.lineage.slice(1).map((from, i) => `${i + 1} from ${from.join(", ")}`).join(" · "));
}

function topology(section, model, baselineModels) {
  const panel = plates(section);
  const versions = baselineModels.map(({ model: base }) => {
    const mask = Uint8Array.from(base.macroFootprint, value => Number(value > 0));
    const lattice = { ...grid, count: mask.length };
    return { lattice, material: labelFrontSpace(mask, lattice, true), exposed: labelFrontSpace(mask, lattice, false) };
  });
  for (const [i, { lattice, material, exposed }] of [...versions, model].entries()) {
    const areas = material.regions.slice(1).map(region => region.area).sort((a, b) => b - a);
    const floor = Math.ceil(.00067 / lattice.step ** 2);
    const substantial = areas.filter(area => area >= floor);
    const enclosed = exposed.regions.slice(1).filter(region => !region.frame);
    const holes = enclosed.filter(region => region.area >= floor);
    const occupied = areas.reduce((a, b) => a + b, 0);
    const open = exposed.regions.slice(1).filter(region => region.frame);
    const area = regions => percent(regions.reduce((total, region) => total + region.area, 0) / lattice.count, 2);
    const summary = `${titles[i]} · ${percent(occupied / lattice.count)} occupied · ${percent((areas[0] ?? 0) / (occupied || 1))} in largest · ${areas.length} formations (${substantial.length} substantial) · ${enclosed.length} enclosed (${holes.length} substantial, ${area(enclosed)} of frame) · ${open.length} frame-connected (${area(open)} of frame)`;
    raster(panel, summary, lattice, j => {
      const id = material.labels[j];
      return id ? palette[colors[(id - 1) % colors.length]]
        : exposed.regions[exposed.labels[j]].frame ? palette.paper : palette.pale;
    });
  }
}

function ablations(section, reference) {
  const panel = plates(section);
  const differences = activeSeed ? plates(section) : null;
  show(panel, `Default · ${reference.ms} ms`, [fill(frontContours(reference.model.owner, reference.model.lattice), "slate")]);
  for (const [title, options] of switches) {
    const { model: altered, ms } = elapsed(() => simulateFronts(reference.model.seed, options));
    const delta = footprintDifference(reference.model, altered);
    show(panel, `${title} · ${ms} ms · ${percent(delta.canvas, 3)} of frame changed · ${percent(delta.union)} of occupied union`,
      [fill(frontContours(altered.owner, altered.lattice), "slate")]);
    if (differences) {
      const { lattice, owner } = reference.model;
      raster(differences, `${title} difference · rust lost, ochre gained, slate retained`, lattice, i => {
        const x = Math.floor((i % lattice.width + .5) * lattice.step / altered.lattice.step);
        const y = Math.floor((Math.floor(i / lattice.width) + .5) * lattice.step / altered.lattice.step);
        const occupied = altered.owner[y * altered.lattice.width + x];
        return occupied ? owner[i] ? palette.slate : palette.ochre : owner[i] ? palette.rust : palette.paper;
      });
    }
  }
}

async function run() {
  link(document.querySelector("#seeds"), "Six-seed sheet", "", view, !activeSeed);
  for (const seed of validationSeeds) link(document.querySelector("#seeds"), seed, seed, view, seed === activeSeed);
  for (const [mode, title] of Object.entries(views)) link(document.querySelector("#views"), title, activeSeed, mode, mode === view);
  const status = document.querySelector("#status");
  status.textContent = ({
    full: "The prior artworks retain their layers. Competing Fronts shows macro occupancy coloured by inherited material identity.",
    footprint: "Common slate silhouette, identical framing. All detail layers are omitted.",
    topology: "Separate colours mark connected formations. Pale ochre marks enclosed exposure and paper marks frame-connected exposure. Substantial regions cover at least 0.045% of the frame.",
    fronts: "The diagnostics show the inputs, evolving interfaces and final material identities.",
    ablations: "Each control changes one mechanism or the grid resolution. The seed and world-space initial primitives are held fixed. Timings measure generation in this browser.",
  })[view] ?? "Fixed world crop. Competing Fronts contains macro geometry only. The prior artworks supply the meso and micro detail references.";
  for (const seed of activeSeed ? [activeSeed] : validationSeeds) {
    await new Promise(resolve => setTimeout(resolve, 0));
    const section = append(root, "section");
    link(append(section, "h2"), seed, seed, view, false);
    const reference = elapsed(() => simulateFronts(seed)), { model } = reference;
    const history = model.history.reduce((total, event) => total.map((n, i) =>
      n + [event.advance, event.retreat, event.merges.length, event.separations.length][i]), [0, 0, 0, 0]);
    append(section, "p", `Competing Fronts · ${history[0]} advance · ${history[1]} retreat · ${history[2]} merge · ${history[3]} separation · ${reference.ms} ms`);
    if (view === "fronts") diagnostics(section, model);
    else if (view === "ablations") ablations(section, reference);
    else {
      const baselines = [
        elapsed(() => generateHierarchyArtwork(seed)),
        elapsed(() => generateFormationIntegration(seed, { adaptive: true })),
      ];
      if (view === "topology") topology(section, model, baselines);
      else {
        const panel = plates(section), camera = cameras[view] ?? cameras.full;
        for (const [i, { model: baseline, ms }] of baselines.entries()) {
          show(panel, `${titles[i]} · ${ms} ms`, view === "footprint" ? [fill(contours(baseline.macroFootprint), "slate")] : baseline.layers, camera);
        }
        const outline = frontContours(model.owner, model.lattice);
        const layers = [fill(outline, view === "footprint" ? "slate" : "chalk")];
        if (view !== "footprint") for (const { id } of model.sources) {
          const identity = frontContours(model.owner.map(value => Number(value === id)), model.lattice);
          layers.push({ ...fill(identity, colors[(id - 1) % colors.length]), clipGeometry: outline });
        }
        show(panel, "Competing Fronts · macro only", layers, camera);
      }
    }
  }
}

run().catch(error => {
  append(root, "p", `Comparison interrupted. ${error.message}`);
  document.body.dataset.error = error.message;
  console.error(error);
}).finally(() => root.setAttribute("aria-busy", "false"));
