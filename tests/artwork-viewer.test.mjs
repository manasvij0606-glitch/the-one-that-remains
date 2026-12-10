import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { artworkPoint, camera, loadArtwork, origin, presets, preview } from "../src/artwork-viewer-model.js";
import { encodePNG, render, views } from "../src/artwork-viewer-render.js";
import { generateHierarchyArtwork } from "../src/hierarchy-artwork.js";
import { seeds } from "../src/spatial-organisation.js";
import { namedSeedValues, parseSeedValue, randomSeedValue, resolveSeed } from "../src/seed-values.js";

function captureCanvas() {
  const trace = createHash("sha256");
  let transform;
  const context = new Proxy({}, {
    get: (_, key) => (...args) => {
      if (key === "setTransform") transform = args;
      trace.update(JSON.stringify([key, ...args]));
    },
    set: (_, key, value) => { trace.update(JSON.stringify([key, value])); return true; },
  });
  return {
    ...preview,
    getContext: () => context,
    signature: () => trace.copy().digest("hex"),
    transform: () => transform,
    toBlob(callback, type) {
      callback({ type, width: this.width, height: this.height, signature: this.signature() });
    },
  };
}

test("all twelve named seeds load the approved Hierarchy geometry", () => {
  assert.deepEqual(presets, seeds);
  const distinct = new Set();
  for (const [i, seed] of presets.entries()) {
    const value = 100001 + i;
    assert.equal(namedSeedValues[seed], value);
    const { model, macro, diagnostics, identity } = loadArtwork(value);
    assert.deepEqual(identity, { value, name: seed, key: seed });
    assert.equal(model.seed, seed);
    assert.ok(model.layers.some((layer) => layer.geometry.length));
    assert.equal(macro.mask.length, model.macroFootprint.length);
    assert.equal(diagnostics.density.length, macro.mask.length);
    assert.ok(diagnostics.frames.length);
    assert.deepEqual(model.layers, generateHierarchyArtwork(seed, { version: "final" }).layers, seed);
    distinct.add(createHash("sha256").update(JSON.stringify(model.layers)).digest("hex"));
  }
  assert.equal(distinct.size, 12);
});

test("numeric seeds replay and all thirteen inspection modes work at all three scales", () => {
  const first = loadArtwork(42723);
  const second = loadArtwork("00042723");
  assert.deepEqual(first.model.layers, second.model.layers);
  const full = captureCanvas();
  render(full, first);
  const initial = full.signature();
  const distinct = new Set();
  const focus = artworkPoint(510, 450, preview.width, preview.height);
  assert.deepEqual(focus, { x: 0.51, y: 0.45 });
  for (const zoom of [1, 2, 4]) {
    for (const view of Object.keys(views)) {
      const right = captureCanvas();
      render(right, first, { view, zoom, focus });
      distinct.add(right.signature());
    }
  }
  assert.equal(distinct.size, 39);
  assert.equal(full.signature(), initial);
});

test("numeric validation, legacy aliases and randomisation respect the public seed range", () => {
  for (const bad of ["", " ", "-1", "1.5", "1e3", "1000000", 1.2, Infinity, NaN, null, "foo"]) {
    assert.equal(parseSeedValue(bad), null);
  }
  assert.equal(parseSeedValue(0), 0);
  assert.equal(parseSeedValue("0999999"), 999999);
  assert.equal(resolveSeed("no-such-seed"), null);
  assert.deepEqual(resolveSeed("bay"), resolveSeed("100010"));
  assert.deepEqual(resolveSeed("wall-3xkar4-1gqvd41"), { key: "wall-3xkar4-1gqvd41", name: null, value: null });
  const allPresets = new Set(Object.values(namedSeedValues));
  let previous = 0;
  for (let i = 0; i < 64; i++) {
    const seed = randomSeedValue(previous);
    assert.equal(parseSeedValue(seed), seed);
    assert.ok(!allPresets.has(seed));
    assert.notEqual(seed, previous);
    previous = seed;
  }
});

