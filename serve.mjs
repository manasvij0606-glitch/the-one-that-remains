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
  ["/microsite/", ["microsite/index.html", "text/html"]],
  ["/identity.md", ["identity.md", "text/plain"]],
  ["/manifesto.md", ["manifesto.md", "text/plain"]],
  ["/artwork-viewer.html", ["artwork-viewer.html", "text/html"]],
  ["/src/prototype.css", ["src/prototype.css", "text/css"]],
  ...modules.map((name) => [`/src/${name}.js`, [`src/${name}.js`, "text/javascript"]]),
]);

const micrositeTypes = {
  html: "text/html",
  css: "text/css",
  js: "text/javascript",
  jpg: "image/jpeg",
  png: "image/png",
  pdf: "application/pdf",
};

createServer(async (request, response) => {
  const [requestPath] = request.url.split("?");
  if (requestPath === "/microsite") {
    response.writeHead(302, { Location: "/microsite/" + request.url.slice(requestPath.length) }).end();
    return;
  }
  const micrositeAsset = /^\/microsite\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.(html|css|js|jpg|png|pdf)$/.exec(requestPath);
  const file = files.get(requestPath) ??
    (micrositeAsset && [requestPath.slice(1), micrositeTypes[micrositeAsset[1]]]);
  if (!file) {
    response.writeHead(404).end("File not found");
    return;
  }
  const [path, type] = file;
  try {
    const contents = await readFile(new URL(path, import.meta.url));
    const contentType = type.startsWith("text/") ? `${type}; charset=utf-8` : type;
    response.writeHead(200, { "Content-Type": contentType }).end(contents);
  } catch (error) {
    if (error.code === "ENOENT") {
      response.writeHead(404).end("File not found");
    } else {
      response.writeHead(500).end("Could not read the production file");
    }
  }
}).listen(Number(process.argv[2] ?? 8080), "127.0.0.1", function () {
  console.log(`Project microsite at http://127.0.0.1:${this.address().port}/`);
});
