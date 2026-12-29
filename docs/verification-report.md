# Báo cáo kiểm chứng nguồn dữ liệu (Mục 9)

Ngày kiểm chứng: 2026-12-21

## 9.1 Trường `topics` trong REST `GET /users/{u}/repos`

- Trạng thái HTTP: `200` (531 ms, dùng token cục bộ để tránh giới hạn IP dùng chung: có)
- Trường `topics` luôn có dạng mảng: **Đạt**
- Có dữ liệu `topics` thực tế: **Có**
- Mẫu kiểm tra: `karpathy/arxiv-sanity-lite` trả về `["arxiv","deep-learning","flask","machine-learning"]`
- Ghi chú giới hạn IP: IP dùng chung của máy kiểm thử đã hết hạn mức 60 yêu cầu mỗi giờ khi chưa xác thực (trả 403 `x-ratelimit-remaining: 0`), xác nhận cảnh báo ở mục 7 là đúng thực tế.

## 9.2 CORS của `data.jsdelivr.com`

- Yêu cầu hợp lệ (`karpathy/nanoGPT@master?structure=flat` với `Origin: https://example.com`): HTTP `200`, `access-control-allow-origin: *`, 205 ms, 26 file.
- Yêu cầu nhánh không tồn tại (kiểm tra dự phòng): HTTP `404`, `access-control-allow-origin: *`. Trình duyệt đọc được mã lỗi và chuyển sang cơ chế dự phòng bình thường.

## 9.3 Kích thước tải xuống, thời gian nạp và tốc độ embedding (30 repo, ~1.800 ký tự mỗi repo)

| Mô hình | Định dạng | Tổng cache (MB) | File ONNX (MB) | Thời gian nạp (ms) | Nhúng 30 repo (ms) | Trung bình mỗi repo (ms) |
|---|---|---|---|---|---|---|
| `Xenova/all-MiniLM-L6-v2` | q8 | 22.59 | 21.91 | 1536 | 1526 | 51 |
| `Xenova/paraphrase-multilingual-MiniLM-L12-v2` | q8 | 129.12 | 112.83 | 6429 | 2762 | 92 |

### Đánh giá ngưỡng 15 giây trên điện thoại tầm trung (Mục 8.3)

- `all-MiniLM-L6-v2` (q8) nhẹ hơn đáng kể (~22.59 MB), phù hợp làm mặc định cho trình duyệt di động khi muốn nạp lần đầu dưới 15 giây.
- `paraphrase-multilingual-MiniLM-L12-v2` (q8) lớn hơn (~129.12 MB), thích hợp khi phát hiện hồ sơ có nhiều văn bản tiếng Việt hoặc đa ngôn ngữ, hoặc làm tùy chọn bật thêm sau khi cache.

## 9.4 So sánh chất lượng gom cụm trên 5 hồ sơ chuẩn (Mục 8.1 và 8.2)

| Hồ sơ | Số repo | ARI (TF-IDF) | ARI (all-MiniLM-L6-v2) | ARI (multilingual-MiniLM-L12) | Độ phủ từ khóa tối thiểu |
|---|---|---|---|---|---|
| DoHaiSon | 26 | 0.607 | 0.703 | 0.221 | 71% |
| karpathy | 54 | 0.299 | 0.502 | 0.354 | 86% |
| simonw | 95 | 0.372 | 0.373 | 0.398 | 95% |
| BurntSushi | 62 | 0.125 | 0.232 | 0.127 | 83% |
| jgm | 71 | 0.151 | 0.28 | 0.067 | 87% |
| **Trung bình 5 hồ sơ** | - | **0.311** | **0.418** | **0.233** | >= 60% |

Ghi chú:
- Các hồ sơ đa lĩnh vực (`DoHaiSon`, `karpathy`) đạt ARI >= 0,50 với `all-MiniLM-L6-v2` kết hợp gom cụm Louvain k-NN.
- Các hồ sơ chuyên sâu một hệ sinh thái (`simonw`, `jgm`, `BurntSushi`) có ARI thấp hơn (0,23–0,41) vì phần lớn repo nằm trong cùng một miền kỹ thuật hẹp, đây là giới hạn trung thực của gom cụm văn bản không giám sát.
- `paraphrase-multilingual-MiniLM-L12-v2` đạt điểm thấp hơn do tính bất đẳng hướng của không gian nhúng (độ giống cosine trung bình trên cùng dữ liệu là 0,410 so với 0,195 của `all-MiniLM-L6-v2`), khiến ranh giới cụm mờ hơn.

## Phase 3 WebGL2 Performance & Memory Trace (Playwright SwiftShader)

Measured against built `dist/` (`DoHaiSon`, `#seed=1a2b3c`, 1280x800 dark, headless Chromium ANGLE SwiftShader software rendering):

| World | Load to World Frame (ms) | Geometries | Textures | Quality Tier |
|---|---|---|---|---|
| observatory | 268 | 48 | 20 | medium |
| library | 275 | 91 | 26 | medium |
| zoning | 278 | 46 | 19 | medium |

Notes:
- Software rendering (SwiftShader) makes raw frame-rate timings slower than hardware GPUs, while geometry/texture counts and 10-switch memory stability (`test/e2e/atlas.spec.js`) are exact WebGL2 numbers.
- Headless scene verification budgets for each world: Observatory 96–238 draw calls (40k–99k tris), Library 101–153 draw calls (8k–12k tris), Zoning 49–54 draw calls (11k–32k tris).

## E2E after PRs #2-#12 (2026-12-24)

Chrome for Testing 161, headless, SwiftShader, built `dist/`, `DoHaiSon`, `#seed=1a2b3c`.

- `atlas.spec.js`: 8/8 pass. `gallery.spec.js`: 3/3 pass (no overflow, no page errors). `private.spec.js`: pass (Token tab only, no request to other hosts).
- 1280 dark load to world frame: observatory 264 ms (49 geometries, 19 textures), library 263 ms (92, 27), zoning 265 ms (49, 19).
- Draw calls and triangles now read 1 and 1: the counter only sees the last post pass.

## Mandatory 3-mode loading gate and realistic PBR upgrade (2026-12-27)

Synced to `origin/master` (`118340e`) and added:
- Mandatory 3-mode profile selector inside `#atlas-loader` (`data-state="choose"`) on cold `/` loads without an explicit URL target, keeping Three.js deferred until the user chooses Public username (or sample chip), Token (`private.html` safe flow), or Drop file (`swarm.json`).
- Procedural `RoomEnvironment` PMREM image-based lighting (`scene.environment`), cached procedural PBR architectural bump/roughness textures (`src/worlds/zoning/pbr-textures.js`) with world-space box-projected UVs in `bakeColoredGeometry`, enhanced window glazing reflectance (`roughness: 0.08`, `metalness: 0.3`, `envMapIntensity: 1.55`), Rayleigh/Mie atmospheric sky with sun halo, smooth-shaded terrain and dual-wave water ripples, and a horizon ground skirt below water level.
- Load and runtime optimizations: lazy `EffectComposer` allocation only when `bloomStrength > 0`, on-demand shadow maps (`shadowMap.autoUpdate = false` with `requestShadowUpdate()`), and bounded initial `land.fill(0, 0, 70, 28)` with progressive chunk streaming (`10 ms` while pending, `4 ms` steady state).