test("exports use the panel's drawing commands on separate configurable canvases", async () => {
  const scene = loadArtwork("setback");
  const inspection = { view: "density", zoom: 4, focus: { x: 0.92, y: 0.64 } };
  const original = captureCanvas(), right = captureCanvas();
  render(original, scene);
  render(right, scene, inspection);
  const before = [original.signature(), right.signature()];
  const [leftPNG, rightPNG] = await Promise.all([
    encodePNG(scene, {}, preview, captureCanvas()),
    encodePNG(scene, inspection, preview, captureCanvas()),
  ]);
  assert.deepEqual([leftPNG.signature, rightPNG.signature], before);
  assert.notDeepEqual(leftPNG, rightPNG);
  assert.equal(leftPNG.type, "image/png");
  assert.equal(rightPNG.type, "image/png");
  assert.deepEqual([original.signature(), right.signature()], before);
  const bigger = await encodePNG(scene, inspection, { width: 3000, height: 2000 }, captureCanvas());
  assert.deepEqual([bigger.width, bigger.height], [3000, 2000]);
  assert.notEqual(bigger.signature, rightPNG.signature);
});

function viewerElement(initial = {}) {
  const listeners = new Map();
  return {
    value: "", textContent: "", children: [], ...initial,
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    get selectedOptions() { return this.children.filter((child) => child.value === this.value); },
    addEventListener(type, listener) { listeners.set(type, listener); },
    emit(type, event = {}) { return listeners.get(type)?.({ preventDefault() {}, ...event }); },
  };
}

