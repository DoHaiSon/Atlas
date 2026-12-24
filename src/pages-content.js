/**
 * Pure static HTML builders for the How it works and About page sections,
 * including animated inline SVG diagrams using ``vd-stage-*`` and ``vd-output-*``
 * classes.
 *
 * Accepts helper callbacks and constants from ``src/shell.js`` so there are no
 * circular imports.
 */

import { LICENSE_URL as GPL_URL } from "./config.js";

const HOW_STEPS = [
  ["01", "git", "how.step1.title", "how.step1.body", 0],
  ["02", "network", "how.step2.title", "how.step2.body", 1],
  ["03", "compass", "how.step3.title", "how.step3.body", 2],
];

const HOW_WORLDS = [
  ["sparkles", "how.world1.title", "how.world1.body", "accent"],
  ["how", "how.world2.title", "how.world2.body", "partial"],
  ["layers", "how.world3.title", "how.world3.body", "ok"],
];

const HOW_KINDS = [
  ["how", "how.kind1.title", "how.kind1.body", "ok"],
  ["globe", "how.kind2.title", "how.kind2.body", "accent"],
  ["code", "how.kind3.title", "how.kind3.body", "region"],
  ["info", "how.kind4.title", "how.kind4.body", "partial"],
];

const HOW_HOOD = [
  ["cpu", "how.hood.item1.title", "how.hood.item1.body"],
  ["network", "how.hood.item2.title", "how.hood.item2.body"],
  ["code", "how.hood.item3.title", "how.hood.item3.body"],
];

const HOW_LIMITS = [
  ["globe", "how.limit1.title", "how.limit1.body"],
  ["layers", "how.limit2.title", "how.limit2.body"],
  ["shield", "how.limit3.title", "how.limit3.body"],
];

const ABOUT_PRINCIPLES = [
  ["shield", "about.principle1.title", "about.principle1.body"],
  ["lock", "about.principle2.title", "about.principle2.body"],
  ["info", "about.principle3.title", "about.principle3.body"],
];

/**
 * Animated pipeline SVG illustrating Atlas processing stages inside the browser.
 *
 * Parameters
 * ----------
 * text
 *     Translation helper returning an element with ``data-i18n``.
 *
 * Returns
 * -------
 * Responsive inline ``<svg>`` markup styled strictly through CSS classes.
 */