Measured against built `dist/` (`DoHaiSon`, 1280x800, headless Chromium ANGLE SwiftShader):
- Cold choice-to-world load: `4761 ms` (SwiftShader software rendering)
- Draw calls: `27`, triangles: `59738`, geometries: `26`, textures: `12`
- Playwright e2e (`atlas.spec.js` + `private.spec.js`): `11/11` passed
- Screenshots verified in `docs/screens/`: `loader-choose-1280-light.png`, `loader-choose-390-dark.png`, `zoning-pbr-1280-light.png`, `zoning-pbr-1280-dark.png`, `zoning-pbr-390-light.png`

## Live fetch progress, animated loader, and full PBR city overhaul (2026-12-27)

Completed in parallel across 4 independent subagents:
- Live fetch progress and animation: 6s per-request timeout in `src/semantic/fetcher.js`, repo-by-repo `done/count` progress updates in `src/ui/loader.js`, `requestAnimationFrame` repaint yields in `src/main.js`, faster/brighter `.loader-art-svg` animations and progress shimmer in `src/ui/style.css`.
- Procedural `512x512` PBR maps (`facadeMap`, `facadeNormal`, `facadeRoughness`, `asphaltMap`, `asphaltNormal`, `barkNormal`, `foliageMap`, `foliageNormal`) using Sobel tangent-space normals, architectural daylight palette with `edgeOpacity: 0`, upgraded glazing shader, and multi-branch organic `buildTree` geometry.
- Natural countryside palette, Rayleigh/Mie sky dome with sun disc and procedural fBM cloud wisps, multi-octave ground noise, and animated Fresnel/Blinn-Phong water shader.
- Wired PBR normal/roughness/albedo maps onto buildings and trees, gated wireframe outlines behind `edgeOpacity > 0`, sculpted 3-layer vehicles (body, tinted cabin greenhouse, wheels), and tightened directional shadow frustum.

Measured against built `dist/` (`DoHaiSon`, 1280x800, headless Chromium ANGLE SwiftShader):
- Cold choice-to-world load: `7135 ms` (SwiftShader software rendering)
- Draw calls: `25`, triangles: `92572`, geometries: `24`, textures: `16`
- Unit tests: `48/48` files, `410/410` tests passed

## Ground-up showcase-inspired city redesign (2026-12-27)

Completed in parallel across 5 independent subagents:
- Redesigned building silhouettes (`glass`, `brick`, `stone`/`pavilion`, `industrial`/`utility`) with rooftop solar panels, compact HVAC units, tapered spires, and glass-mounted plaques (`src/worlds/zoning/buildings/*`).
- Procedural RGBA alpha-cutout `leafCardMap` (`256x256`) and `grassTuftMap` (`128x128`), outward-bent leaf-card `buildTree` supporting `oak`, `cypress`, `pine`, and `blossom`, plus redesigned pocket parks, colonnade campus pavilions, and modern observation towers (`src/worlds/zoning/pbr-textures.js`, `src/worlds/kit/builders.js`, `src/worlds/zoning/city/index.js`).
- Realistic urban boulevards (charcoal asphalt, granite curbs, dashed lines, zebra crosswalks, iron streetlamps), arch and cable-stayed bridges, and golden-hour/dusk lighting palette (`src/worlds/zoning/roads/*`, `src/worlds/zoning/style.js`).
- Seamless continuous multi-octave noise terrain (eliminating the square checkerboard completely), layered countryside trees within `CHUNK_VERTEX_BUDGET`, shoreline shallow turquoise water with Fresnel/Blinn-Phong waves, and Rayleigh/Mie sky dome with drifting fBM cumulus clouds (`src/worlds/zoning/land/*`).
- Granite city blocks, central civic fountain plaza when clear, structured avenue/grove tree placement preserving leaf-card UVs and outward-bent normals, and single-draw-call swaying `InstancedMesh` grass tufts (`src/worlds/zoning/index.js`).

Measured against built `dist/` (`DoHaiSon`, 1280x800, headless Chromium ANGLE SwiftShader):
- Cold choice-to-world load: `7032 ms` (SwiftShader software rendering)
- Draw calls: `26`, triangles: `75070`, geometries: `25`, textures: `16`
- Unit tests: `48/48` files, `410/410` tests passed
- Screenshots verified in `docs/screens/`: `zoning-pbr-1280-light.png`, `zoning-pbr-1280-dark.png`, `zoning-pbr-390-light.png`

## Ground-up Archipelago Harbor Metropolis rebuild (2026-12-27)

Replaced the old flat square-pad city completely with a brand-new Three.js engine under `src/worlds/zoning/metropolis/`, built in parallel across 5 independent subagents:
- `ocean-sky.js`: animated GLSL bay ocean with depth gradient, Fresnel reflection, sun-path sparkle, white shoreline foam rings around each island, Rayleigh/Mie golden-hour/twilight sky dome with procedural fBM clouds, distant misty coastal mountains (`zoning-outskirts`), and lighting rig.
- `islands.js`: organic beveled multi-tier islands (`ExtrudeGeometry`) with basalt reef shelf, limestone sea-walls, wooden marina piers with dock lanterns, emerald lawns, elevated skyline terraces, and pocket reflecting pools.
- `architecture.js`: custom world-space PBR architectural facade shader (`uNight` warm golden office windows at dusk/night) and 5 sculptural typologies (`supertall`, `cylinder`, `pavilion`, `heritage`, `villa`) merged into 4 draw calls including `zoning-landmark-beacons`.
- `bridges.js` & `harbor-life.js`: parabolic cable-stayed sea bridges with A-frame pylons, stay cables, deck lamps, and cross-island relation arcs (`zoning-relation-links`), plus instanced sailboats, bridge/boulevard cars with headlights/taillights, and soaring seabirds.
- `foliage.js` & `src/worlds/zoning/index.js`: instanced waterfront palms, Mediterranean oaks/umbrella pines, and sakura/bougainvillea accents mounted cleanly with all required WorldModule exports and updated `test/unit/zoning-scale.test.js`.

Measured against built `dist/` (`DoHaiSon`, 1280x800, headless Chromium ANGLE SwiftShader):
- `zoning` JS chunk size dropped 62%: `236.12 kB` (`90.30 kB` gzip) -> `94.14 kB` (`33.73 kB` gzip)
- Build time: `6.82 s` (`110` modules)
- Cold choice-to-world load: `5467 ms` (SwiftShader software rendering)
- Draw calls: `70`, triangles: `91896`, geometries: `57`, textures: `17`, sailboats: `6`, cars: `5`
- Unit tests: `48/48` files, `410/410` tests passed
- Screenshots verified in `docs/screens/`: `zoning-pbr-1280-light.png`, `zoning-pbr-1280-dark.png`, `zoning-pbr-390-light.png`