test("viewer boot, zoom, click and all three export buttons use the final generator", async (t) => {
  const art = viewerElement({
    ...captureCanvas(), clientWidth: 750, clientHeight: 500, clientLeft: 1, clientTop: 1,
    getBoundingClientRect: () => ({ left: 10, top: 20 }),
  });
  const right = viewerElement(captureCanvas());
  const elements = new Map([["artwork", art], ["inspection", right], ["view", viewerElement({ value: "art" })]]);
  const scale = viewerElement({ value: "1" });
  scale.append(...["1", "2", "4"].map((value) => viewerElement({ value, textContent: value })));
  elements.set("scale", scale);
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, viewerElement());
    return elements.get(id);
  };
  const location = new URL("http://localhost/artwork-viewer.html?seed=lintel&method=field#viewer");
  const downloads = [], encodings = new Map();
  const doc = { getElementById: element, createElement(tag) {
    if (tag === "canvas") return captureCanvas();
    return viewerElement({ click() { downloads.push({ name: this.download, blob: encodings.get(this.href) }); } });
  } };
  for (const [key, value] of Object.entries({
    document: doc, location, history: { replaceState(_state, _title, url) { location.href = url.href; } },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  t.mock.method(URL, "createObjectURL", (blob) => {
    const url = `blob:${encodings.size}`;
    encodings.set(url, blob);
    return url;
  });
  t.mock.method(URL, "revokeObjectURL", () => {});
  await import("../src/artwork-viewer.js");

  const approved = { model: generateHierarchyArtwork("lintel", { version: "final" }) };
  const approvedCanvas = captureCanvas();
  render(approvedCanvas, approved);
  const artwork = art.signature();
  assert.equal(artwork, approvedCanvas.signature());
  assert.equal(location.search, "?seed=100001");
  assert.equal(location.hash, "#viewer");
  assert.deepEqual(element("presets").children.map(({ value }) => value), ["", ...seeds]);

  const inspection = element("view");
  const readFocus = () => element("inspection-info").textContent.split("Point ")[1].split(", ").map(Number);
  function clickAt(u, v, zoom) {
    art.emit("click", { clientX: 11 + u * art.clientWidth, clientY: 21 + v * art.clientHeight });
    assert.equal(scale.value, String(zoom));
    const [x, y] = readFocus();
    assert.ok(Math.abs(x - u * 1.5) < 0.00501 && Math.abs(y - v) < 0.00501);
    const expected = camera(preview.width, preview.height, zoom, { x: u * 1.5, y: v });
    const transform = [expected.scale, 0, 0, expected.scale, expected.tx, expected.ty];
    right.transform().forEach((value, i) => assert.ok(Math.abs(value - transform[i]) < 1e-8));
    assert.equal(art.signature(), artwork);
  }

  assert.equal(scale.value, "1");
  clickAt(0.5, 0.5, 2);
  for (const [u, v] of [[0.01, 0.01], [0.99, 0.01], [0.99, 0.99], [0.01, 0.99], [0.53, 0.63]]) {
    clickAt(u, v, 2);
  }

  scale.value = "4";
  scale.emit("change");
  art.clientWidth = 375;
  art.clientHeight = 250;
  clickAt(0.23, 0.68, 4);
  clickAt(2 / 3, 0.6, 4);
  const clickedTransform = right.transform();
  inspection.value = "cellular";
  inspection.emit("change");
  assert.equal(scale.value, "4");
  assert.deepEqual(readFocus(), [1, 0.6]);
  assert.deepEqual(right.transform(), clickedTransform);
  assert.equal(art.signature(), artwork);
  assert.equal(element("custom-seed").value, "100001");

  const expectedCrop = captureCanvas();
  render(expectedCrop, approved, { view: "cellular", zoom: 4, focus: { x: 1, y: 0.6 } });

  await element("save-art").emit("click");
  await element("save-inspection").emit("click");
  await element("save-both").emit("click");
  assert.deepEqual(downloads.map(({ name }) => name), [
    "lintel-100001-hierarchy-final-composition.png", "lintel-100001-hierarchy-final-cellular-4x-inspection.png",
    "lintel-100001-hierarchy-final-composition.png", "lintel-100001-hierarchy-final-cellular-4x-inspection.png",
  ]);
  assert.deepEqual(downloads.map(({ blob }) => blob.signature), [
    artwork, expectedCrop.signature(), artwork, expectedCrop.signature(),
  ]);
  assert.ok(downloads.every(({ blob }) => blob.type === "image/png"));
  assert.equal(art.signature(), artwork);
  assert.match(element("export-status").textContent, /Two PNGs ready/);

  element("custom-seed").value = "1000000";
  element("seed-form").emit("submit");
  assert.equal(location.search, "?seed=100001");
  assert.equal(art.signature(), artwork);
  assert.match(element("load-error").textContent, /0 to 999999/);
  element("custom-seed").value = "999999";
  element("seed-form").emit("submit");
  assert.equal(location.search, "?seed=999999");
  assert.equal(scale.value, "1");
  assert.equal(inspection.value, "cellular");
  assert.doesNotMatch(element("inspection-info").textContent, /Point/);
  scale.value = "2";
  scale.emit("change");
  assert.deepEqual(readFocus(), [origin.x, origin.y]);
  const { scale: factor, tx, ty } = camera(preview.width, preview.height, 2, origin);
  assert.deepEqual(right.transform(), [factor, 0, 0, factor, tx, ty]);
  assert.equal(element("presets").value, "");
  element("randomize").emit("click");
  assert.notEqual(location.search, "?seed=999999");
  assert.equal(parseSeedValue(location.searchParams.get("seed")), Number(element("custom-seed").value));
  assert.equal(element("presets").value, "");
});

test("all four corner crops stay within the artwork at 2× and 4×", () => {
  for (const zoom of [2, 4]) {
    for (const focus of [{ x: 0, y: 0 }, { x: 1.5, y: 0 }, { x: 1.5, y: 1 }, { x: 0, y: 1 }]) {
      const { scale, tx, ty } = camera(preview.width, preview.height, zoom, focus);
      assert.ok(tx <= 0 && ty <= 0);
      assert.ok(tx + 1.5 * scale >= preview.width && ty + scale >= preview.height);
    }
  }
});
