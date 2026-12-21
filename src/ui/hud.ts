import type { AtlasData, ClusterNode } from "../semantic/types.js";

export interface HudCallbacks {
  onSelectProfile(username: string): void;
  onAnalyzeLive(username: string, options: { token?: string; includeForks: boolean }): void;
  onOpenCompare(userA: string, userB: string): void;
  onSearch(query: string): void;
  onTimelineChange(year: number | null): void;
}

const SAMPLE_PROFILES = ["DoHaiSon", "karpathy", "simonw", "BurntSushi"] as const;

const SHAPE_LEGEND_ITEMS: ReadonlyArray<{
  shape: "circle" | "square" | "diamond" | "ring" | "triangle" | "unknown";
  label: string;
}> = [
  { shape: "circle", label: "Tròn = Công cụ / Ứng dụng" },
  { shape: "square", label: "Vuông = Mã bài báo" },
  { shape: "diamond", label: "Thoi = Mẫu / Tài liệu" },
  { shape: "ring", label: "Vòng = Bộ dữ liệu" },
  { shape: "triangle", label: "Tam giác = Học tập / Sổ tay" },
  { shape: "unknown", label: "? = Chưa rõ" }
];

function createShapeIcon(
  shape: "circle" | "square" | "diamond" | "ring" | "triangle" | "unknown"
): HTMLElement {
  const wrap = document.createElement("span");
  wrap.className = "atlas-shape-badge";
  wrap.setAttribute("aria-hidden", "true");

  if (shape === "unknown") {
    wrap.textContent = "?";
    wrap.style.color = "#fbbf24";
    return wrap;
  }

  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");

  if (shape === "circle") {
    const c = document.createElementNS(svgNS, "circle");
    c.setAttribute("cx", "8");
    c.setAttribute("cy", "8");
    c.setAttribute("r", "5");
    c.setAttribute("fill", "currentColor");
    svg.appendChild(c);
  } else if (shape === "square") {
    const r = document.createElementNS(svgNS, "rect");
    r.setAttribute("x", "3.5");
    r.setAttribute("y", "3.5");
    r.setAttribute("width", "9");
    r.setAttribute("height", "9");
    r.setAttribute("rx", "1.5");
    r.setAttribute("fill", "currentColor");
    svg.appendChild(r);
  } else if (shape === "diamond") {
    const p = document.createElementNS(svgNS, "polygon");
    p.setAttribute("points", "8,2 14,8 8,14 2,8");
    p.setAttribute("fill", "currentColor");
    svg.appendChild(p);
  } else if (shape === "ring") {
    const c = document.createElementNS(svgNS, "circle");
    c.setAttribute("cx", "8");
    c.setAttribute("cy", "8");
    c.setAttribute("r", "5");
    c.setAttribute("stroke", "currentColor");
    c.setAttribute("stroke-width", "2.2");
    svg.appendChild(c);
  } else if (shape === "triangle") {
    const p = document.createElementNS(svgNS, "polygon");
    p.setAttribute("points", "8,2.5 14,13 2,13");
    p.setAttribute("fill", "currentColor");
    svg.appendChild(p);
  }

  wrap.appendChild(svg);
  return wrap;
}

/**
 * Quan ly thanh dieu huong, the tom tat, chu giai, thanh thoi gian va tooltip
 */
export class HudController {
  private readonly callbacks: HudCallbacks;
  private readonly layer: HTMLDivElement;

  private readonly sampleButtons = new Map<string, HTMLButtonElement>();
  private readonly usernameInput: HTMLInputElement;
  private readonly searchInput: HTMLInputElement;
  private readonly compareToggleBtn: HTMLButtonElement;
  private readonly settingsToggleBtn: HTMLButtonElement;
  private readonly compareSubpanel: HTMLDivElement;
  private readonly settingsSubpanel: HTMLDivElement;
  private readonly compareUserAInput: HTMLInputElement;
  private readonly compareUserBInput: HTMLInputElement;
  private readonly tokenInput: HTMLInputElement;
  private readonly includeForksCheckbox: HTMLInputElement;

