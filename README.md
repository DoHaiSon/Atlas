<p align="center">
  <img src="public/favicon.svg" width="80" height="80" alt="Atlas logo">
</p>

<h1 align="center">Atlas</h1>

<p align="center">
  Turn any GitHub profile into an interactive 3D semantic world, right in your browser.<br>
  <a href="https://dohaison.github.io/Atlas/"><b>Open Atlas</b></a> ·
  <a href="https://dohaison.github.io/Atlas/how.html">How it works</a> ·
  <a href="https://dohaison.github.io/Atlas/about.html">About</a> ·
  <a href="DISCLAIMER.md">Disclaimer</a>
</p>

<p align="center">
  <a href="https://github.com/DoHaiSon/Atlas/actions/workflows/build-site.yml"><img alt="Build and deploy" src="https://img.shields.io/github/actions/workflow/status/DoHaiSon/Atlas/build-site.yml?branch=master&style=flat-square&label=deploy"></a>
  <a href="https://dohaison.github.io/Atlas/"><img alt="Live" src="https://img.shields.io/badge/site-live-059669?style=flat-square"></a>
  <a href="LICENSE"><img alt="License: GPL v3" src="https://img.shields.io/badge/license-GPLv3-blue?style=flat-square"></a>
</p>

<p align="center">
  <img src="https://dohaison.github.io/Atlas/og/index.png" alt="Atlas: turn any GitHub profile into an interactive 3D semantic world" width="600">
</p>

## How it works

<p align="center">
  <img src="docs/assets/atlas-pipeline.svg" alt="Atlas semantic pipeline: Browser to GitHub REST, raw, and jsDelivr to TF-IDF, optional MiniLM, and Louvain to 3D Worlds" width="720">
</p>

<p align="center">
  <img src="docs/assets/three-worlds.svg" alt="Shared AtlasData feeding Observatory, Library, and Zoning worlds with five exploration verbs" width="720">
</p>

<p align="center">
  Open <a href="https://dohaison.github.io/Atlas/">Atlas</a> to explore bundled sample profiles right away or enter any public GitHub username. Results are inferred from public repository text and metadata, not definitive ground truth.
</p>

## Privacy

<p align="center">
  <img src="docs/assets/privacy-sandbox.svg" alt="Browser-only sandbox with zero backend servers, in-memory-only optional token, and GPL-3.0 license" width="720">
</p>

<p align="center">
  Static site on GitHub Pages with zero backend servers, no account, and no tracking. Any optional GitHub token stays strictly in browser memory and is never saved to storage or sent anywhere outside GitHub.
</p>

## Features

- 🌌 **Three 3D semantic worlds** — switch between Observatory, Library, and Zoning over the same `AtlasData` model
- 🧭 **Five shared verbs** — Read evidence, Follow links, Compare two repos, Regroup clusters locally, and Note findings
- 🧠 **Browser-side semantic engine** — combines TF-IDF, dependency overlap, optional local MiniLM embeddings, and Louvain clustering
- 🏷️ **Rule-based repository roles** — identifies libraries, CLI tools, web apps, paper code, tutorials, datasets, and templates from JSON rules
- 🌉 **Bridge and flow insights** — surfaces cross-cluster bridge repositories, topic shifts over time, and potential duplicates
- ⚖️ **Profile comparison and search** — compare two profiles with `#a=...&b=...`, search by meaning, and share `#u=...` links
- 📦 **Bundled sample profiles** — explore `DoHaiSon`, `karpathy`, `simonw`, and `BurntSushi` instantly with zero API calls
- 🌗 **Light and dark themes** — follows System, Light, or Dark mode

## Develop

```sh
npm ci
npm run dev              # site at http://localhost:5173/Atlas/
npm test                 # unit tests (Vitest)
npm run build            # build static site to dist/
npm run preview          # preview built site locally
npm run verify:sources   # check GitHub REST topics, jsDelivr CORS, and MiniLM timings
npm run benchmark        # run clustering benchmarks against labeled profiles
```

`npm run build` outputs to `dist/` with OG preview cards, `robots.txt`, and `sitemap.xml` via [tools/og/plugin.js](tools/og/plugin.js).

## Project layout

```
index.html  how.html  about.html   the three pages
docs/assets/                       animated SVG diagrams embedded in README.md
src/
  semantic/                        GitHub fetchers, TF-IDF, MiniLM, Louvain, role rules, layout
  worlds/                          Observatory, Library, Zoning scenes and shared 5-verb controls
  ui/                              atlas UI, profile picker, evidence inspector, compare, search
  rules/                           repo-types.json and stopwords.json
  config.js  gtag.js  page.js  shell.js  theme.js  main.js
public/                            favicon.svg, llms.txt, theme.js, data/ (*.atlas.json, manifest.json)
scripts/                           fixture fetcher, sketch generator, benchmarks, source checks
benchmarks/                        labeled fixtures and ground-truth cluster labels
tools/og/                          SEO/Open Graph plugin and bundled Inter fonts
test/                              unit and integration tests
.github/workflows/                 PR checks (pr-tests.yml) and Pages deploy (build-site.yml)
```

## Licence and disclaimer

Copyright (C) 2026 [Do Hai Son](https://dohaison.github.io/). Free software under the [GNU GPL v3 or later](LICENSE). Results are inferred from public text and metadata, not definitive ground truth. Repository names and metadata belong to their owners. See the [Disclaimer](DISCLAIMER.md).