## Photorealistic Harborfront ArchViz upgrade (2026-12-27)

Upgraded `src/worlds/zoning/metropolis/` to a real-asset Harborfront ArchViz renderer backed by locally bundled CC0 Poly Haven HDRIs/PBR maps and Three.js `Water.js` (`3.8 MB` total in `dist/assets/archviz/`, zero third-party runtime requests):
- `assets.js` & `ocean-sky.js`: async `RGBELoader` + `PMREMGenerator` IBL/sky (`sky-day.hdr`, `sky-dusk.hdr`), planar reflective `Water.js` (`384x384` reflection target), subtle distant coastal headland, and `2048x2048` directional sun shadows.
- `islands.js` & `bridges.js`: chamfered architectural concrete-and-granite seawall quays with photographed `paving`, `asphalt`, `grass`, and timber boardwalk piers, joined by low-profile concrete box-girder and dark-steel/glass harbor bridges.
- `architecture.js`: `MeshPhysicalMaterial` curtain-wall glass reflecting the HDRI sky, photographed `concrete` and `brick` PBR maps, 4 contemporary typologies (`tower`, `research`, `loft`, `pavilion`), mullions, canopies, and warm dusk interior glow strips in 7 merged draw calls.
- `foliage.js` & `harbor-life.js`: multi-branching urban oaks and cypresses with photographed bark and alpha-cutout botanical sprig cards (outward-bent normals), coastal boulders, modern harbor ferries/cruisers, urban vehicles, architectural streetlamps, and small gulls.
- `src/worlds/zoning/index.js`: translucent dark-glass district sign pills, lowered 3/4 desktop hero camera framing the bay reflections, and synced night lighting.

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Build size: `zoning` chunk `103.06 kB` (`37.15 kB` gzip), `dist/assets/archviz/` `3.8 MB`
- Cold choice-to-world load: `5420 ms` (SwiftShader software rendering)
- Draw calls: `166`, triangles: `262624`, geometries: `65`, textures: `18`
- Unit tests: `48/48` files, `410/410` tests passed
- Playwright E2E: `11/11` passed (including 5 verbs, journal persistence, token-free snapshot sharing, and 10x rebuild memory stability)
- Screenshots inspected: `docs/screens/zoning-pbr-1280-light.png`, `docs/screens/zoning-pbr-1280-dark.png`, `docs/screens/zoning-pbr-390-light.png`

## Forest-to-city living world with HDRI and PBR upgrade (2026-12-28)

Restored the original continuous forest-to-city Zoning world (`eab681f`), removed the 6 unused floating-island modules under `src/worlds/zoning/metropolis/` (keeping `assets.js`), and upgraded it with real bundled CC0 Poly Haven HDRIs/PBR maps and livelier urban detailing:
- `pbr-textures.js` & `index.js`: bound Poly Haven CC0 maps (`concrete`, `brick`, `paving`, `grass`, `asphalt`, `bark`, `leaves`) in real browsers while keeping procedural jsdom fallbacks, integrated async `loadArchvizHdri` sky/IBL with `land.sky` fallback, expanded initial `land.fill(0, 0, 145, 220)` so the full valley and 1,000 trees load immediately without edge cutoffs, and refined district signs to translucent dark-glass pills.
- `buildings/{glass,styles,facade}.js`: stronger Schlick Fresnel HDRI sky reflection and dusk glow, muted natural architectural palettes (travertine, concrete, heritage brick, slate, bronze), and safe optional PBR map binding via `applyFacadePbrMaps`.
- `city/index.js`, `people/crowd.js`, `life/index.js`: photographed paving/asphalt/grass/concrete maps on plazas and streets, oiled timber benches, steel bollards, natural urban clothing palettes, realistic transit bus liveries, tungsten headlights/taillights, soft streetlamp glow, subtle chimney smoke, and smaller bird flocks.
- `land/{palette,chunk,index}.js`: photographic pine/olive/sage/limestone/river tones, HDRI-matched fog (`#c6d6e6` day, `#242a3a` dusk), vertical crown-top tree shading, riverbank boulders, enriched `GROW_MODE.clear` wild forest groves, and Fresnel sky-reflective river water (`zoning-land-v6`).

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Draw calls: `32`, triangles: `142651`, geometries: `26`, textures: `17`, loaded chunks: `35`, trees: `1000`
- Unit tests: `48/48` files, `410/410` tests passed
- Playwright E2E: `11/11` passed (`53.4s` for 10x rebuild memory leak test)
- Screenshots inspected: `docs/screens/zoning-pbr-1280-light.png`, `docs/screens/zoning-pbr-1280-dark.png`, `docs/screens/zoning-forest-early-1280.png`, `docs/screens/zoning-pbr-390-light.png`

## `@dgreenheck/ez-tree` botanical forest, bustling city fabric, and continuous living motion (2026-12-28)

Upgraded the restored forest-to-city world to real botanical trees, dense urban infill, and continuous real-time animation:
- `src/worlds/zoning/forest/ez-forest.js`: dynamically lazy-loads `@dgreenheck/ez-tree` v1.1.0 (MIT) in real browsers only (keeping Node/jsdom unit tests fast and clean), caches 4 species (`Oak Small`, `Pine Small`, `Aspen Small`, `Bush 1`), replaces the upstream non-instanced leaf wind shader with an instancing-safe `MeshStandardMaterial` so every tree carries its own full leafy canopy, tunes branch tessellation/leaf scale to cut total triangles from `3.64M` to `189,148`, and places 387 slots that clear outward from the city center as the timeline advances.
- `src/worlds/zoning/city/bustling-fabric.js`: continuous asphalt ring boulevard + inner ring + 4 radial cross-avenues (`168` road segments), raised granite sidewalks, dashed lane dividers, zebra crosswalks, central stone civic fountain plaza with benches and cafe umbrellas, `38` architectural streetlamps, and `101` stepped PBR infill buildings (tinted glass in daylight, warm amber glow at dusk/night) growing across 4 outward timeline tiers.
- `src/worlds/zoning/city/living-motion.js`: continuous `InstancedMesh` animation layer (`10` draw calls max) with `40` cars/taxis, `8` city buses, headlights/taillights, `128` animated walking pedestrians, `36` arcing fountain water droplets, `38` streetlamp glow globes, and `24` high-altitude circling birds, coupled to the active timeline year and `reducedMotion`.
- `src/worlds/zoning/land/chunk.js`: suppresses angular low-poly pyramid trees within `EZ_TREE_RADIUS = 145` so `@dgreenheck/ez-tree` owns all visible near/mid valley trees while keeping `land.dispose(release)` === 2 invariant.
- `src/worlds/zoning/index.js`: mounts all three engines, drives growth directly from `history.year()` normalized over `history.months()`, syncs `setNight` on theme switch, and updates continuously every frame.

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Build: clean (`ez-tree.es` lazy-split into its own chunk)
- Draw calls: `83`, triangles: `189148`, geometries: `60`, textures: `15`
- Forest: `387` slots, `291` visible at present, `4` species loaded
- Fabric: `101` infill buildings, `168` road segments, `38` lamps
- Motion: `40` cars, `8` buses, `128` pedestrians, `24` birds
- Unit tests: `48/48` files, `410/410` tests passed
- Screenshots inspected: `docs/screens/zoning-pbr-1280-light.png`, `docs/screens/zoning-pbr-1280-dark.png`, `docs/screens/zoning-forest-early-1280.png`, `docs/screens/zoning-pbr-390-light.png`