  private readonly summaryUserEl: HTMLElement;
  private readonly statusSourcePill: HTMLElement;
  private readonly statusCountPill: HTMLElement;
  private readonly statusModelPill: HTMLElement;
  private readonly summaryTextEl: HTMLElement;
  private readonly disclaimerEl: HTMLElement;
  private readonly legendToggleBtn: HTMLButtonElement;
  private readonly legendChevronEl: HTMLElement;
  private readonly legendListEl: HTMLDivElement;

  private readonly timelineYearEl: HTMLElement;
  private readonly timelineSlider: HTMLInputElement;
  private readonly timelineResetBtn: HTMLButtonElement;

  private readonly loadingPill: HTMLDivElement;
  private readonly loadingMessageEl: HTMLSpanElement;
  private readonly errorBanner: HTMLDivElement;
  private readonly errorMessageEl: HTMLSpanElement;

  private readonly tooltipEl: HTMLDivElement;
  private readonly tooltipNameEl: HTMLDivElement;
  private readonly tooltipMetaEl: HTMLDivElement;
  private readonly tooltipTermsEl: HTMLDivElement;

  private currentAtlas: AtlasData | null = null;
  private tokenValue = "";
  private includeForks = false;
  private legendExpanded = false;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.callbacks = callbacks;

    this.layer = document.createElement("div");
    this.layer.className = "atlas-hud-layer";
    root.appendChild(this.layer);

    // 1. Thanh dieu huong tren cung
    const topbar = document.createElement("header");
    topbar.className = "atlas-topbar atlas-glass";

    const topMain = document.createElement("div");
    topMain.className = "atlas-topbar__main";

    const brand = document.createElement("div");
    brand.className = "atlas-brand";
    const brandMark = document.createElement("span");
    brandMark.className = "atlas-brand__mark";
    brandMark.textContent = "✦";
    const brandText = document.createElement("span");
    brandText.textContent = "Atlas Ngữ Nghĩa";
    brand.append(brandMark, brandText);
    topMain.appendChild(brand);

    // Cac ho so mau
    const samplesWrap = document.createElement("div");
    samplesWrap.className = "atlas-samples";
    for (const username of SAMPLE_PROFILES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "atlas-btn";
      btn.textContent = username;
      btn.addEventListener("click", () => {
        this.setActiveSample(username);
        this.callbacks.onSelectProfile(username);
      });
      this.sampleButtons.set(username, btn);
      samplesWrap.appendChild(btn);
    }
    topMain.appendChild(samplesWrap);

    // O nhap ten GitHub bat ky va nut Phan tich
    const analyzeForm = document.createElement("form");
    analyzeForm.className = "atlas-analyze-form";

    this.usernameInput = document.createElement("input");
    this.usernameInput.type = "text";
    this.usernameInput.className = "atlas-input";
    this.usernameInput.placeholder = "Tên người dùng GitHub..."
    this.usernameInput.setAttribute("aria-label", "Tên người dùng GitHub");

    const analyzeBtn = document.createElement("button");
    analyzeBtn.type = "submit";
    analyzeBtn.className = "atlas-btn atlas-btn--primary";
    analyzeBtn.textContent = "Phân tích";

    analyzeForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const targetUser = this.usernameInput.value.trim();
      if (!targetUser) return;
      this.setActiveSample(null);
      this.callbacks.onAnalyzeLive(targetUser, {
        token: this.tokenValue.trim() ? this.tokenValue.trim() : undefined,
        includeForks: this.includeForks
      });
    });

    analyzeForm.append(this.usernameInput, analyzeBtn);
    topMain.appendChild(analyzeForm);

    // O tim kiem ngu nghia
    const searchWrap = document.createElement("div");
    searchWrap.className = "atlas-search-wrap";
    const searchIcon = document.createElement("span");
    searchIcon.className = "atlas-search-icon";
    searchIcon.textContent = "⌕";

    this.searchInput = document.createElement("input");
    this.searchInput.type = "search";
    this.searchInput.className = "atlas-input";
    this.searchInput.placeholder = "Tìm theo ý nghĩa hoặc tên repo...";
    this.searchInput.setAttribute("aria-label", "Tìm theo ý nghĩa hoặc tên repo");
    this.searchInput.addEventListener("input", () => {
      this.callbacks.onSearch(this.searchInput.value);
    });

    searchWrap.append(searchIcon, this.searchInput);
    topMain.appendChild(searchWrap);

    // Nut So sanh 2 ho so va Tuy chon
    const actionsWrap = document.createElement("div");
    actionsWrap.className = "atlas-topbar__actions";

    this.compareToggleBtn = document.createElement("button");
    this.compareToggleBtn.type = "button";
    this.compareToggleBtn.className = "atlas-btn atlas-btn--gold";
    this.compareToggleBtn.textContent = "So sánh 2 hồ sơ";

    this.settingsToggleBtn = document.createElement("button");
    this.settingsToggleBtn.type = "button";
    this.settingsToggleBtn.className = "atlas-btn";
    this.settingsToggleBtn.textContent = "Tùy chọn";

    actionsWrap.append(this.compareToggleBtn, this.settingsToggleBtn);
    topMain.appendChild(actionsWrap);
    topbar.appendChild(topMain);

    // Bang nhap nhanh So sanh 2 ho so
    this.compareSubpanel = document.createElement("div");
    this.compareSubpanel.className = "atlas-topbar__subpanel";
    this.compareSubpanel.hidden = true;

    const compareForm = document.createElement("form");
    compareForm.className = "atlas-compare-inline";

    this.compareUserAInput = document.createElement("input");
    this.compareUserAInput.type = "text";
    this.compareUserAInput.className = "atlas-input";
    this.compareUserAInput.placeholder = "Hồ sơ A (vd: DoHaiSon)";

    const vsLabel = document.createElement("span");
    vsLabel.className = "atlas-hint-inline";
    vsLabel.textContent = "↔";

    this.compareUserBInput = document.createElement("input");
    this.compareUserBInput.type = "text";
    this.compareUserBInput.className = "atlas-input";
    this.compareUserBInput.placeholder = "Hồ sơ B (vd: karpathy)";

    const compareSubmitBtn = document.createElement("button");
    compareSubmitBtn.type = "submit";
    compareSubmitBtn.className = "atlas-btn atlas-btn--gold";
    compareSubmitBtn.textContent = "So sánh";

    compareForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const userA = this.compareUserAInput.value.trim();
      const userB = this.compareUserBInput.value.trim();
      if (!userA || !userB) {
        this.setError("Vui lòng nhập đủ tên hai hồ sơ GitHub để so sánh.");
        return;
      }
      this.callbacks.onOpenCompare(userA, userB);
    });

    compareForm.append(this.compareUserAInput, vsLabel, this.compareUserBInput, compareSubmitBtn);
    this.compareSubpanel.appendChild(compareForm);
    topbar.appendChild(this.compareSubpanel);

    // Bang Tuy chon (Token trong bo nho va Bao gom fork)
    this.settingsSubpanel = document.createElement("div");
    this.settingsSubpanel.className = "atlas-topbar__subpanel";
    this.settingsSubpanel.hidden = true;

    const settingsRow = document.createElement("div");
    settingsRow.className = "atlas-settings-inline";

    this.tokenInput = document.createElement("input");
    this.tokenInput.type = "password";
    this.tokenInput.className = "atlas-input";
    this.tokenInput.autocomplete = "off";
    this.tokenInput.placeholder = "GitHub Token (tùy chọn)";
    this.tokenInput.setAttribute("aria-label", "GitHub Token");
    this.tokenInput.addEventListener("input", () => {
      this.tokenValue = this.tokenInput.value;
    });

    const tokenNote = document.createElement("span");
    tokenNote.className = "atlas-hint-inline";
    tokenNote.textContent = "Token chỉ dùng trong trình duyệt để gọi api.github.com";

    const forkLabel = document.createElement("label");
    forkLabel.className = "atlas-checkbox-label";
    this.includeForksCheckbox = document.createElement("input");
    this.includeForksCheckbox.type = "checkbox";
    this.includeForksCheckbox.addEventListener("change", () => {
      this.includeForks = this.includeForksCheckbox.checked;
    });
    const forkText = document.createElement("span");
    forkText.textContent = "Bao gồm fork";
    forkLabel.append(this.includeForksCheckbox, forkText);

    settingsRow.append(this.tokenInput, forkLabel, tokenNote);
    this.settingsSubpanel.appendChild(settingsRow);
    topbar.appendChild(this.settingsSubpanel);

    this.compareToggleBtn.addEventListener("click", () => {
      const nextHidden = !this.compareSubpanel.hidden;
      this.compareSubpanel.hidden = nextHidden;
      if (!nextHidden) {
        this.settingsSubpanel.hidden = true;
        if (!this.compareUserAInput.value && this.currentAtlas) {
          this.compareUserAInput.value = this.currentAtlas.username;
        }
        this.compareUserBInput.focus();
      }
    });

    this.settingsToggleBtn.addEventListener("click", () => {
      const nextHidden = !this.settingsSubpanel.hidden;
      this.settingsSubpanel.hidden = nextHidden;
      if (!nextHidden) {
        this.compareSubpanel.hidden = true;
      }
    });

    this.layer.appendChild(topbar);

    // 2. The tom tat va chu giai phia tren ben trai
    const summaryCard = document.createElement("section");
    summaryCard.className = "atlas-summary-card atlas-glass atlas-scroll";

    const summaryHead = document.createElement("div");
    summaryHead.className = "atlas-summary-head";
    this.summaryUserEl = document.createElement("div");
    this.summaryUserEl.className = "atlas-summary-user";
    this.summaryUserEl.textContent = "Chưa tải hồ sơ";
    summaryHead.appendChild(this.summaryUserEl);

    const statusRow = document.createElement("div");
    statusRow.className = "atlas-status-row";
    this.statusSourcePill = document.createElement("span");
    this.statusSourcePill.className = "atlas-pill atlas-pill--preloaded";
    this.statusSourcePill.textContent = "Dữ liệu dựng sẵn";

    this.statusCountPill = document.createElement("span");
    this.statusCountPill.className = "atlas-pill atlas-mono";
    this.statusCountPill.textContent = "0 repo";

    this.statusModelPill = document.createElement("span");
    this.statusModelPill.className = "atlas-pill atlas-mono";
    this.statusModelPill.textContent = "TF-IDF cục bộ";

    statusRow.append(this.statusSourcePill, this.statusCountPill, this.statusModelPill);

    this.summaryTextEl = document.createElement("p");
    this.summaryTextEl.className = "atlas-summary-text";
    this.summaryTextEl.textContent = "Chọn một hồ sơ mẫu hoặc nhập tên GitHub để quan sát bầu trời ngữ nghĩa.";

    this.disclaimerEl = document.createElement("p");
    this.disclaimerEl.className = "atlas-disclaimer";
    this.disclaimerEl.textContent = "Suy từ văn bản công khai trên GitHub, độ chính xác không tuyệt đối";

    this.legendToggleBtn = document.createElement("button");
    this.legendToggleBtn.type = "button";
    this.legendToggleBtn.className = "atlas-legend-toggle";
    const legendTitle = document.createElement("span");
    legendTitle.textContent = "Chú giải hình dạng";
    this.legendChevronEl = document.createElement("span");
    this.legendChevronEl.textContent = "▾";
    this.legendToggleBtn.append(legendTitle, this.legendChevronEl);

    this.legendListEl = document.createElement("div");
    this.legendListEl.className = "atlas-legend-list";
    this.legendListEl.hidden = true;
    for (const item of SHAPE_LEGEND_ITEMS) {
      const row = document.createElement("div");
      row.className = "atlas-legend-item";
      const icon = createShapeIcon(item.shape);
      const label = document.createElement("span");
      label.textContent = item.label;
      row.append(icon, label);
      this.legendListEl.appendChild(row);
    }

    this.legendToggleBtn.addEventListener("click", () => {
      this.legendExpanded = !this.legendExpanded;
      this.legendListEl.hidden = !this.legendExpanded;
      this.legendChevronEl.textContent = this.legendExpanded ? "▴" : "▾";
    });

    summaryCard.append(
      summaryHead,
      statusRow,
      this.summaryTextEl,
      this.disclaimerEl,
      this.legendToggleBtn,
      this.legendListEl
    );
    this.layer.appendChild(summaryCard);

    // 3. Thanh dong thoi gian va goi y dieu khien goc duoi trai
    const bottomLeft = document.createElement("div");
    bottomLeft.className = "atlas-bottom-left";

    const timelineCard = document.createElement("section");
    timelineCard.className = "atlas-timeline-card atlas-glass";

    const timelineHead = document.createElement("div");
    timelineHead.className = "atlas-timeline-head";
    const timelineTitle = document.createElement("span");
    timelineTitle.className = "atlas-timeline-title";
    timelineTitle.textContent = "Dòng thời gian cập nhật";
    this.timelineYearEl = document.createElement("span");
    this.timelineYearEl.className = "atlas-timeline-year";
    this.timelineYearEl.textContent = "Tất cả";
    timelineHead.append(timelineTitle, this.timelineYearEl);

    const timelineControls = document.createElement("div");
    timelineControls.className = "atlas-timeline-controls";
    this.timelineSlider = document.createElement("input");
    this.timelineSlider.type = "range";
    this.timelineSlider.className = "atlas-slider";
    this.timelineSlider.min = "2020";
    this.timelineSlider.max = "2026";
    this.timelineSlider.step = "1";
    this.timelineSlider.value = "2026";
    this.timelineSlider.disabled = true;
    this.timelineSlider.setAttribute("aria-label", "Lọc repo theo năm cập nhật");

    this.timelineResetBtn = document.createElement("button");
    this.timelineResetBtn.type = "button";
    this.timelineResetBtn.className = "atlas-btn";
    this.timelineResetBtn.textContent = "Tất cả";

    this.timelineSlider.addEventListener("input", () => {
      const year = Number(this.timelineSlider.value);
      this.timelineYearEl.textContent = `Đến năm ${year}`;
      this.callbacks.onTimelineChange(year);
    });

    this.timelineResetBtn.addEventListener("click", () => {
      this.timelineYearEl.textContent = "Tất cả";
      this.timelineSlider.value = this.timelineSlider.max;
      this.callbacks.onTimelineChange(null);
    });

    timelineControls.append(this.timelineSlider, this.timelineResetBtn);
    timelineCard.append(timelineHead, timelineControls);

    const controlHint = document.createElement("div");
    controlHint.className = "atlas-control-hint atlas-glass";
    controlHint.textContent = "WASD hoặc bấm nền trời để đi, bấm sao để mở 5 động từ";

    bottomLeft.append(timelineCard, controlHint);
    this.layer.appendChild(bottomLeft);

    // 4. Trang thai tai du lieu va thong bao loi
    const bannersWrap = document.createElement("div");
    bannersWrap.className = "atlas-status-banners";

    this.loadingPill = document.createElement("div");
    this.loadingPill.className = "atlas-loading-pill atlas-glass";
    this.loadingPill.hidden = true;
    const spinner = document.createElement("span");
    spinner.className = "atlas-spinner";
    this.loadingMessageEl = document.createElement("span");
    this.loadingMessageEl.textContent = "Đang tải dữ liệu bầu trời...";
    this.loadingPill.append(spinner, this.loadingMessageEl);

    this.errorBanner = document.createElement("div");
    this.errorBanner.className = "atlas-error-banner atlas-glass";
    this.errorBanner.hidden = true;
    this.errorMessageEl = document.createElement("span");
    const errorCloseBtn = document.createElement("button");
    errorCloseBtn.type = "button";
    errorCloseBtn.className = "atlas-btn atlas-btn--ghost";
    errorCloseBtn.textContent = "Đóng";
    errorCloseBtn.addEventListener("click", () => {
      this.setError(null);
    });
    this.errorBanner.append(this.errorMessageEl, errorCloseBtn);

    bannersWrap.append(this.loadingPill, this.errorBanner);
    this.layer.appendChild(bannersWrap);

    // 5. Tooltip khi re chuot qua ngoi sao
    this.tooltipEl = document.createElement("div");
    this.tooltipEl.className = "atlas-tooltip atlas-glass";
    this.tooltipEl.hidden = true;

    this.tooltipNameEl = document.createElement("div");
    this.tooltipNameEl.className = "atlas-tooltip__name";
    this.tooltipMetaEl = document.createElement("div");
    this.tooltipMetaEl.className = "atlas-tooltip__meta";
    this.tooltipTermsEl = document.createElement("div");
    this.tooltipTermsEl.className = "atlas-tooltip__terms";

    this.tooltipEl.append(this.tooltipNameEl, this.tooltipMetaEl, this.tooltipTermsEl);
    this.layer.appendChild(this.tooltipEl);
  }

  private setActiveSample(username: string | null): void {
    for (const [name, btn] of this.sampleButtons) {
      btn.classList.toggle("atlas-btn--active", username !== null && name.toLowerCase() === username.toLowerCase());
    }
  }

  public updateAtlas(atlas: AtlasData, source: "preloaded" | "live"): void {
    this.currentAtlas = atlas;
    this.setActiveSample(source === "preloaded" ? atlas.username : null);
    this.usernameInput.value = atlas.username;

    this.summaryUserEl.textContent = `@${atlas.username}`;
    this.summaryTextEl.textContent = atlas.summaryVi;
    this.disclaimerEl.textContent = "Suy từ văn bản công khai trên GitHub, độ chính xác không tuyệt đối";

    this.statusSourcePill.textContent = source === "preloaded" ? "Dữ liệu dựng sẵn" : "Phân tích trực tiếp";
    this.statusSourcePill.className =
      source === "preloaded" ? "atlas-pill atlas-pill--preloaded" : "atlas-pill atlas-pill--live";

    this.statusCountPill.textContent = `${atlas.repoCount} repo`;
    const modelText =
      atlas.usedEmbeddings && atlas.embeddingModel ? atlas.embeddingModel : "TF-IDF cục bộ";
    this.statusModelPill.textContent = modelText;

    // Cap nhat khoang nam cho thanh truot dong thoi gian
    const years = atlas.nodes
      .map((node) => new Date(node.pushedAt).getUTCFullYear())
      .filter((y) => Number.isFinite(y) && y >= 2008);

    if (years.length > 0) {
      const minYear = Math.min(...years);
      const maxYear = Math.max(...years);
      this.timelineSlider.min = String(minYear);
      this.timelineSlider.max = String(maxYear);
      this.timelineSlider.value = String(maxYear);
      this.timelineSlider.disabled = minYear === maxYear;
    } else {
      this.timelineSlider.disabled = true;
    }
    this.timelineYearEl.textContent = "Tất cả";
  }

  public setLoading(loading: boolean, message?: string): void {
    this.loadingPill.hidden = !loading;
    if (loading) {
      this.loadingMessageEl.textContent = message ?? "Đang phân tích ngữ nghĩa GitHub...";
    }
  }

  public setError(message: string | null): void {
    if (!message) {
      this.errorBanner.hidden = true;
      this.errorMessageEl.textContent = "";
      return;
    }
    this.errorMessageEl.textContent = message;
    this.errorBanner.hidden = false;
  }

  public showHoverTooltip(node: ClusterNode | null, pos: { x: number; y: number }): void {
    if (!node) {
      this.tooltipEl.hidden = true;
      return;
    }

    const cluster = this.currentAtlas?.clusters.find((c) => c.id === node.clusterId);
    const clusterLabel = node.isUncertain
      ? "Chưa rõ chòm sao"
      : cluster?.labelVi ?? `Chòm ${node.clusterId}`;
    const langText = node.language ? ` · ${node.language}` : "";

    this.tooltipNameEl.textContent = node.repoName;
    this.tooltipMetaEl.textContent = `${node.typeLabelVi}${langText} · ${clusterLabel}`;
    this.tooltipTermsEl.textContent =
      node.topTerms.length > 0 ? node.topTerms.slice(0, 4).join(", ") : "Ít từ khóa đặc trưng";

    this.tooltipEl.hidden = false;

    const margin = 14;
    const rect = this.tooltipEl.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 12);
    const maxY = Math.max(8, window.innerHeight - rect.height - 12);
    const left = Math.min(Math.max(8, pos.x + margin), maxX);
    const top = Math.min(Math.max(8, pos.y + margin), maxY);

    this.tooltipEl.style.left = `${left}px`;
    this.tooltipEl.style.top = `${top}px`;
  }
}