function howPipelineSvg(text) {
  const flow = (d, flowClass, pktClass) =>
    `<path class="vd-rail" d="${d}"/>`
    + `<path class="vd-dash ${flowClass}" d="${d}"/>`
    + `<path class="vd-packet ${pktClass}" pathLength="100" d="${d}"/>`;

  return (
    `<svg class="visual-svg how-pipeline-svg" viewBox="0 0 720 210" role="img" aria-labelledby="how-pipe-title" focusable="false">`
    + text("title", "how.diag.title", 'id="how-pipe-title"')
    + '<g transform="translate(85 105)"><circle class="vd-halo vd-halo-accent" cx="0" cy="0" r="56"/></g>'
    + '<g transform="translate(635 105)"><circle class="vd-halo vd-halo-ok" cx="0" cy="0" r="56"/></g>'
    + flow("M150 105 C194 105 198 42 242 42", "vd-flow-a", "vd-pkt-a")
    + flow("M150 105 L242 105", "vd-flow-b", "vd-pkt-b")
    + flow("M150 105 C194 105 198 168 242 168", "vd-flow-c", "vd-pkt-c")
    + flow("M478 42 C522 42 526 105 570 105", "vd-flow-d", "vd-pkt-d")
    + flow("M478 105 L570 105", "vd-flow-e", "vd-pkt-e")
    + flow("M478 168 C522 168 526 105 570 105", "vd-flow-f", "vd-pkt-f")
    + '<g class="vd-browser-node">'
    + '<rect class="vd-node" x="20" y="54" width="130" height="102" rx="16"/>'
    + '<line class="vd-divider" x1="20" y1="74" x2="150" y2="74"/>'
    + '<circle class="vd-win-dot vd-win-r" cx="35" cy="64" r="2.6"/>'
    + '<circle class="vd-win-dot vd-win-y" cx="44" cy="64" r="2.6"/>'
    + '<circle class="vd-win-dot vd-win-g" cx="53" cy="64" r="2.6"/>'
    + '<g transform="translate(85 104)">'
    + '<circle class="vd-pulse-ring" cx="0" cy="0" r="14"/>'
    + '<circle class="vd-pulse-ring vd-ring-delay" cx="0" cy="0" r="14"/>'
    + '<path class="vd-const-link" d="M-11 9 L0 -10 L11 9 Z"/>'
    + '<circle class="vd-core-dot" cx="0" cy="-10" r="3.4"/>'
    + '<circle class="vd-dot-ok" cx="-11" cy="9" r="3"/>'
    + '<circle class="vd-dot-region" cx="11" cy="9" r="3"/>'
    + '</g>'
    + text("text", "how.diag.source", 'x="85" y="140" text-anchor="middle" class="vd-node-title"')
    + '</g>'
    + '<g class="vd-stage-group">'
    + '<rect class="vd-node vd-stage-card" x="242" y="18" width="236" height="48" rx="12"/>'
    + '<g transform="translate(268 42)">'
    + '<circle class="vd-icon-bg vd-bg-accent" cx="0" cy="0" r="14"/>'
    + '<circle class="vd-radar-ring vd-radar-1" cx="0" cy="0" r="9"/>'
    + '<circle class="vd-radar-ring vd-radar-2" cx="0" cy="0" r="9"/>'
    + '<circle class="vd-dot-accent" cx="0" cy="0" r="3.2"/>'
    + '</g>'
    + text("text", "how.diag.stage1", 'x="292" y="39" class="vd-stage-title"')
    + text("text", "how.diag.stage1.sub", 'x="292" y="54" class="vd-stage-sub"')
    + '</g>'
    + '<g class="vd-stage-group">'
    + '<rect class="vd-node vd-stage-card" x="242" y="81" width="236" height="48" rx="12"/>'
    + '<rect class="vd-icon-bg vd-bg-ok" x="254" y="91" width="28" height="28" rx="8"/>'
    + '<g transform="translate(260 112)"><rect class="vd-bar vd-bar-1" x="0" y="-14" width="3" height="14" rx="1.5"/></g>'
    + '<g transform="translate(265 112)"><rect class="vd-bar vd-bar-2" x="0" y="-14" width="3" height="14" rx="1.5"/></g>'
    + '<g transform="translate(270 112)"><rect class="vd-bar vd-bar-3" x="0" y="-14" width="3" height="14" rx="1.5"/></g>'
    + '<g transform="translate(275 112)"><rect class="vd-bar vd-bar-4" x="0" y="-14" width="3" height="14" rx="1.5"/></g>'
    + text("text", "how.diag.stage2", 'x="292" y="102" class="vd-stage-title"')
    + text("text", "how.diag.stage2.sub", 'x="292" y="117" class="vd-stage-sub"')
    + '</g>'
    + '<g class="vd-stage-group">'
    + '<rect class="vd-node vd-stage-card" x="242" y="144" width="236" height="48" rx="12"/>'
    + '<g transform="translate(268 168)">'
    + '<circle class="vd-icon-bg vd-bg-region" cx="0" cy="0" r="14"/>'
    + '<circle class="vd-globe-wire" cx="0" cy="0" r="8.5"/>'
    + '<ellipse class="vd-globe-wire" cx="0" cy="0" rx="4" ry="8.5"/>'
    + '<line class="vd-globe-wire" x1="-8.5" y1="0" x2="8.5" y2="0"/>'
    + '<g class="vd-orbit-spin"><circle class="vd-dot-region" cx="11" cy="0" r="2.5"/></g>'
    + '</g>'
    + text("text", "how.diag.stage3", 'x="292" y="165" class="vd-stage-title"')
    + text("text", "how.diag.stage3.sub", 'x="292" y="180" class="vd-stage-sub"')
    + '</g>'
    + '<g class="vd-output-node">'
    + '<rect class="vd-node vd-output-card" x="570" y="42" width="130" height="126" rx="16"/>'
    + '<rect class="vd-orow vd-orow-1" x="582" y="56" width="106" height="17" rx="8.5"/>'
    + '<circle class="vd-odot vd-cyc-1 vd-dot-ok" cx="593" cy="64.5" r="3.6"/>'
    + text("text", "how.diag.cluster", 'x="603" y="68.5" class="vd-olabel"')
    + '<rect class="vd-orow vd-orow-2" x="582" y="76" width="106" height="17" rx="8.5"/>'
    + '<circle class="vd-odot vd-cyc-2 vd-dot-region" cx="593" cy="84.5" r="3.6"/>'
    + text("text", "how.diag.keywords", 'x="603" y="88.5" class="vd-olabel"')
    + '<rect class="vd-orow vd-orow-3" x="582" y="96" width="106" height="17" rx="8.5"/>'
    + '<circle class="vd-odot vd-cyc-3 vd-dot-partial" cx="593" cy="104.5" r="3.6"/>'
    + text("text", "how.diag.kinds", 'x="603" y="108.5" class="vd-olabel"')
    + '<rect class="vd-orow vd-orow-4" x="582" y="116" width="106" height="17" rx="8.5"/>'
    + '<circle class="vd-odot vd-cyc-4 vd-dot-accent" cx="593" cy="124.5" r="3.6"/>'
    + text("text", "how.diag.confidence", 'x="603" y="128.5" class="vd-olabel"')
    + text("text", "how.diag.output", 'x="635" y="153" text-anchor="middle" class="vd-node-title"')
    + '</g>'
    + '</svg>'
  );
}