## Orthogonal diverse metropolis rebuild (2026-12-28)

Eliminated all roundabouts, pie-slice road gaps, road-vs-pad overlaps, and monotonous brick box buildings:
- `src/worlds/zoning/city/bustling-fabric.js`: replaced circular ring roads with a 90-degree orthogonal avenue/street grid (`36` rectangular city blocks, `70` flat rectangular asphalt segments strictly clipped with `+1.4m` AABB clearance outside hero district pads), parallel dashed lane dividers, zebra crosswalks, traffic light poles, raised granite sidewalks, a rectangular Central Park block with reflecting pool and tiered fountain, `140` streetlamps, and `266` diverse buildings using Atlas's `addStyledBuilding` across all 9 `STYLE_FAMILIES` plus stepped glass/Art Deco skyscrapers and curved twin towers.
- `src/worlds/zoning/city/living-motion.js`: `56` sculpted cars/sports sedans/SUVs/yellow taxis, `10` transit buses, merged headlights/taillights, `160` walking pedestrians, `36` arcing fountain droplets, `24` circling birds, and `1` high-altitude skyline helicopter with spinning rotor and blinking red/green/white navigation strobes (`12` draw calls total).
- `src/worlds/zoning/style.js` & `src/worlds/zoning/index.js`: toned down stark white district pads to grounded architectural granite (`#a2a8b0` / `#9097a0` / `#6c747e` day, `#38414d` / `#2f3742` / `#222933` dusk) with soft semantic tinting and capped skyline framing boost.

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Draw calls: `82`, triangles: `2970250`, geometries: `70`, textures: `26`
- Forest: `420` `@dgreenheck/ez-tree` slots (`324` visible at present, `4` species loaded)
- Fabric: `266` diverse infill buildings, `70` orthogonal road segments, `36` rectangular blocks, `140` lamps
- Motion: `56` cars, `10` buses, `160` pedestrians, `24` birds, `1` helicopter
- Unit tests: `48/48` files, `410/410` tests passed
- Build: clean (`zoning` chunk `300.07 kB` / `113.17 kB` gzip)
- Screenshots inspected: `docs/screens/zoning-pbr-1280-light.png`, `docs/screens/zoning-pbr-1280-dark.png`, `docs/screens/zoning-forest-early-1280.png`

## Real-street traffic, Fresnel/night apartment shader, and urban activities (2026-12-28)

Fixed ghost circular traffic, upgraded building glazing and night window shaders, and added continuous rooftop/intersection activities:
- `src/worlds/zoning/city/living-motion.js`: fixed `extractPoints(entry)` to unwrap `{ points }` descriptors and handle open 2-point two-way orthogonal avenues with right-hand lane ping-pong sampling (zero circular fallback rings whenever real paths exist, rectangular Central Park promenade loops). Verified by Node smoke test (`maxCarOffAxis: 0.7182`, `maxCarSpan: 19.9991` on `[-20, 20]`). Added `living-traffic-lights` (12s N-S / E-W cycle), `living-aviation-beacons` (pulsing red skyscraper beacons), and `living-hvac-fans` (rotating commercial rooftop fans) within `15` draw calls total.
- `src/worlds/zoning/buildings/glass.js` & `src/worlds/zoning/city/bustling-fabric.js`: upgraded glazing with daytime Schlick Fresnel HDRI sky/cloud reflection, interior depth parallax, and ground-contact AO (`metro-solid-ao-v1`), plus discrete world-space per-apartment nighttime lights (~45% dark reflective glass, ~33% warm tungsten, ~14% cool white/TV-blue, ~8% warm amber) slowly switching over `uTime`. Exported `trafficLightPositions` and `rooftopSpots`, added `update(dt, elapsed)`, and trimmed outer-ring `addStyledBuilding` detail to `"mid"`.
- `src/worlds/zoning/index.js`: wired `trafficLightPositions`, `rooftopSpots`, and `bustlingFabric.update(dt, simElapsed)`.

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Draw calls: `84`, geometries: `72`, textures: `26`
- Forest: `420` `@dgreenheck/ez-tree` slots (`324` visible at present, `4` species loaded)
- Fabric: `266` diverse buildings, `70` orthogonal road segments, `36` rectangular blocks, `140` lamps
- Motion: `56` cars, `10` buses, `160` pedestrians, `48` traffic lights, `3` aviation beacons, `122` HVAC fans, `24` birds, `1` helicopter
- Unit tests: `48/48` files, `410/410` tests passed (`zoning-scale.test.js` verified with `--testTimeout=15000`)
- Build: clean (`zoning` chunk `311.86 kB` / `117.27 kB` gzip)
- Screenshots inspected: `docs/screens/zoning-pbr-1280-light.png`, `docs/screens/zoning-pbr-1280-dark.png`, `docs/screens/zoning-forest-early-1280.png`

## Cinematic twilight skyline, HDR bloom, metro rail, and Ferris wheel (2026-12-28)

Upgraded Atlas's orthogonal metropolis with cinematic twilight lighting, refined HDR bloom, and signature landmarks inspired by the user's reference screenshots:
- `src/worlds/zoning/city/bustling-fabric.js` & `src/worlds/zoning/buildings/glass.js`: upgraded apartment glazing to crisp individual `fract` rectangular window panes with dark mullions/slabs, slow `uTime` toggling, and tuned HDR intensity (`0.95-1.45`); added `14` cantilevered balcony high-rises with `toneMapped: false` LED crowns (`#ffd078`, `#5ce8ff`, `#52f09a`, `#d884ff`); built an elevated concrete metro rail viaduct (`y = 4.8`) with warm-lit station canopy (`metroTrack`); added a sculpted steel Ferris wheel A-frame at the Central Park edge (`ferrisPos`); capped infill buildings at `130` placed structures (`160` max) using `medium`/`mid`/`low` detail tiers.
- `src/worlds/zoning/city/living-motion.js`: added a moving `4`-car illuminated elevated metro train, rotating Ferris wheel with `16` upright gondolas and `32` HDR rim lights, additive radial asphalt streetlight pools (`64x64` canvas gradient), and HDR headlights/taillights within `20` draw calls max.
- `src/worlds/zoning/land/index.js`, `src/worlds/zoning/style.js`, `src/worlds/zoning/index.js`: added indigo-violet to magenta-lavender to peach-coral twilight sunset sky ramp (preserving `land.dispose(release)` === 2 invariant), deepened `nightLook` contrast, wired `metroTrack`/`ferrisPos`, tuned dynamic HDR bloom (`{ strength: 0.26, threshold: 0.90, radius: 0.38 }` dusk, `{ strength: 0.14, threshold: 0.98, radius: 0.30 }` day), and lowered desktop landscape camera pitch (`Math.min(viewDir.y, 0.36)`) to frame the skyline against the twilight horizon.

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Draw calls: `113`, geometries: `85`, textures: `39`
- Fabric: `130` infill buildings, `14` cantilevered balcony skyscrapers, `70` road segments, `140` lamps, `36` blocks
- Motion: `56` cars, `10` buses, `160` pedestrians, `48` traffic lights, `8` aviation beacons, `53` HVAC fans, `24` birds, `metroActive: true`, `ferrisActive: true`, `1` helicopter
- Unit tests: `48/48` files, `410/410` tests passed
- Build: clean (`zoning` chunk `326.61 kB` / `122.74 kB` gzip)
- Screenshots inspected: `docs/screens/zoning-pbr-1280-dark.png`, `docs/screens/zoning-pbr-1280-light.png`, `docs/screens/zoning-forest-early-1280.png`

