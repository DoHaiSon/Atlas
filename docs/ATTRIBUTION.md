# Attribution

Atlas is licensed under the GNU General Public License v3.0 or later ([LICENSE](../LICENSE)). It builds on the following open-source projects and typefaces:

- **github-readme-stats & github-stats-extended** (MIT License): The developer rank percentile formula (`calculateRank`) and contribution metric model in `src/semantic/stats.js` are ported from `anuraghazra/github-readme-stats` and `stats-organization/github-stats-extended`.
- **Three.js** (MIT License): WebGL2 3D rendering, `OrbitControls`, and `EffectComposer` post-processing (`three@0.188.0`).
- **Transformers.js** (Apache-2.0 License): Optional in-browser `all-MiniLM-L6-v2` sentence embeddings (`@huggingface/transformers`).
- **Lucide** (ISC License): Static SVG UI icons inlined at build time by `src/shell.js`.
- **Inter Font** (SIL Open Font License 1.1): Bundled in `tools/og/fonts/` (`LICENSE-Inter.txt`) for Open Graph card rendering via `@resvg/resvg-js`.
