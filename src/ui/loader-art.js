/**
 * Static animated SVG for the loading screen: a spinning globe of repo nodes
 * that link into groups, two orbiting satellites, a README card being read,
 * and a grouping card. Styled and animated by CSS only (``.al-*`` rules in
 * style.css), so it moves from the first paint, before any script runs, and
 * needs no inline style under the private page's CSP.
 */

/**
 * Repo nodes on the globe face: x, y, tone, ping delay class.
 */
const NODES = [
  [100, 62, "accent", 1],
  [114, 44, "accent", 2],
  [92, 88, "accent", 3],
  [158, 56, "ok", 4],
  [171, 80, "ok", 5],
  [164, 106, "amber", 6],
  [146, 120, "violet", 7],
  [116, 124, "violet", 8],
];

/** Links that group nodes, as index pairs into ``NODES``. */
const LINKS = [[0, 1], [0, 2], [3, 4], [4, 5], [6, 7]];

/**
 * Render the loader animation.
 *
 * Returns
 * -------
 * SVG markup, hidden from screen readers.
 */
export function loaderArtSvg() {
  const links = LINKS.map(([a, b], i) => {
    const [x1, y1, tone] = NODES[a];
    const [x2, y2] = NODES[b];
    return `<line class="al-link al-tone-${tone} al-link-${i + 1}" pathLength="100" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  }).join("");
  const nodes = NODES.map(([x, y, tone, n]) => (
    `<circle class="al-ping al-tone-${tone} al-d${n}" cx="${x}" cy="${y}" r="4.2"/>`
    + `<circle class="al-node al-tone-${tone} al-d${n}" cx="${x}" cy="${y}" r="3.2"/>`
  )).join("");
  const meridians = [1, 2, 3].map((n) => `<path class="al-meridian al-m${n}" d="M130 27A58 58 0 0 1 130 143"/>`).join("");
  const readLines = [0, 1, 2, 3].map((i) => (
    `<rect class="al-line-track" x="12" y="${48 + i * 7}" width="${i === 3 ? 26 : 40}" height="3" rx="1.5"/>`
    + `<rect class="al-line al-line-${i + 1}" x="12" y="${48 + i * 7}" width="${i === 3 ? 26 : 40}" height="3" rx="1.5"/>`
  )).join("");
  const columns = [["accent", 12], ["ok", 20], ["violet", 15], ["amber", 9]].map(([tone, h], i) => (
    `<rect class="al-col al-tone-${tone} al-col-${i + 1}" x="${210 + i * 10}" y="${130 - h}" width="6" height="${h}" rx="2"/>`
  )).join("");

  return '<svg class="loader-art-svg" viewBox="0 0 260 170" width="260" height="170" aria-hidden="true" focusable="false">'
    + "<defs>"
    + '<radialGradient id="al-globe-bg" cx="40%" cy="36%" r="70%">'
    + '<stop class="al-g-in" offset="0%"/><stop class="al-g-mid" offset="60%"/><stop class="al-g-out" offset="100%"/>'
    + "</radialGradient>"
    + '<linearGradient id="al-card-bg" x1="0%" y1="0%" x2="100%" y2="100%">'
    + '<stop class="al-c-top" offset="0%"/><stop class="al-c-bot" offset="100%"/>'
    + "</linearGradient>"
    + '<clipPath id="al-globe-clip"><circle cx="130" cy="85" r="58"/></clipPath>'
    + "</defs>"
    + '<circle class="al-halo" cx="130" cy="85" r="70"/>'
    + '<line class="al-wire" x1="59" y1="54" x2="74" y2="62"/>'
    + '<line class="al-wire" x1="186" y1="106" x2="201" y2="114"/>'
    + '<g class="al-orbit" transform="rotate(-12 130 85)"><path class="al-orbit-back" d="M34 85A96 22 0 0 1 226 85"/></g>'
    + '<circle class="al-globe-rim" cx="130" cy="85" r="60"/>'
    + '<circle class="al-globe" cx="130" cy="85" r="58"/>'
    + '<g class="al-grid" clip-path="url(#al-globe-clip)">'
    + '<ellipse class="al-lat" cx="130" cy="85" rx="58" ry="13"/>'
    + '<ellipse class="al-lat" cx="130" cy="56" rx="50" ry="9"/>'
    + '<ellipse class="al-lat" cx="130" cy="114" rx="50" ry="9"/>'
    + meridians
    + "</g>"
    + `<g class="al-links">${links}</g>`
    + `<g class="al-nodes">${nodes}</g>`
    + '<g class="al-core">'
    + '<circle class="al-core-pulse" cx="130" cy="85" r="15"/>'
    + '<rect class="al-core-plate" x="119" y="74" width="22" height="22" rx="6"/>'
    + '<g transform="translate(119 74) scale(.6875)">'
    + '<path class="al-core-ink" d="M9 22.5L16 8.5L23 22.5"/>'
    + '<path class="al-core-accent-stroke" d="M11.8 17.5h8.4"/>'
    + '<circle class="al-core-accent" cx="16" cy="8.5" r="2.8"/>'
    + '<circle class="al-core-ink-fill" cx="9" cy="22.5" r="2.3"/>'
    + '<circle class="al-core-accent" cx="23" cy="22.5" r="2.3"/>'
    + "</g></g>"
    + '<g class="al-orbit" transform="rotate(-12 130 85)">'
    + '<path class="al-orbit-front" d="M226 85A96 22 0 0 1 34 85"/>'
    + '<g transform="translate(130 85)"><circle class="al-sat al-sat-1" r="3.4"/><circle class="al-sat al-sat-2" r="2.6"/></g>'
    + "</g>"
    + '<g class="al-card al-card-read">'
    + '<rect class="al-card-plate" x="5" y="32" width="54" height="46" rx="9"/>'
    + '<circle class="al-card-dot al-tone-accent" cx="13" cy="40" r="2"/>'
    + '<rect class="al-card-title" x="18" y="38.5" width="22" height="3" rx="1.5"/>'
    + readLines
    + "</g>"
    + '<g class="al-card al-card-group">'
    + '<rect class="al-card-plate" x="201" y="92" width="54" height="46" rx="9"/>'
    + '<circle class="al-card-dot al-tone-ok" cx="209" cy="100" r="2"/>'
    + '<rect class="al-card-title" x="214" y="98.5" width="20" height="3" rx="1.5"/>'
    + '<line class="al-card-base" x1="208" y1="130.5" x2="248" y2="130.5"/>'
    + columns
    + "</g>"
    + "</svg>";
}