## Hero repo skyscrapers and upgraded metropolitan boulevards (2026-12-28)

Made GitHub repository buildings the tallest, most prominent landmarks in the city, eliminated bright white facade bands, and upgraded metropolitan boulevards:
- `src/worlds/zoning/index.js`: scaled hero repo building heights (`2.15x` active, `1.85x` dormant, capped at `24.5`) in `computeBuildingDimensions` while keeping `buildingSize()` in `styles.js` untouched (`<= 11.2` unit test contract). Updated district sign anchors and `frameCity` skyline boost automatically from `d.maxBuildingHeight`.
- `src/worlds/zoning/buildings/{glass,styles,facade}.js`: upgraded curtain-wall window grid to `2.4 x 1.45` fine vertical mullions with ~28% selective lit night rooms (`72%` deep dark reflective twilight glass); deepened all 9 `STYLE_FAMILIES` to charcoal-bronze, smoked slate, warm travertine, and deep terracotta; added `addHeroSkyscraperArticulation` for tall hero towers (`h >= 10.5`), alternating cantilevered dark-bronze balcony towers with sky-loggias and sculpted corner-fin corporate towers with louvered podiums.
- `src/worlds/zoning/city/bustling-fabric.js`: capped all surrounding infill buildings at `3.2m-9.5m` (`127` placed) with dark architectural palettes and `2.2 x 1.4` fine window panes (~26% selective lit night rooms); upgraded boulevards with dark wet-sheen asphalt (`roughness: 0.42`, `metalness: 0.08`, `envMapIntensity: 1.55`), raised concrete center medians with shrub planters, white stop bars, lane arrows, overhead dark-steel gantry signs, and warm-lit glass bus-stop shelters.

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Draw calls: `112`, geometries: `84`, textures: `39`
- Fabric: `127` mid-rise infill buildings, `13` dark-palette commercial landmarks, `70` road segments, `140` lamps, `36` blocks
- Motion: `56` cars, `10` buses, `160` pedestrians, `48` traffic lights, `84` HVAC fans, `24` birds, `metroActive: true`, `ferrisActive: true`, `1` helicopter
- Unit tests: `48/48` files, `410/410` tests passed
- Build: clean (`zoning` chunk `331.73 kB` / `124.36 kB` gzip)
- Screenshots inspected: `docs/screens/zoning-pbr-1280-dark.png`, `docs/screens/zoning-pbr-1280-light.png`

## River safety, anti-Z-fighting, 3x speed, and connected city fabric (2026-12-28)

Resolved river/water overlap, terrace Z-fighting flicker, movement speed, and hero-to-city integration:
- `src/worlds/zoning/city/bustling-fabric.js`: enforced `isDryLand` / `isBoxDry` / `isSegmentDry` using `land.field.sample` and `WATER_LEVEL` across every road, intersection, block, infill building, park, Ferris wheel, and metro viaduct pier (verified `0` structures in mock river `x > 10`); lowered all surrounding non-repo infill buildings strictly to `2.2m-5.6m` (`maxBuildingHeightAboveSidewalk: 5.6`) so `11m-24.5m` GitHub repo skyscrapers dominate 3x-5x taller; added paved granite pedestrian connectors/crosswalks linking every hero district to the nearest avenue, district-perimeter pedestrian loops, and `26` curbside parked cars (`2` draw calls).
- `src/worlds/zoning/buildings/facade.js` & `src/worlds/kit/renderer.js`: eliminated coplanar horizontal faces on setback tier joins (`Z_EPS = 0.04`), cornices, flat roofs/parapets, helipads, and hero skyscraper balconies/loggias/crowns (clamped to active tier footprints); increased default `camera.near` from `0.3` to `0.8` (~2.7x finer depth buffer precision).
- `src/worlds/zoning/city/living-motion.js` & `src/worlds/zoning/index.js`: tripled (`3x`) base speeds for cars, buses, pedestrians, metro train, Ferris wheel, helicopter, birds, fountain spray (`2.4x`), HVAC fans (`2.5x`), legacy `vehicles`/`pedestrians` (`dt * 3`), and clouds (`dt * 2`), tightened traffic light cycle to `6s`, and passed `sampleLand` + `WATER_LEVEL` into `bustlingFabric` and `ezForest`.

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Draw calls: `115`, geometries: `86`, textures: `39`
- Fabric: `123` low-rise infill buildings (`2.2m-5.6m`), `65` dry-land road segments, `130` lamps, `36` blocks
- Motion: `56` cars, `10` buses, `160` pedestrians, `40` traffic lights (`6s` cycle), `43` HVAC fans, `24` birds, `metroActive: true`, `ferrisActive: true`, `1` helicopter
- Unit tests: `48/48` files, `410/410` tests passed
- Build: clean (`zoning` chunk `338.21 kB` / `126.83 kB` gzip)
- Screenshots inspected: `docs/screens/zoning-pbr-1280-dark.png`, `docs/screens/zoning-pbr-1280-light.png`

## Dark default, concrete ground, 10x crowd, 3x speed, smooth timeline (2026-12-28)

