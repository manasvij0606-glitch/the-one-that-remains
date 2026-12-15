# The One That Remains

**A long-form generative art project**

*The One That Remains* produces original abstract compositions about a surface that carries evidence of occupation, intervention and environmental change. The work asks what can still be read from that surface when the circumstances behind its traces have been lost.

Made by Manasvi Jain · Computational Yours · Srishti Manipal Institute of Art, Design and Technology · 2026–27

[Project microsite](https://manasvij0606-glitch.github.io/the-one-that-remains/) · [Live artwork](https://manasvij0606-glitch.github.io/the-one-that-remains/artwork-viewer.html) · [Project identity](identity.md) · [Manifesto](manifesto.md)

## The Work

The project begins with the identity of an old wall shaped by different periods of occupation. Use leaves marks, exposure changes them, and repair adds another intervention. Restoration can protect part of the surface, obscure earlier evidence or leave a trace of its own.

The compositions explore what remains visible, what is covered and what disappears. A surviving fragment can show that something happened while leaving its circumstances open to interpretation.

## Artistic Direction

The **Palimpsest** is the project’s central idea. Accumulation changes what can be seen. Later material can conceal part of an earlier layer, while exposed fragments allow traces from different periods to remain visible together.

The two original reference images established a shared visual direction. Irregular organic formations meet geometric and architectural structures. Cellular patterns, branching traces and fine construction marks extend through layered pigment. Dense passages sit beside quieter regions where negative space gives the larger shapes room to read. The references guided the visual relationships and restrained, earthy palette; they are not used as source images or inputs during generation. Each composition is constructed procedurally from its seed.

## How the System Works

The production viewer calls `generateHierarchyArtwork(seed, { version: "final" })`. The code combines the seed with keys for operations such as formation placement, construction and motif selection. Each combination initializes a repeatable pseudo-random stream. The same resolved seed and generator settings reproduce the composition. **Randomize** uses the browser’s Web Crypto API to choose a new numeric seed before generation begins.

- **Macro scale.** Seeded centres and directional influence fields establish the main formations. Thresholds and neighbourhood rules determine occupied areas, while local exposure pressure helps retain gaps and passages.
- **Meso scale.** A preliminary weighted cellular network assigns regions to candidate sites using oriented distance scores. Its boundaries and junctions provide the basis for the structural network. Selected junctions in the preliminary network anchor construction axes. These axes modify parts of the formation boundaries and establish districts. The districts then influence which candidate sites can own regions in the final cellular network. Fine traces start at selected network nodes and can follow arcs or meet existing ridges.
- **Micro scale.** A calculated moisture field influences four iterations of pigment exchange between neighbouring grid samples. Directional orientation and local district and region boundaries affect the exchange. The resulting deposits are combined with gathering, edge variation and translucent fringes to produce the final material layers. Repeated motifs, granules and fine marks respond to local conditions such as activity, exposure and proximity to traces.

The system generates contours, paths and deposits in code and draws them with Canvas 2D. Its fixed palette, parametric motifs and spatial constraints give the seed set a shared visual language. The material rules approximate selected behaviours of accumulation, exchange and exposure.

## The Process

Conceptual work on the identity and the Palimpsest informed the visual and algorithmic research. Spatial studies explored how regions could be placed, divided and connected. Other studies investigated irregular boundaries, cellular networks and branching, then examined how pigment, geometric divisions and fine marks could interact within a composition.

Comparing multiple seeds revealed that improvements to local structures did not always improve the composition as a whole. The development therefore evaluated both the behaviour of individual systems and the resulting overall formations. Field, growth and hybrid approaches offered different relationships between continuity, fragmentation and exposed space. Later competing-fronts tests demonstrated that boundaries could advance and retreat, while several results still read as block-like or fragmented at full scale.

**Hierarchy Candidate — Final** was selected after comparing the original Hierarchy Candidate, its earlier refinement and the final pass. The selected version preserved the original’s broad composition, colour contrast and visible construction detail while carrying forward selective pigment transitions and branch-to-ridge connections. The Artwork Viewer developed through these reviews into a workspace where the complete composition stays visible alongside the inspection panel.

## The Artwork

[Open the live Artwork Viewer.](https://manasvij0606-glitch.github.io/the-one-that-remains/artwork-viewer.html)

The twelve named seeds form a review set for comparing the silhouette, density and internal structure of compositions produced by the same system. Select a name below to open its artwork.

| Named seed | Numeric value | Named seed | Numeric value |
| --- | ---: | --- | ---: |
| [lintel](https://manasvij0606-glitch.github.io/the-one-that-remains/?seed=100001) | 100001 | [jamb](https://manasvij0606-glitch.github.io/the-one-that-remains/?seed=100007) | 100007 |
| [threshold](https://manasvij0606-glitch.github.io/the-one-that-remains/?seed=100002) | 100002 | [pier](https://manasvij0606-glitch.github.io/the-one-that-remains/?seed=100008) | 100008 |
| [alcove](https://manasvij0606-glitch.github.io/the-one-that-remains/?seed=100003) | 100003 | [return](https://manasvij0606-glitch.github.io/the-one-that-remains/?seed=100009) | 100009 |
| [abutment](https://manasvij0606-glitch.github.io/the-one-that-remains/?seed=100004) | 100004 | [bay](https://manasvij0606-glitch.github.io/the-one-that-remains/?seed=100010) | 100010 |
| [partition](https://manasvij0606-glitch.github.io/the-one-that-remains/?seed=100005) | 100005 | [setback](https://manasvij0606-glitch.github.io/the-one-that-remains/?seed=100011) | 100011 |
| [sill](https://manasvij0606-glitch.github.io/the-one-that-remains/?seed=100006) | 100006 | [recess](https://manasvij0606-glitch.github.io/the-one-that-remains/?seed=100012) | 100012 |

## A0 Print Collection

Twelve procedurally generated compositions prepared as A0 landscape print masters at a minimum of 300 PPI.

| Composition | Composition |
| --- | --- |
| [![Lintel, seed 100001](./outputs/previews/a0-gallery/the-one-that-remains-01-lintel.png)](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-01-lintel.png)<br>**Lintel** · Seed `100001`<br>[Full-resolution PNG](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-01-lintel.png) | [![Threshold, seed 100002](./outputs/previews/a0-gallery/the-one-that-remains-02-threshold.png)](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-02-threshold.png)<br>**Threshold** · Seed `100002`<br>[Full-resolution PNG](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-02-threshold.png) |
| [![Alcove, seed 100003](./outputs/previews/a0-gallery/the-one-that-remains-03-alcove.png)](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-03-alcove.png)<br>**Alcove** · Seed `100003`<br>[Full-resolution PNG](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-03-alcove.png) | [![Partition, seed 100005](./outputs/previews/a0-gallery/the-one-that-remains-04-partition.png)](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-04-partition.png)<br>**Partition** · Seed `100005`<br>[Full-resolution PNG](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-04-partition.png) |
| [![Sill, seed 100006](./outputs/previews/a0-gallery/the-one-that-remains-05-sill.png)](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-05-sill.png)<br>**Sill** · Seed `100006`<br>[Full-resolution PNG](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-05-sill.png) | [![Jamb, seed 100007](./outputs/previews/a0-gallery/the-one-that-remains-06-jamb.png)](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-06-jamb.png)<br>**Jamb** · Seed `100007`<br>[Full-resolution PNG](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-06-jamb.png) |
| [![Bay, seed 100010](./outputs/previews/a0-gallery/the-one-that-remains-07-bay.png)](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-07-bay.png)<br>**Bay** · Seed `100010`<br>[Full-resolution PNG](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-07-bay.png) | [![Numeric seed 734601, seed 734601](./outputs/previews/a0-gallery/the-one-that-remains-08-seed-734601.png)](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-08-seed-734601.png)<br>**Numeric seed 734601** · Seed `734601`<br>[Full-resolution PNG](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-08-seed-734601.png) |
| [![Numeric seed 881612, seed 881612](./outputs/previews/a0-gallery/the-one-that-remains-09-seed-881612.png)](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-09-seed-881612.png)<br>**Numeric seed 881612** · Seed `881612`<br>[Full-resolution PNG](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-09-seed-881612.png) | [![Numeric seed 912046, seed 912046](./outputs/previews/a0-gallery/the-one-that-remains-10-seed-912046.png)](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-10-seed-912046.png)<br>**Numeric seed 912046** · Seed `912046`<br>[Full-resolution PNG](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-10-seed-912046.png) |
| [![Numeric seed 269771, seed 269771](./outputs/previews/a0-gallery/the-one-that-remains-11-seed-269771.png)](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-11-seed-269771.png)<br>**Numeric seed 269771** · Seed `269771`<br>[Full-resolution PNG](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-11-seed-269771.png) | [![Numeric seed 795083, seed 795083](./outputs/previews/a0-gallery/the-one-that-remains-12-seed-795083.png)](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-12-seed-795083.png)<br>**Numeric seed 795083** · Seed `795083`<br>[Full-resolution PNG](https://raw.githubusercontent.com/manasvij0606-glitch/the-one-that-remains/main/outputs/prints/a0-300ppi/the-one-that-remains-12-seed-795083.png) |

**Print specifications.** A0 landscape paper measures 1189 × 841 mm. The width-fitted artwork measures approximately 1189 × 792.67 mm, preserving the original 3:2 composition and leaving approximately 24.17 mm of paper above and below. Each master exports at 14,046 × 9,364 px, or approximately 300.058 PPI at that placement. Physical print and colour reproduction still require printer proofing.

[A0 composition contact sheet](./outputs/previews/the-one-that-remains-a0-contact-sheet.png) · [A0 native-detail sheet](./outputs/previews/the-one-that-remains-a0-native-detail-sheet.png) · [A0 print manifest](./outputs/prints/a0-300ppi/the-one-that-remains-a0-print-manifest.json)

## Run It

Use Node.js 24 for local preview and a modern browser with JavaScript, Canvas 2D and Web Crypto. From the repository root, run:

```sh
node serve.mjs
```

Open [the local microsite](http://127.0.0.1:8080/) or go directly to [the Artwork Viewer](http://127.0.0.1:8080/artwork-viewer.html). To use another port, supply it as the first argument, for example `node serve.mjs 8787`. No package installation or build step is required.

- **Choose and share a seed.** Select a named preset or enter a whole number from **0 to 999999** and choose **Load seed**. The numeric values in the table reproduce their corresponding presets. **Randomize** skips the current value and the twelve reserved preset values. Copy the URL to replay the composition. Legacy named URLs and earlier `wall-…` Randomize links still resolve.
- **Inspect the composition.** The complete artwork stays on the left. The right panel offers 13 modes and **Full**, **2×** and **4×** scales. Click the complete artwork to set the inspection focus. A click switches Full to **2×** and keeps **2×** or **4×** if already selected. Loading a seed recentres the inspection and restores Full. On narrow screens, the panels stack with the full artwork first.
- **Export a PNG.** Choose **Save full composition PNG**, **Save inspection PNG** or **Save both**. The controls render fresh **1500 × 1000 px** files. Inspection exports use the selected mode, scale and focus. The renderer accepts explicit dimensions for programmatic export, including **3000 × 2000 px**. Physical print dimensions and target PPI need to be specified and checked separately.

## Repository

[`index.html`](index.html) opens the [microsite](microsite/index.html). Existing homepage links with a seed still open [`artwork-viewer.html`](artwork-viewer.html) with the URL’s query and fragment intact. [`serve.mjs`](serve.mjs) serves the microsite and viewer for local preview.

The [`src/` directory](src/) contains the production modules and their shared helpers:

- [`hierarchy-artwork.js`](src/hierarchy-artwork.js) assembles the generated scene from formation, structural and material rules.
- [`artwork-viewer-render.js`](src/artwork-viewer-render.js) draws the scene and inspection views with Canvas 2D and encodes PNGs.
- [`artwork-viewer.js`](src/artwork-viewer.js) handles controls, inspection focus, URL updates and downloads. [`artwork-viewer-model.js`](src/artwork-viewer-model.js) connects the viewer to the generator and prepares inspection data.
- [`seed-values.js`](src/seed-values.js) holds the named-to-numeric mapping, validates input and chooses random numeric seeds.

Earlier comparisons and experimental pages remain in the local research archive.

[Project identity](identity.md) · [Manifesto](manifesto.md) · [Live artwork](https://manasvij0606-glitch.github.io/the-one-that-remains/artwork-viewer.html)