/**
 * Decorative mini-diagram SVG rendered inside each step card on ``how.html``.
 *
 * Parameters
 * ----------
 * index
 *     Zero-based step index (0 picking, 1 grouping, 2 exploring worlds).
 *
 * Returns
 * -------
 * Decorative ``<svg>`` markup hidden from screen readers.
 */
function stepMiniSvg(index) {
  if (index === 0) {
    return (
      '<svg class="step-visual-svg step1-svg" viewBox="0 0 220 96" aria-hidden="true" focusable="false">'
      + '<path class="vm-rail" d="M36 48 C76 48 106 20 156 20"/>'
      + '<path class="vm-rail" d="M36 48 L156 48"/>'
      + '<path class="vm-rail" d="M36 48 C76 48 106 76 156 76"/>'
      + '<path class="vm-dash vm-ok-dash" d="M36 48 C76 48 106 20 156 20"/>'
      + '<path class="vm-dash vm-ok-dash vm-d2" d="M36 48 L156 48"/>'
      + '<path class="vm-dash vm-ok-dash vm-d3" d="M36 48 C76 48 106 76 156 76"/>'
      + '<circle class="vm-origin-halo" cx="36" cy="48" r="11"/>'
      + '<circle class="vd-core-dot" cx="36" cy="48" r="5"/>'
      + '<rect class="vm-pill" x="156" y="10" width="52" height="20" rx="10"/>'
      + '<text class="vm-mono vm-fb-txt" x="182" y="22.5" text-anchor="middle">repos</text>'
      + '<rect class="vm-pill vm-fb-2" x="156" y="38" width="52" height="20" rx="10"/>'
      + '<text class="vm-mono vm-fb-txt" x="182" y="50.5" text-anchor="middle">README</text>'
      + '<rect class="vm-pill vm-fb-3" x="156" y="66" width="52" height="20" rx="10"/>'
      + '<text class="vm-mono vm-fb-txt" x="182" y="78.5" text-anchor="middle">files</text>'
      + '</svg>'
    );
  }
  if (index === 1) {
    return (
      '<svg class="step-visual-svg step2-svg" viewBox="0 0 220 96" aria-hidden="true" focusable="false">'
      + '<circle class="vm-cluster-zone vm-zone-a" cx="62" cy="46" r="28"/>'
      + '<circle class="vm-cluster-zone vm-zone-b" cx="152" cy="36" r="24"/>'
      + '<circle class="vm-cluster-zone vm-zone-c" cx="122" cy="70" r="20"/>'
      + '<line class="vm-rail" x1="50" y1="36" x2="72" y2="54"/>'
      + '<line class="vm-rail" x1="72" y1="54" x2="118" y2="68"/>'
      + '<line class="vm-rail" x1="72" y1="54" x2="144" y2="34"/>'
      + '<line class="vm-rail" x1="144" y1="34" x2="164" y2="42"/>'
      + '<line class="vm-rail" x1="118" y1="68" x2="132" y2="74"/>'
      + '<circle class="vm-host vm-h1" cx="50" cy="36" r="4.5"/>'
      + '<circle class="vm-host vm-h2" cx="66" cy="28" r="3.6"/>'
      + '<circle class="vm-host vm-h3" cx="72" cy="54" r="5"/>'
      + '<circle class="vd-dot-region vm-host-alt" cx="144" cy="34" r="4.5"/>'
      + '<circle class="vd-dot-region vm-host-alt" cx="164" cy="42" r="3.5"/>'
      + '<circle class="vd-dot-accent vm-host-alt" cx="118" cy="68" r="4.5"/>'
      + '<circle class="vd-dot-accent vm-host-alt" cx="132" cy="74" r="3.4"/>'
      + '</svg>'
    );
  }
  return (
    '<svg class="step-visual-svg step3-svg" viewBox="0 0 220 96" aria-hidden="true" focusable="false">'
    + '<path class="vm-rail" d="M22 48 L88 48"/>'
    + '<path class="vm-in-pkt" pathLength="100" d="M22 48 L88 48"/>'
    + '<path class="vm-rail" d="M122 48 C136 48 140 22 156 22"/>'
    + '<path class="vm-rail" d="M122 48 L156 48"/>'
    + '<path class="vm-rail" d="M122 48 C136 48 140 74 156 74"/>'
    + '<path class="vm-out-pkt vm-out-ok" pathLength="100" d="M122 48 C136 48 140 22 156 22"/>'
    + '<path class="vm-out-pkt vm-out-region" pathLength="100" d="M122 48 L156 48"/>'
    + '<path class="vm-out-pkt vm-out-partial" pathLength="100" d="M122 48 C136 48 140 74 156 74"/>'
    + '<g transform="translate(105 48)">'
    + '<polygon class="vm-prism-glow" points="0,-22 22,0 0,22 -22,0"/>'
    + '<polygon class="vm-prism" points="0,-18 18,0 0,18 -18,0"/>'
    + '<circle class="vd-core-dot" cx="0" cy="0" r="3.5"/>'
    + '</g>'
    + '<circle class="vd-dot-ok" cx="162" cy="22" r="3.8"/>'
    + '<text class="vm-label-sm" x="171" y="25">Stars</text>'
    + '<circle class="vd-dot-region" cx="162" cy="48" r="3.8"/>'
    + '<text class="vm-label-sm" x="171" y="51">Shelves</text>'
    + '<circle class="vd-dot-partial" cx="162" cy="74" r="3.8"/>'
    + '<text class="vm-label-sm" x="171" y="77">City</text>'
    + '</svg>'
  );
}