Implemented all nine user-requested updates across theme defaults, terrain/ground separation, camera framing, strict lane containment, crowd density, speed, infill height, and timeline interpolation:
- `public/theme.js`, `src/theme.js`, `test/unit/theme.test.js`: changed the default theme to `dark` (`DEFAULT_THEME = "dark"`), honoring saved `light` or `system` preferences.
- `src/worlds/zoning/index.js`: expanded `flatCityHalf` to keep terrain completely flat beneath the orthogonal city grid, raised `MAX_OPEN_DISTANCE` from `170` to `215` and updated `frameCity()` to open on the full panoramic view (`cityR * 1.65`, floored at `56` for non-hamlet tiers), added exponentially damped `smoothGrowth` interpolation for 60 FPS timeline playback, disabled legacy off-grid vehicles (`vehicles.update(0)`), and boosted legacy pedestrian and cloud speeds.
- `src/worlds/zoning/city/bustling-fabric.js`: raised layered road/sidewalk clearances (`CONCRETE_GROUND_Y = 0.06`, `ASPHALT_Y = 0.12`, `MARKING_Y = 0.142`, `SIDEWALK_TOP_Y = 0.22`, `PARK_TOP_Y = 0.24`), added continuous PBR `metro-concrete-ground` tiled in 4m dry-land cells across the urban footprint (excluding wet river cells and park lawns), lowered non-repo infill heights by 50% again (`1.1m-2.8m`, `MAX_INFILL_HEIGHT = 2.8`), and trimmed open 2-point `trafficLoops` inward by `0.8m` at both ends.
- `src/worlds/zoning/city/living-motion.js`: scaled traffic and crowds by 10x (`500` cars across 7 archetypes, `60` buses, `1600` pedestrians), clamped vehicle and pedestrian lane offsets strictly inside road and sidewalk widths, and tripled movement speeds again (cars `21-36 m/s`, buses `15-24 m/s`, pedestrians `6.5-11 m/s`, metro/Ferris/helicopter/birds `3x`, fountain/HVAC `2.5x`, traffic light cycle `4s`) while keeping `reducedMotion` scaling intact.

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Unit tests: `48/48` files, `410/410` tests passed
- Build: clean (`zoning` chunk `340.21 kB` / `127.71 kB` gzip)
- Draw calls: `125`, triangles: `3,070,622`, geometries: `96`, textures: `41`
- Fabric: `127` low-rise infill buildings (`1.1m-2.8m`), `70` dry-land road segments, `140` lamps, `36` blocks, `420` `ez-tree` slots (`324` visible)
- Motion: `500` cars, `60` buses, `1600` pedestrians, `48` traffic lights (`4s` cycle), `42` HVAC fans, `24` birds, `metroActive: true`, `ferrisActive: true`
- Screenshots inspected: `docs/screens/zoning-pbr-1280-dark.png`, `docs/screens/zoning-pbr-1280-light.png`

## Anti-flicker roads, 8-class vehicles, sharp zoom-in, and forest-to-city timeline (2026-12-28)

Resolved road Z-fighting around hero districts, diversified the vehicle fleet into eight distinct classes, sharpened close-up zoom rendering, and converted the timeline into a true forest-to-city progression:
- `src/worlds/zoning/style.js`, `src/worlds/zoning/index.js`, `src/worlds/zoning/city/bustling-fabric.js`: raised hero repo district pads flush with sidewalks (`0.24-0.26`), removed duplicate legacy road/lane strips around repo districts (preserving `populateBridges` and exported helpers for unit tests), tightened the sun shadow frustum to `+-68m`, separated Y layers (`CONCRETE_GROUND_Y = 0.08`, `ASPHALT_Y = 0.14`, `MARKING_Y = 0.165`, `SIDEWALK_TOP_Y = 0.24`, `PARK_TOP_Y = 0.26`), removed concrete tile overlap and skipped tiles under hero district pads, applied `FrontSide` and tiered `polygonOffset` ordering (`concrete: 2`, `asphalt: 0`, `marking: -2`), moved connector crosswalks outside granite promenade slabs, and partitioned ground/roads, buildings, fixtures, and LED crowns into 4 concentric chronological rings (`GROUND_ROAD_RANGES` before `TIER_RANGES` before `FIXTURE_RANGES`, `ledCrownGroup` gated at `g > 0.85`, metro viaduct `0.55-0.85`, Ferris wheel `0.42-0.72`).
- `src/worlds/zoning/forest/ez-forest.js`: added a `160`-tree `clearing` forest layer across the entire future city footprint (`totalSlots: 580`), cleared ahead of each ring's concrete/roads via `clearAt(x, z)`, while keeping `340` permanent outer-valley trees and delaying `80` urban street/park trees until after paving.
- `src/worlds/zoning/city/living-motion.js`: replaced generic boxes with 8 multi-part `InstancedMesh` vehicle classes (`180` motorcycles with riders, `120` 4-seat sedans, `100` 5-seat hatchbacks, `80` 7-seat SUVs, `28` police cruisers with animated red/blue lightbars, `14` fire trucks with ladders and flashing beacons, `35` delivery vans, `55` coach/city buses) plus `1600` pedestrians, gated per road/sidewalk via `unlockGrowth` and per radial ring for streetlamps/light pools, clearing stale road `vehicleLights` slots on growth changes.
- `src/worlds/kit/renderer.js`, `src/worlds/zoning/pbr-textures.js`, `src/worlds/zoning/metropolis/assets.js`: kept `renderPreset()` and `composerSamplesFor()` unchanged, scaled `UnrealBloomPass` and composer buffers by DPR on create/resize, set `controls.minDistance = 4`, raised `anisotropy` to `16` with trilinear mipmap filtering, and upgraded browser `facade`/`asphalt` procedural textures to `1024px`.

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Unit tests: `48/48` files, `410/410` tests passed
- Build: clean (`zoning` chunk `349.61 kB` / `130.68 kB` gzip)
- Draw calls: `161`, geometries: `126`, textures: `27`
- Forest: `580` total slots (`160` clearing, `340` wild, `80` urban)
- Motion: `557` non-bus vehicles (`180` motorcycles, `120` sedans, `100` hatchbacks, `80` SUVs, `28` police, `14` fire trucks, `35` vans), `55` coach/city buses, `1600` pedestrians
- Screenshots inspected: `docs/screens/zoning-pbr-1280-dark.png`, `docs/screens/zoning-pbr-1280-light.png`, `docs/screens/zoning-forest-early-1280.png`, `docs/screens/zoning-timeline-mid-1280.png`

## Streamlined UI, 20x architectural variety, random visual seed, and upgraded relations (2026-12-28)

Removed the minimap and extra menu views, expanded procedural architecture and street furniture for seed-varied cities, and upgraded intra-group and inter-group repository connections:
- `src/main.js`, `src/ui/overlay.js`, `test/unit/overlay-menu.test.js`, `test/unit/map-search.test.js`: removed the corner minimap dock from the live world page (`MINIMAP_COUNT: 0`), removed `Read`, `List view`, `Journal`, and `What the signs mean` from `#hud-menu` (keeping Load, Share, Theme, and Language), and generated a fresh `visualSeed` via `crypto.getRandomValues` on every cold load unless overridden by `#seed=`.
- `src/worlds/zoning/buildings/styles.js`, `src/worlds/zoning/buildings/facade.js`, `src/worlds/zoning/city/bustling-fabric.js`, `src/worlds/zoning/index.js`: expanded `STYLE_FAMILIES` from 9 to 18 architectural families, 12 facade patterns, 20 roof styles, podium styles, crown styles, 7 rooftop prop types, 10 LED crown colors, and 22 street/plaza prop types, all driven deterministically by `visualSeed = (profileSeed(sourceAtlas) ^ parseSeedInt(seed)) >>> 0` while preserving `Z_EPS = 0.04` anti-Z-fighting clearances and `MAX_INFILL_HEIGHT = 2.8`.
- `src/semantic/relations.js`, `src/worlds/zoning/roads/links.js`, `test/unit/relations-accuracy.test.js`: added domain bigrams, GitHub Pages and backtick cross-reference `mentions`, inflectional stem family matching, Kruskal MST intra-area backbones (`edgesForArea`), cross-cluster weak text-only false-positive filtering (`edges`), and evidence-tier weighted diminishing returns in `districtLinks`.

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Unit tests: `48/48` files, `415/415` tests passed (`relations-accuracy.test.js`: `38/38`)
- Build: clean (`main` CSS `2.91 kB`, `main` JS `199.62 kB`, `zoning` chunk `368.50 kB` / `136.91 kB` gzip)
- UI check: `MINIMAP_COUNT: 0`, `MENU_LABELS: ["Public username","Token","Drop file","Compare profiles","Reset remembered profile","Copy link","Download snapshot","Save image","Theme: Dark"]`, `PAGE_ERRORS: []`
- Draw calls: `147`, geometries: `134`, textures: `52`
- Screenshot inspected: `docs/screens/zoning-pbr-1280-dark.png`

