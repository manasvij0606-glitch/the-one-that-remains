import { palette } from "./comparison-composition.js";
import { grid, count } from "./prototype-spatial.js";
import { camera, origin, preview } from "./artwork-viewer-model.js";

export const views = Object.freeze({
  art: "Full composition",
  macro: "Macro colours and formations",
  footprint: "Formation footprint and frames",
  components: "Connected components",
  exposed: "Exposed regions",
  density: "Spatial density",
  foundation: "Foundation diagnostic",
  formations: "Formation contours",
  geometry: "Geometric masses",
  cellular: "Cellular and branching",
  repeat: "Repeated motifs",
  grain: "Granules and striations",
  construction: "Fine construction",
});

function path(ctx, points, close = false) {
  if (!points.length) return;
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  if (close) ctx.closePath();
}

function layers(ctx, model, view) {
  for (const item of model.layers) {
    const { type, geometry, system, opacity, color, width, clipGeometry } = item;
    if (!geometry.length || (view === "macro" ? system !== "geometry" && system !== "formations" : view !== "art" && view !== system)) continue;
    ctx.save();
    if (clipGeometry) {
      ctx.beginPath();
      for (const points of clipGeometry) path(ctx, points, true);
      ctx.clip("evenodd");
    }
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    if (type === "dots") {
      for (const { x, y, radius } of geometry) {
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, 2 * Math.PI);
      }
    } else for (const points of geometry) path(ctx, points, type === "fill");
    if (type === "stroke") {
      ctx.lineWidth = width;
      ctx.strokeStyle = palette[color];
      ctx.stroke();
    } else {
      ctx.fillStyle = palette[color];
      ctx.fill(type === "fill" ? "evenodd" : "nonzero");
    }
    ctx.restore();
  }
}

function dots(ctx, points, color, radius) {
  ctx.beginPath();
  for (const { x, y } of points) {
    ctx.moveTo(x + radius, y);
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
  }
  ctx.fillStyle = palette[color];
  ctx.fill();
}

function diagnostic(ctx, { diagnostics, macro }, view) {
  const step = grid.step, colours = ["slate", "rust", "moss", "ochre", "clay"];
  for (let i = 0; i < count; i++) {
    const x = (i % grid.width) * step, y = Math.floor(i / grid.width) * step, side = step + 0.00008;
    const id = macro.mass.ids[i];
    if (view === "footprint") ctx.fillStyle = macro.mask[i] ? palette.ochre : palette.paper;
    if (view === "components") ctx.fillStyle = id ? palette[colours[(id - 1) % colours.length]] : macro.mask[i] ? palette.chalk : palette.paper;
    if (view === "exposed") {
      const open = macro.exposed.groups[macro.exposed.ids[i] - 1];
      ctx.fillStyle = macro.mask[i] ? palette.chalk : open && !open.touchesFrame ? palette.slate : palette.paper;
    }
    if (view === "foundation") {
      const initial = diagnostics.initialFormation[i] > 0, final = Boolean(macro.mask[i]);
      ctx.fillStyle = initial ? (final ? palette.chalk : palette.rust) : (final ? palette.slate : palette.paper);
    }
    if (view === "density") {
      ctx.fillStyle = palette.slate;
      ctx.globalAlpha = diagnostics.density[i];
    }
    ctx.fillRect(x, y, side, side);
  }
  ctx.globalAlpha = 1;
  if (view !== "footprint" && view !== "foundation") return;
  ctx.beginPath();
  for (const frame of diagnostics.frames) path(ctx, frame, true);
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = 0.0012;
  ctx.stroke();
  if (view === "foundation") {
    dots(ctx, diagnostics.centres, "slate", 0.008);
    dots(ctx, diagnostics.roots, "paper", 0.004);
    dots(ctx, diagnostics.joins, "moss", 0.005);
  }
}

const diagnosticViews = new Set(["footprint", "components", "exposed", "density", "foundation"]);

export function render(canvas, scene, { view = "art", zoom = 1, focus = origin } = {}) {
  const ctx = canvas.getContext("2d");
  const { scale, tx, ty } = camera(canvas.width, canvas.height, zoom, focus);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = palette.paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, tx, ty);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (diagnosticViews.has(view)) diagnostic(ctx, scene, view);
  else layers(ctx, scene.model, view);
}

export function encodePNG(scene, options, resolution = preview, canvas = document.createElement("canvas")) {
  canvas.width = resolution.width;
  canvas.height = resolution.height;
  render(canvas, scene, options);
  return new Promise((resolve, reject) => canvas.toBlob((blob) =>
    blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png"));
}