/**
 * Animated privacy and zero-backend SVG illustrating local browser execution.
 *
 * Parameters
 * ----------
 * text
 *     Translation helper returning an element with ``data-i18n``.
 *
 * Returns
 * -------
 * Responsive inline ``<svg>`` markup styled strictly through CSS classes.
 */
function aboutPrivacySvg(text) {
  return (
    `<svg class="visual-svg about-privacy-svg" viewBox="0 0 720 210" role="img" aria-labelledby="about-priv-title" focusable="false">`
    + text("title", "about.diag.title", 'id="about-priv-title"')
    + '<g transform="translate(235 90)"><ellipse class="vd-halo vd-halo-accent" cx="0" cy="0" rx="188" ry="68"/></g>'
    + '<rect class="vd-sandbox-bg" x="36" y="18" width="398" height="146" rx="73"/>'
    + '<rect class="vd-sandbox-ring" x="36" y="18" width="398" height="146" rx="73"/>'
    + '<ellipse class="vd-orbit-track" cx="235" cy="82" rx="142" ry="44"/>'
    + '<ellipse class="vd-orbit-track vd-orbit-track-inner" cx="235" cy="82" rx="92" ry="30"/>'
    + '<ellipse class="vd-orbit-dot vd-orb-1 vd-dot-ok" pathLength="100" cx="235" cy="82" rx="142" ry="44"/>'
    + '<ellipse class="vd-orbit-dot vd-orb-2 vd-dot-accent" pathLength="100" cx="235" cy="82" rx="142" ry="44"/>'
    + '<ellipse class="vd-orbit-dot vd-orb-3 vd-dot-region" pathLength="100" cx="235" cy="82" rx="142" ry="44"/>'
    + '<ellipse class="vd-orbit-dot vd-orb-4 vd-dot-partial" pathLength="100" cx="235" cy="82" rx="92" ry="30"/>'
    + '<ellipse class="vd-orbit-dot vd-orb-5 vd-dot-ok" pathLength="100" cx="235" cy="82" rx="92" ry="30"/>'
    + '<g transform="translate(235 82)">'
    + '<circle class="vd-pulse-ring vd-shield-halo" cx="0" cy="0" r="30"/>'
    + '<circle class="vd-pulse-ring vd-shield-halo vd-ring-delay" cx="0" cy="0" r="30"/>'
    + '<path class="vd-big-shield" d="M0 -28 l24 9 v17 c0 15.5-10.5 25-24 30-13.5-5-24-14.5-24-30v-17z"/>'
    + '<path class="vd-lock-shackle" d="M-7 -2 v-5 a7 7 0 0 1 14 0 v5"/>'
    + '<rect class="vd-lock-body" x="-10" y="-2" width="20" height="15" rx="3.5"/>'
    + '<circle class="vd-lock-hole" cx="0" cy="5.5" r="2.2"/>'
    + '</g>'
    + text("text", "about.diag.device", 'x="235" y="150" text-anchor="middle" class="vd-node-title"')
    + '<line class="vd-barrier-line" x1="468" y1="24" x2="468" y2="156"/>'
    + '<path class="vd-barrier-pkt" pathLength="100" d="M436 82 L462 82"/>'
    + '<g transform="translate(468 82)">'
    + '<circle class="vd-barrier-badge" cx="0" cy="0" r="10"/>'
    + '<path class="vd-barrier-x" d="M-3.5 -3.5 l7 7 m0 -7 l-7 7"/>'
    + '</g>'
    + '<g class="vd-cloud-group">'
    + '<path class="vd-cloud" d="M556 102 h80 a18 18 0 0 0 3-35.7 a24 24 0 0 0-46-6 a17 17 0 0 0-27 11.5 a15 15 0 0 0-10 30.2 z"/>'
    + '<rect class="vd-server-bar" x="576" y="75" width="40" height="6" rx="2"/>'
    + '<rect class="vd-server-bar" x="576" y="86" width="40" height="6" rx="2"/>'
    + '<line class="vd-slash" x1="548" y1="110" x2="646" y2="48"/>'
    + text("text", "about.diag.nobackend", 'x="596" y="136" text-anchor="middle" class="vd-node-title vd-muted-title"')
    + text("text", "about.diag.noupload", 'x="596" y="152" text-anchor="middle" class="vd-stage-sub"')
    + '</g>'
    + '<g class="vd-badge-strip">'
    + '<rect class="vd-strip-pill" x="156" y="175" width="128" height="24" rx="12"/>'
    + '<circle class="vd-strip-dot vd-strip-1 vd-dot-ok" cx="172" cy="187" r="3.4"/>'
    + text("text", "about.diag.badge.local", 'x="226" y="191" text-anchor="middle" class="vd-strip-text"')
    + '<rect class="vd-strip-pill" x="296" y="175" width="128" height="24" rx="12"/>'
    + '<circle class="vd-strip-dot vd-strip-2 vd-dot-accent" cx="312" cy="187" r="3.4"/>'
    + text("text", "about.diag.badge.uploads", 'x="366" y="191" text-anchor="middle" class="vd-strip-text"')
    + '<rect class="vd-strip-pill" x="436" y="175" width="128" height="24" rx="12"/>'
    + '<circle class="vd-strip-dot vd-strip-3 vd-dot-region" cx="452" cy="187" r="3.4"/>'
    + text("text", "about.diag.badge.license", 'x="506" y="191" text-anchor="middle" class="vd-strip-text"')
    + '</g>'
    + '</svg>'
  );
}