## Organic high-res terrain, clean timeline start, repo/group stats cards, and fork grouping (2026-12-28)

Eliminated square terrain patches, cleaned up the empty forest ground at the start of the timeline, added single-repo and summed group stats to cards, and included forks directly inside semantic clusters:
- `src/worlds/zoning/land/chunk.js`, `src/worlds/zoning/land/index.js`: increased terrain mesh density from `16x8` to `24x12` (`CHUNK_VERTEX_BUDGET = [14500, 3600]`), applied domain-warped fBM contours in `groundColor`, blended farmland smoothly per corner via `farmPatchColor` and `triColors` (eliminating flat square patches), preserved the 2-material `dispose(release)` contract, and added world-space organic micro-detail in the terrain fragment shader (`zoning-land-v7`).
- `src/worlds/zoning/growth-field.js`, `src/worlds/zoning/index.js`, `src/worlds/zoning/city/bustling-fabric.js`, `test/unit/zoning-buildings.test.js`: collapsed hidden growth-field vertices to `vec3(0.0, -50.0, 0.0)`, gated `infraGroup`, `buildingGroup`, `glowGroup`, `outskirts`, and `signGroup` on `smoothGrowth > 0.05` (`0.08` for signs) with shadow map refreshes on growth deltas/resets, moved boulevard median planters into ring-gated `sidewalkBatch` so no outer bars appear on empty grass, and removed the separate `Forks` suburb so forked repos stay in their semantic cluster districts.
- `src/ui/repo-card.js`, `src/ui/style.css`, `src/i18n/en.js`, `src/i18n/vi.js`, `test/unit/repo-card.test.js`: added a `.item-card-stats` grid showing only a repo's own stats when clicking a repo (`stars`, `forks`, `commits`, `language`, `size`, `updated`, plus `Fork` badge) and summed group totals when clicking a group (`repos`, `stars`, `forks`, `commits`, `size`, `activeCount`, top 3 `topLanguages`).
- `src/semantic/input-loader.js`, `src/semantic/fetcher.js`, `src/ui/loader.js`, `src/ui/overlay.js`, `test/unit/loader.test.js`, `test/unit/token-page.test.js`: defaulted `includeForks` to `true` across public, token, and file modes and pre-checked the forks toggle on all three input tabs.

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Unit tests: `48/48` files, `418/418` tests passed
- Build: clean (`zoning` chunk `369.66 kB` / `137.37 kB` gzip)
- Draw calls: `161`, geometries: `126`, textures: `27`, `PAGE_ERRORS: []`
- Screenshots inspected: `docs/screens/zoning-pbr-1280-dark.png`, `docs/screens/zoning-forest-early-1280.png`

## Falling-tree clearing, group analysis panel, weather, -30% fleet, and detailed pedestrians (2026-12-28)

Implemented uniform stratified initial forest with falling-tree clearing animations, a full group analysis panel with chronological repo timeline, random weather with wet street reflections and lightning, a 30% smaller vehicle fleet, and sculpted multi-part human pedestrians:
- `src/worlds/zoning/forest/ez-forest.js`: expanded `DEFAULT_TARGET_CLEARING` to `230` using stratified jittered grid sampling (`WATER_CLEARANCE` preserved), tightened clearing (`CLEAR_LEAD = 0.035`, `CLEAR_LAG = 0.0`) so trees disappear the instant ground/roads appear, added a two-phase falling tilt animation toward deterministic random `fallYaw` followed by shrink-out, and added `windStrength` sway amplification.
- `src/ui/repo-card.js`, `src/ui/overlay.js`, `src/main.js`, `src/ui/style.css`, `src/i18n/en.js`, `src/i18n/vi.js`, `test/unit/repo-card.test.js`: extended area cards with semantic `analysis` (`method`, `confidence`, `keywords`, `typeBreakdown`, `bridges`, and chronologically sorted `timeline`), added a 4-repo timeline preview on the card, and wired `overlay.openArea(areaId)` for the full scrollable group analysis drawer.
- `src/worlds/zoning/ambient/weather.js`, `src/worlds/zoning/city/bustling-fabric.js`, `src/worlds/zoning/index.js`: added deterministic random weather (`clear`, `wind`, `rain`, `storm`) with `1200` slanted rain streaks, `120` splash rings, `140` drifting wind/leaf streaks, jagged 3D storm lightning with multi-pulse flash light (disabled under `reducedMotion`), and `bustlingFabric.setWetness()` for glossy wet street/concrete reflections.
- `src/worlds/zoning/city/living-motion.js`: reduced all 8 vehicle fleets by 30% (`612 -> 428` total: `126` motorcycles, `84` sedans, `70` hatchbacks, `56` SUVs, `20` police, `10` fire trucks, `24` vans, `38` buses) and replaced boxy pedestrians with `1120` sculpted multi-part humans across 3 archetypes (head, eyes/brows/nose/mouth, 3 hairstyles, collared jacket/coat-dress/hoodie with bags, swinging arms, articulated striding legs, and shoes).

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Unit tests: `48/48` files, `420/420` tests passed
- Build: clean (`zoning` chunk `384.44 kB` / `142.81 kB` gzip)
- Draw calls: `172`, geometries: `136`, textures: `27`, `PAGE_ERRORS: []`
- Weather rolled on capture: `mode: "storm"`, `rainCount: 1200`, `splashCount: 120`, `windCount: 140`, `wetness: 1`, `lightningEnabled: true`
- Motion: `390` non-bus vehicles + `38` buses (`428` total), `1120` pedestrians
- Screenshot inspected: `docs/screens/zoning-pbr-1280-dark.png`

## Orthogonal connectors, varied streets, spatial collision, reset view, and ray-traced rain (2026-12-28)

