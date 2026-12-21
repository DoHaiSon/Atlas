# Assets

Every visual asset in Atlas is procedural code, a hand-authored SVG, or a bundled open-licensed font. No paid generation APIs or external unreviewed 3D meshes are used.

| Asset | Location | Source & Licence | Notes |
|---|---|---|---|
| Observatory, Library, Zoning 3D scenes & characters | `src/worlds/kit/builders.js`, `src/worlds/*/index.js` | Procedural Three.js geometry & GLSL shaders (GPL-3.0-or-later) | Built in code with `InstancedMesh` and `Box3` grounding |
| Procedural floor, wall, rug, clock, and plaque textures | `src/worlds/*/index.js`, `src/worlds/kit/builders.js` | Offscreen HTML5 Canvas 2D (GPL-3.0-or-later) | Generated locally in browser memory, zero network requests |
| App mark & favicon | `public/favicon.svg`, `src/shell.js` | Original SVG by Do Hai Son (GPL-3.0-or-later) | Shared across header, footer, loader, and OG cards |
| Animated README & How-it-works SVG diagrams | `docs/assets/*.svg`, `src/pages-content.js` | Original inline & standalone SVGs (GPL-3.0-or-later) | Light & dark theme adaptive, `prefers-reduced-motion` aware |
| Inter font family (`Inter-Bold.otf`, `Inter-Medium.otf`) | `tools/og/fonts/` | SIL Open Font License 1.1 (`tools/og/fonts/LICENSE-Inter.txt`) | Used only at build time to render English Open Graph PNGs |
| Bundled sample fixtures | `public/data/*.atlas.json` | Generated from public GitHub repositories via `scripts/rebuild-fixtures.mjs` | Offline samples for `DoHaiSon`, `karpathy`, `simonw`, `BurntSushi` |
