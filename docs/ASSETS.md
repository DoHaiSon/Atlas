# Assets

Every visual asset in Atlas is procedural code, a hand-authored SVG, or a bundled open-licensed font. No paid generation APIs or external unreviewed 3D meshes are used.

| Asset | Location | Source & Licence | Notes |
|---|---|---|---|
| Zoning 3D scene & characters | `src/worlds/kit/builders.js`, `src/worlds/*/index.js` | Procedural Three.js geometry & GLSL shaders (GPL-3.0-or-later) | Built in code with `InstancedMesh` and `Box3` grounding |
| Procedural floor, wall, rug, clock, and plaque textures | `src/worlds/*/index.js`, `src/worlds/kit/builders.js` | Offscreen HTML5 Canvas 2D (GPL-3.0-or-later) | Generated locally in browser memory, zero network requests |
| App mark & favicon | `public/favicon.svg`, `src/shell.js` | Original SVG by Do Hai Son (GPL-3.0-or-later) | Shared across header, footer, loader, and OG cards |
| Animated README & How-it-works SVG diagrams | `docs/assets/*.svg`, `src/pages-content.js` | Original inline & standalone SVGs (GPL-3.0-or-later) | Light & dark theme adaptive, `prefers-reduced-motion` aware |
| Inter font family (`Inter-Bold.otf`, `Inter-Medium.otf`) | `tools/og/fonts/` | SIL Open Font License 1.1 (`tools/og/fonts/LICENSE-Inter.txt`) | Used only at build time to render English Open Graph PNGs |
| Bundled sample fixtures | `public/data/*.atlas.json` | Generated from public GitHub repositories via `scripts/rebuild-fixtures.mjs` | Offline samples for `DoHaiSon`, `karpathy`, `simonw`, `BurntSushi` |
| `sky-day.hdr` | `public/assets/archviz/sky-day.hdr` | Poly Haven `kloofendal_48d_partly_cloudy_puresky` (1K HDR, CC0, https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | Daylight equirectangular sky and IBL |
| `sky-dusk.hdr` | `public/assets/archviz/sky-dusk.hdr` | Poly Haven `belfast_sunset_puresky` (1K HDR, CC0, https://polyhaven.com/a/belfast_sunset_puresky) | Sunset equirectangular sky and IBL for dark theme |
| `waternormals.jpg` | `public/assets/archviz/waternormals.jpg` | Three.js `examples/textures/waternormals.jpg` (MIT, https://github.com/mrdoob/three.js) | Downscaled to 512x512 for planar `Water` reflections |
| `asphalt_{diff,nor,rough}.jpg` | `public/assets/archviz/` | Poly Haven `asphalt_02` (CC0, https://polyhaven.com/a/asphalt_02) | Downscaled to 512x512 for roadways and bridges |
| `concrete_{diff,nor,rough}.jpg` | `public/assets/archviz/` | Poly Haven `concrete_floor_01` (CC0, https://polyhaven.com/a/concrete_floor_01) | Downscaled to 512x512 for architectural concrete, piers, and seawalls |
| `brick_{diff,nor,rough}.jpg` | `public/assets/archviz/` | Poly Haven `brick_4` (CC0, https://polyhaven.com/a/brick_4) | Downscaled to 512x512 for waterfront heritage loft buildings |
| `paving_{diff,nor,arm}.jpg` | `public/assets/archviz/` | Poly Haven `cobblestone_04` (CC0, https://polyhaven.com/a/cobblestone_04) | Downscaled to 512x512 for granite waterfront promenades |
| `grass_{diff,nor,rough}.jpg` | `public/assets/archviz/` | Poly Haven `aerial_grass_rock` (CC0, https://polyhaven.com/a/aerial_grass_rock) | Downscaled to 512x512 for park lawns |
| `bark_{diff,nor}.jpg`, `leaves_nor.jpg` | `public/assets/archviz/` | Poly Haven `tree_small_02` (CC0, https://polyhaven.com/a/tree_small_02) | Downscaled to 512x512 for branching urban trees |
| `leaves_diff.png` | `public/assets/archviz/leaves_diff.png` | Derived from Poly Haven `tree_small_02` leaf palette (CC0) | 512x512 RGBA alpha-cutout botanical sprig card |
| `@dgreenheck/ez-tree` | `package.json` (dynamic lazy chunk) | MIT License by Dan Greenheck (https://github.com/dgreenheck/ez-tree) | Procedural branching Oak, Pine, Aspen, and Bush trees with built-in bark and leaf PBR textures |

