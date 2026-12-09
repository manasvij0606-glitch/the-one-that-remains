import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const modules = [
  "artwork-topology", "artwork-viewer-model", "artwork-viewer-render", "artwork-viewer",
  "comparison-composition", "comparison-foundations", "hierarchy-artwork", "hierarchy-formation",
  "hierarchy-structure", "prototype-model", "prototype-spatial", "refined-foundation",
  "seed-values", "spatial-organisation", "structural-foundation", "structural-network",
];
const files = new Map([
  ["/", ["index.html", "text/html"]],
  ["/index.html", ["index.html", "text/html"]],
  ["/artwork-viewer.html", ["artwork-viewer.html", "text/html"]],
  ["/src/prototype.css", ["src/prototype.css", "text/css"]],
  ...modules.map((name) => [`/src/${name}.js`, [`src/${name}.js`, "text/javascript"]]),
]);

createServer(async (request, response) => {
  const file = files.get(request.url.split("?")[0]);
  if (!file) {
    response.writeHead(404).end("File not found");
    return;
  }
  const [path, type] = file;
  try {
    const contents = await readFile(new URL(path, import.meta.url));
    response.writeHead(200, { "Content-Type": `${type}; charset=utf-8` }).end(contents);
  } catch {
    response.writeHead(500).end("Could not read the production file");
  }
}).listen(Number(process.argv[2] ?? 8080), "127.0.0.1", function () {
  console.log(`Production viewer at http://127.0.0.1:${this.address().port}/`);
});