/**
 * Build content sections for ``how.html``: pipeline hero diagram, 3-step flow,
 * three worlds overview, project kind overview, Under the hood details, and
 * browser limits & privacy.
 *
 * Parameters
 * ----------
 * helpers
 *     Shell helpers ``{ text, icon }``.
 *
 * Returns
 * -------
 * Combined HTML markup for ``how.html``.
 */
export function howContentHtml({ text, icon }) {
  const steps = HOW_STEPS.map(
    ([num, ic, titleKey, bodyKey, idx]) =>
      `<li class="card info-card step-card">`
      + `<div class="info-card-head"><span class="step-num" aria-hidden="true">${num}</span>`
      + `<span class="info-glyph">${icon(ic, 20)}</span></div>`
      + `<div class="step-visual">${stepMiniSvg(idx)}</div>`
      + `${text("h3", titleKey, 'class="info-card-title"')}`
      + `${text("p", bodyKey, 'class="info-card-body"')}`
      + `</li>`,
  ).join("");

  const worlds = HOW_WORLDS.map(
    ([ic, titleKey, bodyKey, tone]) =>
      `<li class="card info-card legend-card" data-tone="${tone}">`
      + `<div class="info-card-head"><span class="info-glyph info-glyph-tone">${icon(ic, 20)}</span>`
      + `${text("h3", titleKey, 'class="info-card-title"')}</div>`
      + `${text("p", bodyKey, 'class="info-card-body"')}`
      + `</li>`,
  ).join("");

  const kinds = HOW_KINDS.map(
    ([ic, titleKey, bodyKey, tone]) =>
      `<li class="card info-card legend-card" data-tone="${tone}">`
      + `<div class="info-card-head"><span class="info-glyph info-glyph-tone">${icon(ic, 20)}</span>`
      + `${text("h3", titleKey, 'class="info-card-title"')}</div>`
      + `${text("p", bodyKey, 'class="info-card-body"')}`
      + `</li>`,
  ).join("");

  const hood = HOW_HOOD.map(
    ([ic, titleKey, bodyKey]) =>
      `<li class="card info-card limit-card">`
      + `<div class="info-card-head"><span class="info-glyph">${icon(ic, 20)}</span>`
      + `${text("h3", titleKey, 'class="info-card-title"')}</div>`
      + `${text("p", bodyKey, 'class="info-card-body"')}`
      + `</li>`,
  ).join("");

  const limits = HOW_LIMITS.map(
    ([ic, titleKey, bodyKey]) =>
      `<li class="card info-card limit-card">`
      + `<div class="info-card-head"><span class="info-glyph">${icon(ic, 20)}</span>`
      + `${text("h3", titleKey, 'class="info-card-title"')}</div>`
      + `${text("p", bodyKey, 'class="info-card-body"')}`
      + `</li>`,
  ).join("");

  return (
    `<section class="wrap visual-section">`
    + `<figure class="card visual-stage">${howPipelineSvg(text)}`
    + `${text("figcaption", "how.diag.caption", 'class="visual-caption"')}</figure>`
    + `</section>`
    + `<section class="wrap info-section">`
    + `${text("h2", "how.steps.title", 'class="info-title"')}`
    + `<ol class="steps-grid">${steps}</ol>`
    + `</section>`
    + `<section class="wrap info-section">`
    + `${text("h2", "how.worlds.title", 'class="info-title"')}`
    + `<ul class="limits-grid">${worlds}</ul>`
    + `</section>`
    + `<section class="wrap info-section">`
    + `${text("h2", "how.kinds.title", 'class="info-title"')}`
    + `<ul class="legend-grid">${kinds}</ul>`
    + `</section>`
    + `<section class="wrap info-section" id="under-the-hood">`
    + `${text("h2", "how.hood.title", 'class="info-title"')}`
    + `${text("p", "how.hood.lead", 'class="info-lead"')}`
    + `<ul class="limits-grid">${hood}</ul>`
    + `</section>`
    + `<section class="wrap info-section">`
    + `${text("h2", "how.limits.title", 'class="info-title"')}`
    + `<ul class="limits-grid">${limits}</ul>`
    + `</section>`
  );
}

