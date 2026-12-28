<p align="center">
  <img src="public/favicon.svg" width="80" height="80" alt="Atlas logo">
</p>

<h1 align="center">Atlas</h1>

<p align="center">
  Turn any GitHub profile into a living 3D city right in your browser.<br>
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
  <img src="docs/assets/atlas-timeline-demo.gif" alt="Atlas 3D city timeline growth for DoHaiSon at 4x speed" width="760">
</p>

## How it works

<p align="center">
  <img src="docs/assets/atlas-pipeline.svg" alt="Atlas semantic pipeline: Browser to GitHub REST, raw, and jsDelivr to TF-IDF, optional MiniLM, and clustering into the 3D city" width="720">
</p>

Open <a href="https://dohaison.github.io/Atlas/">Atlas</a> to load a GitHub profile directly into an interactive 3D city. Districts represent areas of work, skyscrapers represent repositories, and street connections come from code dependencies, topics, shared terms, and repository links.

Switch profiles using three modes: **Public username** (GitHub REST), **Token** (in-memory read-only fine-grained token), or **Drop file** (`swarm.json` exported via `gh`, see [docs/export.md](docs/export.md)). Forks are included in semantic groups by default.

## Privacy

<p align="center">
  <img src="docs/assets/privacy-sandbox.svg" alt="Browser-only sandbox with zero backend servers, in-memory-only optional token, and GPL-3.0 license" width="720">
</p>

Static site hosted on GitHub Pages with no backend servers, no account, and no tracking. Any optional token stays strictly in browser memory and is never saved to storage or sent anywhere outside GitHub.

## Features

- **Forest-to-city timeline** — starts as wild forest, fells trees smoothly ahead of new concrete and roads, builds buildings in concentric rings, and supports `1x`, `2x`, and `4x` playback
- **Seed-randomized city every load** — 18 building families, 12 facade patterns, 20 roof styles, variable street widths, orthogonal district connectors, and smooth organic terrain
- **Living traffic and pedestrians** — 8 vehicle classes (motorcycles, sedans, hatchbacks, 7-seat SUVs, police cruisers, fire trucks, vans, and buses) with real-time spatial spacing, articulated multi-part walking pedestrians, elevated metro, and Ferris wheel
- **Random weather** — clear sky, wind, translucent slanted rain with ripple splashes and Fresnel wet-street reflections, and storm lightning
- **Repo and group analysis** — click a repo for its own stats, or click a district for semantic method, confidence, keywords, aggregated totals, and a chronological repo timeline
- **Three input modes** — Public username, in-memory Token, or offline `swarm.json` drop
- **Controls and sharing** — dark mode by default (System, Light, Dark), English and Vietnamese without reload, Reset view (`R`), profile comparison (`#a=...&b=...`), and PNG or link sharing

## Develop

```sh
npm ci
npm run dev              # local dev server
npm test                 # unit tests (Vitest)
npm run build            # build static site to dist/
npm run test:e2e         # browser tests (Playwright)
npm run verify:sources   # verify GitHub REST, jsDelivr CORS, and MiniLM timings
npm run benchmark        # run clustering benchmarks against labeled profiles
```

## Project layout

```
index.html  how.html  about.html  private.html   app entry and secondary pages
docs/assets/                                     demo GIF and animated SVG diagrams
docs/screens/                                    latest reference screenshots
src/
  semantic/                                      GitHub fetchers, stats, TF-IDF, MiniLM, relations
  worlds/                                        shared 3D kit and city world modules
  ui/                                            styles, staged loader, overlay, repo/group cards
  i18n/                                          English and Vietnamese dictionaries
  rules/                                         repo-types.json and stopwords.json
public/                                          favicon.svg, llms.txt, theme.js, archviz assets, sample data
tools/                                           OG/SEO Vite plugin and CSP helper
scripts/                                         fixture, benchmark, and verification scripts
test/                                            unit/ (Vitest) and e2e/ (Playwright)
.github/workflows/                               PR checks and GitHub Pages deploy
```

## Licence and disclaimer

Copyright (C) 2026 [Do Hai Son](https://dohaison.github.io/). Free software under the [GNU GPL v3 or later](LICENSE). See [ATTRIBUTION.md](docs/ATTRIBUTION.md), [ASSETS.md](docs/ASSETS.md), and [DISCLAIMER.md](DISCLAIMER.md).
