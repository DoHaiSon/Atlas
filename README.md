<p align="center">
  <img src="public/favicon.svg" width="80" height="80" alt="Atlas logo">
</p>

<h1 align="center">Atlas</h1>

<p align="center">
  Your GitHub, as a world. Drop in a profile and walk around what they build.<br>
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
  <img src="docs/screens/observatory-1280-dark.png" alt="Atlas Observatory 3D world rendered from a GitHub profile" width="760">
</p>

## Three semantic worlds

Each world draws the same profile map, and the same profile always gives the same map (`Observatory`, `Library`, or `Zoning`).

| Observatory (Night Atlas) | Library (Warm Reading Hall) | Zoning (Daylight Low-Poly City) |
|---|---|---|
| ![Observatory world](docs/screens/observatory-1280-dark.png) | ![Library world](docs/screens/library-1280-light.png) | ![Zoning world](docs/screens/zoning-1280-light.png) |

<p align="center">
  <img src="docs/assets/three-worlds.svg" alt="Shared AtlasData feeding Observatory, Library, and Zoning worlds with five exploration verbs" width="720">
</p>

## How it works

<p align="center">
  <img src="docs/assets/atlas-pipeline.svg" alt="Atlas semantic pipeline: Browser to GitHub REST, raw, and jsDelivr to TF-IDF, optional MiniLM, and Louvain to 3D Worlds" width="720">
</p>

Open <a href="https://dohaison.github.io/Atlas/">Atlas</a> to land directly in a 3D world. Switch profiles using three modes: **Public username** (unauthenticated GitHub REST), **Token** (in-memory fine-grained read-only token), or **Drop file** (`swarm.json` made with `gh`, see [docs/export.md](docs/export.md)). Results are inferred from public text and metadata, not definitive ground truth.

## Privacy

<p align="center">
  <img src="docs/assets/privacy-sandbox.svg" alt="Browser-only sandbox with zero backend servers, in-memory-only optional token, and GPL-3.0 license" width="720">
</p>

Static site on GitHub Pages with zero backend servers, no account, and no tracking. Any optional GitHub token stays strictly in browser memory and is never saved to storage or sent anywhere outside GitHub.

## Features

- **Three 3D worlds** — Observatory, Library, and Zoning built with `three` over one shared `AtlasData` + `ProfileStats` model
- **Five shared verbs** — Read evidence and stats, Follow links, Compare two repos, Regroup clusters locally with Undo/Reset, and Journal findings
- **Missions and journal** — auto-generated missions from bridge repos, quiet clusters, and similar pairs saved per profile in `localStorage`
- **Three input modes** — Public username with live rate-limit readout, in-memory read-only Token, or `swarm.json` drop
- **Profile comparison and search** — compare two profiles with `#a=...&b=...`, search by meaning or name, and share the current view (`#profile=...&world=...&repo=...`) or save it as a PNG
- **Accessible List view** — keyboard-operable repository list with `prefers-reduced-motion` support
- **English and Vietnamese** — switch languages anytime without reloading
- **System, Light, and Dark themes** — no flash on load

## Develop

```sh
npm ci
npm run dev              # site at http://localhost:5173/Atlas/
npm test                 # unit tests (Vitest)
npm run build            # build static site to dist/
npm run test:e2e         # browser e2e and world gallery screenshots (Playwright)
npm run verify:sources   # check GitHub REST topics, jsDelivr CORS, and MiniLM timings
npm run benchmark        # run clustering benchmarks against labeled profiles
```

## Project layout

```
index.html  how.html  about.html   world entry, how-it-works, and about pages
docs/assets/                       animated SVG diagrams
docs/screens/                      24 world gallery screenshots (4 viewports x 2 themes)
src/
  semantic/                        GitHub fetchers, stats/rank, TF-IDF, MiniLM, Louvain, role rules
  worlds/                          contract, registry, shared 3D kit, Observatory, Library, Zoning
  ui/                              tokens.css, style.css, staged loader, overlay chrome
  i18n/                            English and Vietnamese dictionaries
  rules/                           repo-types.json and stopwords.json
public/                            favicon.svg, llms.txt, theme.js, data/ (*.atlas.json)
tools/                             OG/SEO Vite plugin
test/                              unit/ (Vitest) and e2e/ (Playwright)
.github/workflows/                 PR checks (pr-tests.yml) and Pages deploy (build-site.yml)
```

## Licence, attribution, and disclaimer

Copyright (C) 2026 [Do Hai Son](https://dohaison.github.io/). Free software under the [GNU GPL v3 or later](LICENSE). Engineering layout, theme, i18n, and CI patterns mirror the sibling project `DoHaiSon/reachable`. See [ATTRIBUTION.md](docs/ATTRIBUTION.md), [ASSETS.md](docs/ASSETS.md), and [DISCLAIMER.md](DISCLAIMER.md).
