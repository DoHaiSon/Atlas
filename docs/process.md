# Engineering & Design Process

## 1. Multi-Agent Master/Slave Workflow

1. **Contract-first foundation**: The semantic data contract (`AtlasData` + `ProfileStats`), `WorldModule` contract (`init(atlas, seed, kit)`, `dispose()`), shared Three.js kit (`builders.js`, `renderer.js`, `character-controller.js`, `verbs.js`), three input modes, staged loading screen, and three distinct placeholder worlds were implemented, unit-tested, and committed to `master` before parallel world development began.
2. **Parallel world execution**: Three specialist agents built `src/worlds/observatory/`, `src/worlds/library/`, and `src/worlds/zoning/` concurrently against the frozen kit and contract without overlapping file ownership.
3. **Local-first verification**: Unit tests (`Vitest`), Vite production builds, and Playwright WebGL2 SwiftShader end-to-end + gallery screenshot checks ran on the local VM before pushing, keeping GitHub Actions usage minimal (only `pr-tests.yml` and `build-site.yml` with SHA-256 plain `git clone`).

## 2. Design & Tooling Notes

- **External design MCPs**: Canva, Figma, invideo, Kling AI, and Mobbin MCP servers were not connected in this remote VM environment. Overlay layout tokens (`src/ui/tokens.css`), UI patterns (`docs/design/references.md`), animated SVGs (`docs/assets/*.svg`), and all 3D world aesthetics (`src/worlds/*/style.js`) were authored directly in code and verified with real browser screenshots.
- **Software WebGL2 notice**: Headless Chromium screenshots and end-to-end runs in this Linux VM use SwiftShader ANGLE (`--use-angle=swiftshader`), so draw-call counts, triangle counts, and WebGL memory stability (`renderer.info.memory`) are exact, while software frame timings are slower than hardware GPU rendering.