/**
 * Build content sections for ``about.html``: privacy diagram, core principles,
 * and author & project links.
 *
 * Parameters
 * ----------
 * helpers
 *     Shell helpers and constants ``{ text, icon, escapeHtml, AUTHOR_NAME, AUTHOR_URL }``.
 *     The licence card links to ``LICENSE_URL`` (the source repo is private).
 *
 * Returns
 * -------
 * Combined HTML markup for ``about.html``.
 */
export function aboutContentHtml({
  text,
  icon,
  escapeHtml,
  AUTHOR_NAME = "Do Hai Son",
  AUTHOR_URL = "https://dohaison.github.io/",
  LICENSE_URL = GPL_URL,
}) {
  const principles = ABOUT_PRINCIPLES.map(
    ([ic, titleKey, bodyKey]) =>
      `<li class="card info-card limit-card">`
      + `<div class="info-card-head"><span class="info-glyph">${icon(ic, 20)}</span>`
      + `${text("h3", titleKey, 'class="info-card-title"')}</div>`
      + `${text("p", bodyKey, 'class="info-card-body"')}`
      + `</li>`,
  ).join("");

  const linkCard = (href, ic, titleMarkup, descKey, rel = "noopener") =>
    `<a class="card info-card link-card" href="${escapeHtml(href)}" target="_blank" rel="${rel}">`
    + `<div class="link-card-head"><span class="info-glyph">${icon(ic, 20)}</span>`
    + `${titleMarkup}${icon("external", 16, "link-ext")}</div>`
    + `${text("p", descKey, 'class="info-card-body"')}`
    + `</a>`;

  const links =
    linkCard(AUTHOR_URL, "globe", `<h3 class="info-card-title">${escapeHtml(AUTHOR_NAME)}</h3>`, "about.link.author.desc", "author noopener")
    + linkCard(LICENSE_URL, "scale", text("h3", "about.link.source.title", 'class="info-card-title"'), "about.link.source.desc");

  return (
    `<section class="wrap visual-section">`
    + `<figure class="card visual-stage">${aboutPrivacySvg(text)}`
    + `${text("figcaption", "about.diag.caption", 'class="visual-caption"')}</figure>`
    + `</section>`
    + `<section class="wrap info-section">`
    + `${text("h2", "about.principles.title", 'class="info-title"')}`
    + `<ul class="limits-grid">${principles}</ul>`
    + `</section>`
    + `<section class="wrap info-section">`
    + `${text("h2", "about.links.title", 'class="info-title"')}`
    + `<div class="links-grid">${links}</div>`
    + `</section>`
    + `<section class="wrap info-section" id="disclaimer">`
    + `${text("h2", "about.disclaimer.title", 'class="info-title"')}`
    + `<div class="card info-card">`
    + ["about.disclaimer.p1", "about.disclaimer.p2", "about.disclaimer.p3"].map((k) => text("p", k, 'class="info-card-body"')).join("")
    + `</div>`
    + `</section>`
  );
}
