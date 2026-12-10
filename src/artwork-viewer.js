import { artworkPoint, loadArtwork, origin, presets } from "./artwork-viewer-model.js";
import { encodePNG, render, views } from "./artwork-viewer-render.js";
import { parseSeedValue, randomSeedValue, resolveSeed } from "./seed-values.js";

const byId = (id) => document.getElementById(id);
const select = byId("presets"), seedInput = byId("custom-seed");
const view = byId("view"), scale = byId("scale"), artwork = byId("artwork"), inspection = byId("inspection");
const downloads = byId("downloads"), exportStatus = byId("export-status");
const readout = byId("inspection-info");
const exportButtons = ["save-art", "save-inspection", "save-both"].map(byId);
let current, focus = origin, downloadUrls = [];

function option(value, label) {
  const element = document.createElement("option");
  element.value = value;
  element.textContent = label;
  return element;
}

select.append(option("", "Custom seed"));
for (const seed of presets) select.append(option(seed, seed));
for (const [key, name] of Object.entries(views)) view.append(option(key, name));

function inspectionState() {
  return { view: view.value, zoom: Number(scale.value), focus };
}

function inspect() {
  if (!current) return;
  const options = inspectionState();
  render(inspection, current, options);
  const label = `${views[options.view]} · ${scale.selectedOptions[0].textContent}`;
  const target = ` · Point ${focus.x.toFixed(2)}, ${focus.y.toFixed(2)}`;
  readout.textContent = options.zoom === 1 ? label : label + target;
}

function load(seed) {
  const error = byId("load-error");
  try {
    const scene = loadArtwork(seed);
    focus = origin;
    scale.value = "1";
    current = scene;
    const { value, name, key } = scene.identity;
    select.value = name ?? "";
    seedInput.value = value === null ? "" : String(value);
    render(artwork, scene);
    inspect();
    const url = new URL(location.href);
    url.searchParams.set("seed", String(value ?? key));
    url.searchParams.delete("method");
    history.replaceState(null, "", url);
    error.textContent = value === null ? "This older link replays an archived seed. Enter a number to load a new artwork." : "";
  } catch (cause) {
    error.textContent = `Could not load “${seed}”.`;
    if (current) {
      seedInput.value = current.identity.value === null ? "" : String(current.identity.value);
      select.value = current.identity.name ?? "";
    }
    console.error(cause);
  }
}

select.addEventListener("change", () => {
  if (!select.value) { seedInput.focus(); seedInput.select(); return; }
  load(select.value);
});

byId("seed-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const seed = parseSeedValue(seedInput.value);
  if (seed === null) {
    byId("load-error").textContent = "Enter a whole number from 0 to 999999.";
    return;
  }
  load(seed);
});

byId("randomize").addEventListener("click", () => {
  load(randomSeedValue(current?.identity.value));
});

view.addEventListener("change", inspect);
scale.addEventListener("change", inspect);
artwork.addEventListener("click", (event) => {
  if (!current) return;
  const box = artwork.getBoundingClientRect();
  const x = (event.clientX - box.left - artwork.clientLeft) * artwork.width / artwork.clientWidth;
  const y = (event.clientY - box.top - artwork.clientTop) * artwork.height / artwork.clientHeight;
  focus = artworkPoint(x, y, artwork.width, artwork.height);
  if (scale.value === "1") scale.value = "2";
  inspect();
});

async function save(includeArt, includeInspection) {
  if (!current) return;
  const scene = current;
  const { value, name, key } = scene.identity;
  const snapshot = inspectionState();
  const stem = `${name ? name + "-" : ""}${value ?? key}-hierarchy-final`;
  const files = [];
  if (includeArt) files.push({ filename: `${stem}-composition.png`, label: "Download composition PNG", options: {} });
  if (includeInspection) files.push({ filename: `${stem}-${snapshot.view}-${snapshot.zoom}x-inspection.png`,
    label: "Download inspection PNG", options: snapshot });
  for (const button of exportButtons) button.disabled = true;
  try {
    const blobs = await Promise.all(files.map(({ options }) => encodePNG(scene, options)));
    for (const url of downloadUrls) URL.revokeObjectURL(url);
    downloadUrls = blobs.map((blob) => URL.createObjectURL(blob));
    const links = files.map(({ filename, label }, i) => {
      const link = document.createElement("a");
      link.href = downloadUrls[i]; link.download = filename; link.textContent = label;
      return link;
    });
    downloads.replaceChildren(...links);
    for (const link of links) link.click();
    exportStatus.textContent = links.length === 2
      ? "Two PNGs ready. If your browser prompts for multiple downloads, both files are also available below."
      : "PNG ready.";
  } catch (cause) {
    exportStatus.textContent = "The PNG could not be prepared.";
    console.error(cause);
  } finally {
    for (const button of exportButtons) button.disabled = false;
  }
}

for (const [i, button] of exportButtons.entries()) button.addEventListener("click", () => save(i !== 1, i !== 0));

const rawSeed = new URLSearchParams(location.search).get("seed");
if (rawSeed === null || resolveSeed(rawSeed)) load(rawSeed ?? presets[0]);
else {
  load(presets[0]);
  byId("load-error").textContent = "Invalid seed link. Loaded lintel. Enter a whole number from 0 to 999999.";
}