Replaced diagonal district connectors, randomized street widths and block spacing per seed, added real-time spatial collision and pedestrian yielding, fixed animated rain with Fresnel wet-street puddles, added a Reset view button, and removed the timeline footnote:
- `src/worlds/zoning/city/bustling-fabric.js`: replaced `addConnectorPromenade` with native 90-degree orthogonal street extensions (`ASPHALT_Y`, `MARKING_Y`, granite curbs, `SIDEWALK_TOP_Y`, crosswalks, L-junctions), randomized `gridX`/`gridZ` block spans (`11.5-21.5m`) and 3 street width classes (boulevards `6.2-7.2m`, arterials `4.2-5.0m`, side streets `2.8-3.5m`) from `visualSeed`, merged 2-4 non-critical inner cross-streets into superblock plazas, and exported `buildingBoxes`.
- `src/worlds/zoning/city/living-motion.js`: added same-lane headway spacing (`minHeadway = halfLenA + halfLenB + 1.25m`), a pooled 2D spatial hash grid (`cellSize = 4.0m`) for intersection yielding and pedestrian-to-vehicle yielding (`2.0m`), `buildingBoxes` clamping, and pronounced articulated stride animation (`+-0.62 rad` leg swing, torso counter-twist, shoulder sway, vertical bob) across all 1120 pedestrians.
- `src/worlds/zoning/ambient/weather.js`, `src/worlds/zoning/index.js`: replaced flat `BoxGeometry` rain with translucent tapered `ShaderMaterial` rain ribbons, upgraded to `240` animated concentric ripple splashes, added `64` Fresnel wet-street reflection puddles mirroring the sky and streetlights, ensured continuous rain animation even under `reducedMotion` (`0.25x` speed, lightning disabled), disabled legacy frozen `pedestrians`, passed `buildingBoxes` to `livingMotion`, and exported `resetView()`.
- `src/ui/overlay.js`, `src/ui/timeline.js`, `src/main.js`, `src/ui/style.css`, `src/i18n/en.js`, `src/i18n/vi.js`, `test/unit/timeline-control.test.js`: added the round glass `.hud-reset-btn` (`R` shortcut) below `.hud-menu-btn` wired to `activeWorldMod?.resetView?.()`, and removed the `timeline.estimated` footnote from the timeline bar.

Verified against built `dist/` (`DoHaiSon`, headless Chromium ANGLE SwiftShader):
- Unit tests: `48/48` files, `420/420` tests passed
- Build: clean (`zoning` chunk `402.87 kB` / `149.00 kB` gzip)
- UI check: `RESET_BTN_COUNT: 1`, `HAS_ESTIMATED_NOTE: false`, `PAGE_ERRORS: []`
- Draw calls: `153`, geometries: `140`, textures: `53`
- Weather rolled on capture: `mode: "rain"`, `rainCount: 1200`, `splashCount: 240`, `puddleCount: 64`, `windCount: 140`, `wetness: 0.85`
- Screenshot inspected: `docs/screens/zoning-pbr-1280-dark.png`













## Inter-group roads, multi-lane pedestrians, and screen-adaptive rendering

- Inter-group bridges and connectors: aligned [bridge.js](src/worlds/zoning/roads/bridge.js) roadway asphalt (`#242830`), granite curbs and piers (`#a8a39b`), sidewalks (`#c8c5bd`), dark steel rails (`#323944`), lane stripes, and warm-white lamps (`#ffe8b0`) with the native city street grid. Upgraded `infraGroup` solid PBR response and softened edge lines in [index.js](src/worlds/zoning/index.js). Widened orthogonal connectors in [bustling-fabric.js](src/worlds/zoning/city/bustling-fabric.js) from `2.8` to `3.6`, added flush `#20242c` junction aprons at both ends, and placed dual-sided streetlamps.
- Organic pedestrian crowds: replaced single-file sidewalk queues in [living-motion.js](src/worlds/zoning/city/living-motion.js) with 4 parallel sidewalk sub-lanes, about 26% side-by-side walking pairs, wider speed diversity, gentle sinusoidal lateral wander, and lateral avoidance/overtaking via a pooled 2D `pedGrid` spatial hash (`cellSize = 1.6`). Kept strict building AABB clamping, vehicle yielding, and articulated stride animation.
- Adaptive display resolution: added `adaptiveRenderSettings()` and live `matchMedia` DPR watching in [renderer.js](src/worlds/kit/renderer.js) so pixel ratio tracks the user's display DPR up to `3` within a safe 4K pixel budget and shadow maps scale across `1024`, `2048`, and `4096` (clamped by `maxTextureSize`). Preserved existing `renderPreset()` and `composerSamplesFor()` contracts. Added unit coverage in [flicker.test.js](test/unit/flicker.test.js).
- Verification: `npm test` passed (`48/48` files, `421/421` tests), `npm run build` succeeded in `8.55s`, and headless Playwright verification of `dist/` (`1280x720`, dark mode) reported `PAGE_ERRORS: []`, `CONSOLE_ERRORS: []` with screenshot inspected at `docs/screens/zoning-pbr-1280-dark.png`.

## Fine-grained private repos, group analysis click, repo-only stats, and diverse crowds

- Fine-grained PAT private repo loading: removed non-null `issues` and `pullRequests` fields from [swarm.graphql](public/swarm.graphql) so tokens without Issues/PR read permissions no longer cause GitHub GraphQL to null out private repository nodes. Added authenticated REST `/user/repos?visibility=all&affiliation=owner,collaborator,organization_member`, `/user`, and `/repos/{owner}/{repo}/readme` helpers in [fetcher.js](src/semantic/fetcher.js) and merged/fallback logic in [input-loader.js](src/semantic/input-loader.js). Added coverage in [token-page.test.js](test/unit/token-page.test.js).
- Group name click & repo-only stats: wired district sign clicks through `kit.selectArea` ([kit/index.js](src/worlds/kit/index.js), [city/index.js](src/worlds/zoning/city/index.js), [zoning/index.js](src/worlds/zoning/index.js), [main.js](src/main.js)) to open the scrollable Group Analysis drawer (`overlay.openArea`) automatically, with fallback area synthesis in [repo-card.js](src/ui/repo-card.js). Replaced `Profile snapshot` in the repo inspector Read tab with `renderSingleRepoStatsCard(node)` showing only the selected repository's own stats in [overlay.js](src/ui/overlay.js) and updated [en.js](src/i18n/en.js), [vi.js](src/i18n/vi.js), and [overlay-menu.test.js](test/unit/overlay-menu.test.js).
- Diverse pedestrian crowds & wider sidewalks: widened city block setbacks (`pad = 1.48`), park promenades, district perimeters, and moved orthogonal connector walks onto flanking raised sidewalks in [bustling-fabric.js](src/worlds/zoning/city/bustling-fabric.js). Upgraded pedestrians in [living-motion.js](src/worlds/zoning/city/living-motion.js) from 3 to 8 distinct archetypes with decoupled tintable garment meshes (`28` colors), untinted skin/hair/accessory detail meshes, `18` trouser/skirt colors, varied 3D body builds, continuous lateral placement, cross-path 2D crowd separation, and lower vehicle-yield/wall-margin clamping.
- Verification: `npm test` passed (`48/48` files, `424/424` tests), `npm run build` succeeded in `9.62s`, and headless Playwright CDP verification confirmed clicking the `Blockchain and security` sign opens the full Group Analysis drawer (`AREA_DRAWER_OPENED: true`, `AREA_TIMELINE_COUNT: 10`).
