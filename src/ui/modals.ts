import type { AtlasData, ClusterNode, ProfileComparison } from "../semantic/types.js";
import type { JournalEntry } from "../app/storage.js";

export interface DrawerCallbacks {
  onFollowRepo(fromRepo: string, relatedRepos: string[]): void;
  onFocusRepo(repoName: string): void;
  onRenameCluster(clusterId: number, newLabel: string): void;
  onMoveRepo(repoName: string, targetClusterId: number): void;
  onAddJournal(entry: { title: string; note: string; relatedRepos: string[] }): void;
  onRemoveJournal(id: string): void;
  onCompleteMission(missionId: string): void;
}

type VerbTabId = "read" | "follow" | "compare" | "regroup" | "journal";

const VERB_TABS: ReadonlyArray<{ id: VerbTabId; label: string }> = [
  { id: "read", label: "Đọc" },
  { id: "follow", label: "Lần theo" },
  { id: "compare", label: "So sánh" },
  { id: "regroup", label: "Gom lại" },
  { id: "journal", label: "Ghi sổ" }
];

interface RelatedRepoInfo {
  repoName: string;
  similarity: number;
  sharedDeps: string[];
  score: number;
}

interface MissionViewItem {
  id: string;
  missionTitle: string;
  detailText: string;
  targetRepo: string | null;
}

function formatDateVi(iso: string): string {
  if (!iso) return "Không rõ";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const day = String(d.getUTCDate()).padStart(2, "0");
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const year = d.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

function intersectStrings(a: string[], b: string[]): string[] {
  const setB = new Set(b.map((item) => item.toLowerCase()));
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of a) {
    const key = item.toLowerCase();
    if (setB.has(key) && !seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result;
}

function buildMissionsFromAtlas(atlas: AtlasData): MissionViewItem[] {
  const items: MissionViewItem[] = [];

  for (const finding of atlas.findings) {
    if (finding.kind === "summary") continue;
    let missionTitle = finding.titleVi;
    if (finding.kind === "bridge") {
      missionTitle = `Tìm repo cầu nối: ${finding.relatedRepos[0] ?? ""}`.trim();
    } else if (finding.kind === "dormant") {
      missionTitle = "Tìm chòm sao đã tạm lắng";
    } else if (finding.kind === "duplicate") {
      missionTitle = "Tìm cặp repo gần nhau nhất";
    } else if (finding.kind === "shift") {
      missionTitle = "Theo dõi dòng chảy chủ đề";
    }

    items.push({
      id: finding.id,
      missionTitle,
      detailText: finding.descriptionVi,
      targetRepo: finding.relatedRepos[0] ?? null
    });
  }

  if (items.length === 0 && atlas.nodes.length > 0) {
    const firstCluster = atlas.clusters.find((c) => !c.isUncertain && c.repoNames.length > 0);
    const sampleRepo = firstCluster?.repoNames[0] ?? atlas.nodes[0].repoName;
    items.push({
      id: `explore-${sampleRepo}`,
      missionTitle: "Khám phá ngôi sao nổi bật",
      detailText: `Mở xem bằng chứng ngữ nghĩa của ${sampleRepo} để bắt đầu ghi sổ.`,
      targetRepo: sampleRepo
    });
  }

  return items;
}

/**
 * Quan ly ngan keo 5 dong tu, bang nhiem vu - so tay va modal so sanh 2 ho so
 */
export class ModalsController {
  private readonly callbacks: DrawerCallbacks;
  private readonly layer: HTMLDivElement;

  private readonly drawerEl: HTMLElement;
  private readonly drawerTitleEl: HTMLElement;
  private readonly drawerSubtitleEl: HTMLElement;
  private readonly drawerBodyEl: HTMLDivElement;
  private readonly tabButtons = new Map<VerbTabId, HTMLButtonElement>();

  private readonly journalPanelEl: HTMLElement;
  private readonly journalHeaderBadgeEl: HTMLSpanElement;
  private readonly journalChevronEl: HTMLSpanElement;
  private readonly journalBodyEl: HTMLDivElement;

  private readonly compareBackdropEl: HTMLDivElement;
  private readonly compareTitleEl: HTMLElement;
  private readonly compareBodyEl: HTMLDivElement;

  private activeTab: VerbTabId = "read";
  private activeNode: ClusterNode | null = null;
  private activeAtlas: AtlasData | null = null;
  private compareSlotA: string | null = null;
  private compareSlotB: string | null = null;
  private journalExpanded = false;

  constructor(root: HTMLElement, callbacks: DrawerCallbacks) {
    this.callbacks = callbacks;

    this.layer = document.createElement("div");
    this.layer.className = "atlas-modals-layer";
    root.appendChild(this.layer);

    // 1. Ngan keo 5 dong tu ben phai
    this.drawerEl = document.createElement("aside");
    this.drawerEl.className = "atlas-drawer atlas-glass";
    this.drawerEl.setAttribute("aria-label", "Chi tiết bằng chứng repo");

    const drawerHeader = document.createElement("div");
    drawerHeader.className = "atlas-drawer__header";

    const titleWrap = document.createElement("div");
    this.drawerTitleEl = document.createElement("h2");
    this.drawerTitleEl.className = "atlas-drawer__title";
    this.drawerTitleEl.textContent = "Chưa chọn sao";
    this.drawerSubtitleEl = document.createElement("div");
    this.drawerSubtitleEl.className = "atlas-drawer__subtitle";
    titleWrap.append(this.drawerTitleEl, this.drawerSubtitleEl);

    const drawerCloseBtn = document.createElement("button");
    drawerCloseBtn.type = "button";
    drawerCloseBtn.className = "atlas-btn atlas-btn--ghost";
    drawerCloseBtn.textContent = "×";
    drawerCloseBtn.setAttribute("aria-label", "Đóng ngăn kéo");
    drawerCloseBtn.addEventListener("click", () => {
      this.closeStarDrawer();
    });

    drawerHeader.append(titleWrap, drawerCloseBtn);

    const tabsBar = document.createElement("div");
    tabsBar.className = "atlas-verb-tabs";
    for (const tab of VERB_TABS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "atlas-verb-tab";
      btn.textContent = tab.label;
      btn.addEventListener("click", () => {
        this.activeTab = tab.id;
        this.syncTabButtons();
        this.renderDrawerBody();
      });
      this.tabButtons.set(tab.id, btn);
      tabsBar.appendChild(btn);
    }

    this.drawerBodyEl = document.createElement("div");
    this.drawerBodyEl.className = "atlas-drawer__body atlas-scroll";

    this.drawerEl.append(drawerHeader, tabsBar, this.drawerBodyEl);
    this.layer.appendChild(this.drawerEl);
    this.syncTabButtons();

    // 2. Bang nhiem vu va so tay co the thu gon
    this.journalPanelEl = document.createElement("section");
    this.journalPanelEl.className = "atlas-journal-panel atlas-glass";

    const journalHeader = document.createElement("div");
    journalHeader.className = "atlas-journal-panel__header";

    const journalTitleWrap = document.createElement("div");
    journalTitleWrap.className = "atlas-journal-panel__title";
    const journalTitleText = document.createElement("span");
    journalTitleText.textContent = "Nhiệm vụ & Sổ tay";
    this.journalHeaderBadgeEl = document.createElement("span");
    this.journalHeaderBadgeEl.className = "atlas-pill atlas-mono";
    this.journalHeaderBadgeEl.textContent = "0/0";
    journalTitleWrap.append(journalTitleText, this.journalHeaderBadgeEl);

    this.journalChevronEl = document.createElement("span");
    this.journalChevronEl.textContent = "▴";
    journalHeader.append(journalTitleWrap, this.journalChevronEl);

    journalHeader.addEventListener("click", () => {
      this.journalExpanded = !this.journalExpanded;
      this.journalPanelEl.classList.toggle("is-expanded", this.journalExpanded);
      this.journalChevronEl.textContent = this.journalExpanded ? "▾" : "▴";
    });

    this.journalBodyEl = document.createElement("div");
    this.journalBodyEl.className = "atlas-journal-panel__body atlas-scroll";

    this.journalPanelEl.append(journalHeader, this.journalBodyEl);
    this.layer.appendChild(this.journalPanelEl);

    // 3. Modal so sanh 2 ho so
    this.compareBackdropEl = document.createElement("div");
    this.compareBackdropEl.className = "atlas-modal-backdrop";
    this.compareBackdropEl.hidden = true;

    const modalBox = document.createElement("div");
    modalBox.className = "atlas-modal atlas-glass";
    modalBox.setAttribute("role", "dialog");
    modalBox.setAttribute("aria-modal", "true");

    const modalHeader = document.createElement("div");
    modalHeader.className = "atlas-modal__header";
    this.compareTitleEl = document.createElement("h2");
    this.compareTitleEl.className = "atlas-modal__title";
    this.compareTitleEl.textContent = "So sánh hai hồ sơ GitHub";

    const modalCloseBtn = document.createElement("button");
    modalCloseBtn.type = "button";
    modalCloseBtn.className = "atlas-btn";
    modalCloseBtn.textContent = "Đóng";
    modalCloseBtn.addEventListener("click", () => {
      this.hideComparison();
    });
    modalHeader.append(this.compareTitleEl, modalCloseBtn);

    this.compareBodyEl = document.createElement("div");
    this.compareBodyEl.className = "atlas-modal__body atlas-scroll";

    modalBox.append(modalHeader, this.compareBodyEl);
    this.compareBackdropEl.appendChild(modalBox);
    this.compareBackdropEl.addEventListener("click", (event) => {
      if (event.target === this.compareBackdropEl) {
        this.hideComparison();
      }
    });

    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !this.compareBackdropEl.hidden) {
        this.hideComparison();
      }
    });

    this.layer.appendChild(this.compareBackdropEl);
  }

  private syncTabButtons(): void {
    for (const [id, btn] of this.tabButtons) {
      btn.classList.toggle("is-active", id === this.activeTab);
    }
  }

  public openStarDrawer(node: ClusterNode, atlas: AtlasData): void {
    this.activeNode = node;
    this.activeAtlas = atlas;

    const cluster = atlas.clusters.find((c) => c.id === node.clusterId);
    const clusterText = node.isUncertain
      ? "Chưa rõ chòm sao"
      : cluster?.labelVi ?? `Chòm ${node.clusterId}`;

    this.drawerTitleEl.textContent = node.repoName;
    this.drawerSubtitleEl.textContent = `${node.typeLabelVi} · ${clusterText}`;

    this.drawerEl.classList.add("is-open");
    this.journalPanelEl.classList.add("is-shifted");
    this.renderDrawerBody();
  }

  public closeStarDrawer(): void {
    this.drawerEl.classList.remove("is-open");
    this.journalPanelEl.classList.remove("is-shifted");
  }

  private renderDrawerBody(): void {
    this.drawerBodyEl.replaceChildren();
    if (!this.activeNode || !this.activeAtlas) return;

    const node = this.activeNode;
    const atlas = this.activeAtlas;

    if (this.activeTab === "read") {
      this.renderReadTab(node, atlas);
    } else if (this.activeTab === "follow") {
      this.renderFollowTab(node, atlas);
    } else if (this.activeTab === "compare") {
      this.renderCompareTab(node, atlas);
    } else if (this.activeTab === "regroup") {
      this.renderRegroupTab(node, atlas);
    } else {
      this.renderJournalTab(node);
    }
  }

  private renderReadTab(node: ClusterNode, atlas: AtlasData): void {
    const cluster = atlas.clusters.find((c) => c.id === node.clusterId);

    // Thong tin chung va lien ket GitHub
    const overviewSection = document.createElement("div");
    overviewSection.className = "atlas-section";
    const overviewLabel = document.createElement("div");
    overviewLabel.className = "atlas-section__label";
    overviewLabel.textContent = "Hồ sơ kho mã";

    const metaChips = document.createElement("div");
    metaChips.className = "atlas-chips";

    const langChip = document.createElement("span");
    langChip.className = "atlas-chip atlas-chip--cyan";
    langChip.textContent = `Ngôn ngữ: ${node.language ?? "Chưa xác định"}`;

    const dateChip = document.createElement("span");
    dateChip.className = "atlas-chip";
    dateChip.textContent = `Cập nhật: ${formatDateVi(node.pushedAt)}`;

    const readmeChip = document.createElement("span");
    readmeChip.className = "atlas-chip";
    readmeChip.textContent = node.hasReadme ? "Có README" : "Thiếu README";

    metaChips.append(langChip, dateChip, readmeChip);

    const ghLink = document.createElement("a");
    ghLink.className = "atlas-link";
    ghLink.href = node.htmlUrl;
    ghLink.target = "_blank";
    ghLink.rel = "noopener noreferrer";
    ghLink.textContent = `Mở ${node.repoName} trên GitHub ↗`;

    overviewSection.append(overviewLabel, metaChips, ghLink);
    this.drawerBodyEl.appendChild(overviewSection);

    // Loai repo va bang chung phan loai
    const typeSection = document.createElement("div");
    typeSection.className = "atlas-section";
    const typeLabel = document.createElement("div");
    typeLabel.className = "atlas-section__label";
    typeLabel.textContent = "Loại kho mã & bằng chứng";

    const typeSummary = document.createElement("div");
    typeSummary.className = "atlas-chips";
    const typeChip = document.createElement("span");
    typeChip.className = "atlas-chip atlas-chip--gold";
    typeChip.textContent = `${node.typeLabelVi} (${Math.round(node.typeConfidence * 100)}%)`;
    typeSummary.appendChild(typeChip);

    const evidenceList = document.createElement("ul");
    evidenceList.className = "atlas-evidence-list";
    if (node.typeEvidence.length > 0) {
      for (const ev of node.typeEvidence) {
        const li = document.createElement("li");
        li.textContent = ev;
        evidenceList.appendChild(li);
      }
    } else {
      const li = document.createElement("li");
      li.textContent = "Chưa đủ tín hiệu rõ ràng trong tệp kê khai hoặc README.";
      evidenceList.appendChild(li);
    }

    typeSection.append(typeLabel, typeSummary, evidenceList);
    this.drawerBodyEl.appendChild(typeSection);

    // Chom sao ngu nghia
    const clusterSection = document.createElement("div");
    clusterSection.className = "atlas-section";
    const clusterLabel = document.createElement("div");
    clusterLabel.className = "atlas-section__label";
    clusterLabel.textContent = "Chòm sao ngữ nghĩa";

    const clusterInfo = document.createElement("div");
    clusterInfo.className = "atlas-chips";
    const clusterBadge = document.createElement("span");
    clusterBadge.className = "atlas-chip atlas-chip--cyan";
    if (node.isUncertain || !cluster) {
      clusterBadge.textContent = "Chưa rõ chòm sao (thiếu bằng chứng văn bản)";
    } else {
      clusterBadge.textContent = `${cluster.labelVi} · độ tin cậy ${Math.round(cluster.confidence * 100)}%`;
    }
    clusterInfo.appendChild(clusterBadge);
    clusterSection.append(clusterLabel, clusterInfo);
    this.drawerBodyEl.appendChild(clusterSection);

    // Tu khoa dac trung
    const termsSection = document.createElement("div");
    termsSection.className = "atlas-section";
    const termsLabel = document.createElement("div");
    termsLabel.className = "atlas-section__label";
    termsLabel.textContent = "Từ khóa nổi bật";

    const termsChips = document.createElement("div");
    termsChips.className = "atlas-chips";
    if (node.topTerms.length > 0) {
      for (const term of node.topTerms) {
        const chip = document.createElement("span");
        chip.className = "atlas-chip";
        chip.textContent = term;
        termsChips.appendChild(chip);
      }
    } else {
      const empty = document.createElement("span");
      empty.className = "atlas-hint-inline";
      empty.textContent = "Không có từ khóa trích xuất.";
      termsChips.appendChild(empty);
    }
    termsSection.append(termsLabel, termsChips);
    this.drawerBodyEl.appendChild(termsSection);

    // Thu vien phu thuoc
    const depsSection = document.createElement("div");
    depsSection.className = "atlas-section";
    const depsLabel = document.createElement("div");
    depsLabel.className = "atlas-section__label";
    depsLabel.textContent = "Phụ thuộc (Dependencies)";

    const depsChips = document.createElement("div");
    depsChips.className = "atlas-chips";
    if (node.dependencies.length > 0) {
      for (const dep of node.dependencies) {
        const chip = document.createElement("span");
        chip.className = "atlas-chip atlas-mono";
        chip.textContent = dep;
        depsChips.appendChild(chip);
      }
    } else {
      const empty = document.createElement("span");
      empty.className = "atlas-hint-inline";
      empty.textContent = "Chưa phát hiện gói phụ thuộc từ manifest.";
      depsChips.appendChild(empty);
    }
    depsSection.append(depsLabel, depsChips);
    this.drawerBodyEl.appendChild(depsSection);
  }

  private computeTopRelatedRepos(node: ClusterNode, atlas: AtlasData): RelatedRepoInfo[] {
    const idx = atlas.nodes.findIndex((n) => n.repoName === node.repoName);
    const depMap = new Map<string, { sharedDeps: string[]; jaccard: number }>();

    for (const edge of atlas.dependencyEdges) {
      if (edge.source === node.repoName) {
        depMap.set(edge.target, { sharedDeps: edge.sharedDeps, jaccard: edge.jaccard });
      } else if (edge.target === node.repoName) {
        depMap.set(edge.source, { sharedDeps: edge.sharedDeps, jaccard: edge.jaccard });
      }
    }

    const candidates: RelatedRepoInfo[] = [];
    for (let j = 0; j < atlas.nodes.length; j += 1) {
      if (j === idx) continue;
      const other = atlas.nodes[j];
      const sim = idx >= 0 ? (atlas.similarityMatrix[idx]?.[j] ?? 0) : 0;
      const depInfo = depMap.get(other.repoName);
      const jaccard = depInfo?.jaccard ?? 0;
      const score = sim + jaccard * 0.35;

      candidates.push({
        repoName: other.repoName,
        similarity: sim,
        sharedDeps: depInfo?.sharedDeps ?? [],
        score
      });
    }

    return candidates
      .sort((a, b) => b.score - a.score)
      .filter((item) => item.score > 0 || item.sharedDeps.length > 0)
      .slice(0, 5);
  }

  private renderFollowTab(node: ClusterNode, atlas: AtlasData): void {
    const related = this.computeTopRelatedRepos(node, atlas);

    const headerSection = document.createElement("div");
    headerSection.className = "atlas-section";
    const label = document.createElement("div");
    label.className = "atlas-section__label";
    label.textContent = "5 repo liên quan gần nhất";
    const desc = document.createElement("div");
    desc.className = "atlas-hint-inline";
    desc.textContent = "Dựa trên ma trận tương đồng ngữ nghĩa và cạnh phụ thuộc chung.";
    headerSection.append(label, desc);

    if (related.length > 0) {
      const followAllBtn = document.createElement("button");
      followAllBtn.type = "button";
      followAllBtn.className = "atlas-btn atlas-btn--primary";
      followAllBtn.textContent = `Chiếu tia tới cả ${related.length} repo`;
      followAllBtn.addEventListener("click", () => {
        this.callbacks.onFollowRepo(
          node.repoName,
          related.map((r) => r.repoName)
        );
      });
      headerSection.appendChild(followAllBtn);
    }

    this.drawerBodyEl.appendChild(headerSection);

    if (related.length === 0) {
      const empty = document.createElement("p");
      empty.className = "atlas-hint-inline";
      empty.textContent = "Chưa tìm thấy repo liên quan có độ tương đồng đủ lớn.";
      this.drawerBodyEl.appendChild(empty);
      return;
    }

    for (const item of related) {
      const card = document.createElement("div");
      card.className = "atlas-related-card";

      const topRow = document.createElement("div");
      topRow.className = "atlas-related-card__top";

      const nameEl = document.createElement("strong");
      nameEl.textContent = item.repoName;

      const pctEl = document.createElement("span");
      pctEl.className = "atlas-chip atlas-chip--cyan atlas-mono";
      pctEl.textContent = `${Math.round(item.similarity * 100)}% gần`;

      topRow.append(nameEl, pctEl);
      card.appendChild(topRow);

      if (item.sharedDeps.length > 0) {
        const depsRow = document.createElement("div");
        depsRow.className = "atlas-hint-inline";
        depsRow.textContent = `Chung gói: ${item.sharedDeps.slice(0, 4).join(", ")}`;
        card.appendChild(depsRow);
      }

      const btnRow = document.createElement("div");
      btnRow.className = "atlas-field-row";

      const followBtn = document.createElement("button");
      followBtn.type = "button";
      followBtn.className = "atlas-btn atlas-btn--gold";
      followBtn.textContent = `Lần theo ${item.repoName}`;
      followBtn.addEventListener("click", () => {
        this.callbacks.onFollowRepo(node.repoName, [item.repoName]);
      });

      btnRow.appendChild(followBtn);
      card.appendChild(btnRow);
      this.drawerBodyEl.appendChild(card);
    }
  }

  private renderCompareTab(node: ClusterNode, atlas: AtlasData): void {
    const controlsSection = document.createElement("div");
    controlsSection.className = "atlas-section";
    const label = document.createElement("div");
    label.className = "atlas-section__label";
    label.textContent = "Chọn hai sao để đối chiếu";

    const btnRow = document.createElement("div");
    btnRow.className = "atlas-field-row";

    const setABtn = document.createElement("button");
    setABtn.type = "button";
    setABtn.className = "atlas-btn atlas-btn--primary";
    setABtn.textContent = "Đặt làm A";
    setABtn.addEventListener("click", () => {
      this.compareSlotA = node.repoName;
      this.renderDrawerBody();
    });

    const setBBtn = document.createElement("button");
    setBBtn.type = "button";
    setBBtn.className = "atlas-btn atlas-btn--gold";
    setBBtn.textContent = "Đặt làm B";
    setBBtn.addEventListener("click", () => {
      this.compareSlotB = node.repoName;
      this.renderDrawerBody();
    });

    btnRow.append(setABtn, setBBtn);
    controlsSection.append(label, btnRow);
    this.drawerBodyEl.appendChild(controlsSection);

    const nodeA = atlas.nodes.find((n) => n.repoName === this.compareSlotA) ?? null;
    const nodeB = atlas.nodes.find((n) => n.repoName === this.compareSlotB) ?? null;

    const slotsGrid = document.createElement("div");
    slotsGrid.className = "atlas-compare-grid";

    const slotACard = document.createElement("div");
    slotACard.className = "atlas-compare-slot";
    const slotATitle = document.createElement("div");
    slotATitle.className = "atlas-section__label";
    slotATitle.textContent = "Repo A";
    const slotAName = document.createElement("strong");
    slotAName.textContent = nodeA ? nodeA.repoName : "Chưa chọn";
    const slotAMeta = document.createElement("span");
    slotAMeta.className = "atlas-hint-inline";
    slotAMeta.textContent = nodeA ? `${nodeA.typeLabelVi} · ${nodeA.language ?? "Không rõ"}` : "Bấm Đặt làm A";
    slotACard.append(slotATitle, slotAName, slotAMeta);

    const slotBCard = document.createElement("div");
    slotBCard.className = "atlas-compare-slot";
    const slotBTitle = document.createElement("div");
    slotBTitle.className = "atlas-section__label";
    slotBTitle.textContent = "Repo B";
    const slotBName = document.createElement("strong");
    slotBName.textContent = nodeB ? nodeB.repoName : "Chưa chọn";
    const slotBMeta = document.createElement("span");
    slotBMeta.className = "atlas-hint-inline";
    slotBMeta.textContent = nodeB ? `${nodeB.typeLabelVi} · ${nodeB.language ?? "Không rõ"}` : "Bấm Đặt làm B";
    slotBCard.append(slotBTitle, slotBName, slotBMeta);

    slotsGrid.append(slotACard, slotBCard);
    this.drawerBodyEl.appendChild(slotsGrid);

    if (!nodeA || !nodeB) {
      const tip = document.createElement("p");
      tip.className = "atlas-hint-inline";
      tip.textContent = "Chọn đủ Repo A và Repo B từ các ngôi sao trên bầu trời để xem mức độ giống nhau.";
      this.drawerBodyEl.appendChild(tip);
      return;
    }

    const idxA = atlas.nodes.findIndex((n) => n.repoName === nodeA.repoName);
    const idxB = atlas.nodes.findIndex((n) => n.repoName === nodeB.repoName);
    const similarity = idxA >= 0 && idxB >= 0 ? (atlas.similarityMatrix[idxA]?.[idxB] ?? 0) : 0;
    const simPercent = Math.round(similarity * 100);

    const sharedTerms = intersectStrings(nodeA.topTerms, nodeB.topTerms);
    const sharedDeps = intersectStrings(nodeA.dependencies, nodeB.dependencies);

    const scoreSection = document.createElement("div");
    scoreSection.className = "atlas-section";
    const scoreHead = document.createElement("div");
    scoreHead.className = "atlas-related-card__top";
    const scoreLabel = document.createElement("span");
    scoreLabel.className = "atlas-section__label";
    scoreLabel.textContent = "Độ tương đồng ngữ nghĩa";
    const scoreValue = document.createElement("span");
    scoreValue.className = "atlas-chip atlas-chip--gold atlas-mono";
    scoreValue.textContent = `${simPercent}%`;
    scoreHead.append(scoreLabel, scoreValue);

    const meter = document.createElement("div");
    meter.className = "atlas-meter";
    const fill = document.createElement("div");
    fill.className = "atlas-meter__fill";
    fill.style.width = `${Math.max(4, Math.min(100, simPercent))}%`;
    meter.appendChild(fill);
    scoreSection.append(scoreHead, meter);
    this.drawerBodyEl.appendChild(scoreSection);

    const termsSection = document.createElement("div");
    termsSection.className = "atlas-section";
    const termsLabel = document.createElement("div");
    termsLabel.className = "atlas-section__label";
    termsLabel.textContent = `Từ khóa chung (${sharedTerms.length})`;
    const termsWrap = document.createElement("div");
    termsWrap.className = "atlas-chips";
    if (sharedTerms.length > 0) {
      for (const term of sharedTerms) {
        const chip = document.createElement("span");
        chip.className = "atlas-chip atlas-chip--cyan";
        chip.textContent = term;
        termsWrap.appendChild(chip);
      }
    } else {
      const empty = document.createElement("span");
      empty.className = "atlas-hint-inline";
      empty.textContent = "Không có từ khóa chung nổi bật.";
      termsWrap.appendChild(empty);
    }
    termsSection.append(termsLabel, termsWrap);
    this.drawerBodyEl.appendChild(termsSection);

    const depsSection = document.createElement("div");
    depsSection.className = "atlas-section";
    const depsLabel = document.createElement("div");
    depsLabel.className = "atlas-section__label";
    depsLabel.textContent = `Gói phụ thuộc chung (${sharedDeps.length})`;
    const depsWrap = document.createElement("div");
    depsWrap.className = "atlas-chips";
    if (sharedDeps.length > 0) {
      for (const dep of sharedDeps) {
        const chip = document.createElement("span");
        chip.className = "atlas-chip atlas-mono";
        chip.textContent = dep;
        depsWrap.appendChild(chip);
      }
    } else {
      const empty = document.createElement("span");
      empty.className = "atlas-hint-inline";
      empty.textContent = "Không có gói phụ thuộc chung.";
      depsWrap.appendChild(empty);
    }
    depsSection.append(depsLabel, depsWrap);
    this.drawerBodyEl.appendChild(depsSection);
  }

  private renderRegroupTab(node: ClusterNode, atlas: AtlasData): void {
    // Phan 1: Di chuyen repo sang chom sao khac
    const moveSection = document.createElement("div");
    moveSection.className = "atlas-section";
    const moveLabel = document.createElement("div");
    moveLabel.className = "atlas-section__label";
    moveLabel.textContent = "Chuyển repo sang chòm sao khác";

    const clusterSelect = document.createElement("select");
    clusterSelect.className = "atlas-select";
    for (const cluster of atlas.clusters) {
      const opt = document.createElement("option");
      opt.value = String(cluster.id);
      opt.textContent = cluster.isUncertain
        ? `${cluster.labelVi} (Chưa rõ)`
        : `${cluster.labelVi} (${cluster.repoNames.length} repo)`;
      if (cluster.id === node.clusterId) {
        opt.selected = true;
      }
      clusterSelect.appendChild(opt);
    }

    const moveBtn = document.createElement("button");
    moveBtn.type = "button";
    moveBtn.className = "atlas-btn atlas-btn--primary";
    moveBtn.textContent = "Chuyển chòm";
    moveBtn.addEventListener("click", () => {
      const targetId = Number(clusterSelect.value);
      if (Number.isFinite(targetId)) {
        this.callbacks.onMoveRepo(node.repoName, targetId);
      }
    });

    const moveRow = document.createElement("div");
    moveRow.className = "atlas-field-row";
    moveRow.append(clusterSelect, moveBtn);
    moveSection.append(moveLabel, moveRow);
    this.drawerBodyEl.appendChild(moveSection);

    // Phan 2: Doi ten chom sao hien tai
    const currentCluster = atlas.clusters.find((c) => c.id === node.clusterId);
    const renameSection = document.createElement("div");
    renameSection.className = "atlas-section";
    const renameLabel = document.createElement("div");
    renameLabel.className = "atlas-section__label";
    renameLabel.textContent = "Đổi tên chòm sao hiện tại";

    const renameInput = document.createElement("input");
    renameInput.type = "text";
    renameInput.className = "atlas-input";
    renameInput.value = currentCluster?.labelVi ?? "";
    renameInput.placeholder = "Nhập tên mới cho chòm sao...";

    const renameBtn = document.createElement("button");
    renameBtn.type = "button";
    renameBtn.className = "atlas-btn atlas-btn--gold";
    renameBtn.textContent = "Lưu tên";
    renameBtn.disabled = !currentCluster;
    renameBtn.addEventListener("click", () => {
      const nextName = renameInput.value.trim();
      if (!currentCluster || !nextName) return;
      this.callbacks.onRenameCluster(currentCluster.id, nextName);
    });

    const renameRow = document.createElement("div");
    renameRow.className = "atlas-field-row";
    renameRow.append(renameInput, renameBtn);
    renameSection.append(renameLabel, renameRow);
    this.drawerBodyEl.appendChild(renameSection);
  }

  private renderJournalTab(node: ClusterNode): void {
    const section = document.createElement("div");
    section.className = "atlas-section";

    const titleLabel = document.createElement("div");
    titleLabel.className = "atlas-section__label";
    titleLabel.textContent = "Tiêu đề ghi chú";

    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "atlas-input";
    titleInput.value = `Ghi chú về ${node.repoName}`;

    const noteLabel = document.createElement("div");
    noteLabel.className = "atlas-section__label";
    noteLabel.textContent = "Nội dung quan sát";

    const noteInput = document.createElement("textarea");
    noteInput.className = "atlas-textarea";
    noteInput.placeholder = "Ghi lại điều đáng chú ý, bằng chứng hoặc giả thuyết về kho mã này...";

    const statusMsg = document.createElement("div");
    statusMsg.className = "atlas-hint-inline";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "atlas-btn atlas-btn--gold";
    saveBtn.textContent = "Ghi vào sổ tay";
    saveBtn.addEventListener("click", () => {
      const title = titleInput.value.trim() || `Ghi chú về ${node.repoName}`;
      const note = noteInput.value.trim();
      if (!note) {
        statusMsg.textContent = "Hãy nhập nội dung trước khi lưu vào sổ tay.";
        return;
      }
      this.callbacks.onAddJournal({
        title,
        note,
        relatedRepos: [node.repoName]
      });
      noteInput.value = "";
      statusMsg.textContent = "Đã ghi vào sổ tay.";
    });

    section.append(titleLabel, titleInput, noteLabel, noteInput, saveBtn, statusMsg);
    this.drawerBodyEl.appendChild(section);
  }

  public updateMissionsAndJournal(
    atlas: AtlasData,
    completedIds: string[],
    journal: JournalEntry[]
  ): void {
    const missions = buildMissionsFromAtlas(atlas);
    const completedSet = new Set(completedIds);
    const doneCount = missions.filter((m) => completedSet.has(m.id)).length;
    this.journalHeaderBadgeEl.textContent = `${doneCount}/${missions.length} · ${journal.length} ghi chú`;

    this.journalBodyEl.replaceChildren();

    // Muc nhiem vu
    const missionsSection = document.createElement("div");
    missionsSection.className = "atlas-section";
    const missionsLabel = document.createElement("div");
    missionsLabel.className = "atlas-section__label";
    missionsLabel.textContent = "Nhiệm vụ quan sát bầu trời";
    missionsSection.appendChild(missionsLabel);

    for (const mission of missions) {
      const isDone = completedSet.has(mission.id);
      const card = document.createElement("div");
      card.className = "atlas-mission-item";

      const head = document.createElement("div");
      head.className = "atlas-mission-item__head";

      const title = document.createElement("strong");
      title.textContent = mission.missionTitle;

      const badge = document.createElement("span");
      badge.className = isDone ? "atlas-pill atlas-badge-done" : "atlas-pill";
      badge.textContent = isDone ? "Đã xong" : "Chưa xong";

      head.append(title, badge);
      card.appendChild(head);

      const desc = document.createElement("div");
      desc.className = "atlas-hint-inline";
      desc.textContent = mission.detailText;
      card.appendChild(desc);

      const actionRow = document.createElement("div");
      actionRow.className = "atlas-field-row";

      if (mission.targetRepo) {
        const goBtn = document.createElement("button");
        goBtn.type = "button";
        goBtn.className = "atlas-btn atlas-btn--primary";
        goBtn.textContent = "Đi tới";
        goBtn.addEventListener("click", () => {
          if (mission.targetRepo) {
            this.callbacks.onFocusRepo(mission.targetRepo);
          }
          this.callbacks.onCompleteMission(mission.id);
        });
        actionRow.appendChild(goBtn);
      } else {
        const doneBtn = document.createElement("button");
        doneBtn.type = "button";
        doneBtn.className = "atlas-btn";
        doneBtn.textContent = isDone ? "Đã hoàn thành" : "Đánh dấu xong";
        doneBtn.disabled = isDone;
        doneBtn.addEventListener("click", () => {
          this.callbacks.onCompleteMission(mission.id);
        });
        actionRow.appendChild(doneBtn);
      }

      card.appendChild(actionRow);
      missionsSection.appendChild(card);
    }

    this.journalBodyEl.appendChild(missionsSection);

    // Muc so tay da luu
    const journalSection = document.createElement("div");
    journalSection.className = "atlas-section";
    const journalLabel = document.createElement("div");
    journalLabel.className = "atlas-section__label";
    journalLabel.textContent = `Sổ tay đã lưu (${journal.length})`;
    journalSection.appendChild(journalLabel);

    if (journal.length === 0) {
      const empty = document.createElement("div");
      empty.className = "atlas-hint-inline";
      empty.textContent = "Chưa có ghi chú nào. Mở một ngôi sao rồi chọn tab Ghi sổ.";
      journalSection.appendChild(empty);
    } else {
      for (const entry of journal) {
        const item = document.createElement("div");
        item.className = "atlas-journal-item";

        const head = document.createElement("div");
        head.className = "atlas-journal-item__head";

        const titleWrap = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = entry.title;
        const dateMeta = document.createElement("div");
        dateMeta.className = "atlas-hint-inline";
        dateMeta.textContent = formatDateVi(entry.createdAt);
        titleWrap.append(title, dateMeta);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "atlas-btn atlas-btn--danger";
        delBtn.textContent = "Xóa";
        delBtn.addEventListener("click", () => {
          this.callbacks.onRemoveJournal(entry.id);
        });

        head.append(titleWrap, delBtn);
        item.appendChild(head);

        const body = document.createElement("div");
        body.textContent = entry.note;
        item.appendChild(body);

        if (entry.relatedRepos.length > 0) {
          const reposWrap = document.createElement("div");
          reposWrap.className = "atlas-chips";
          for (const repo of entry.relatedRepos) {
            const chipBtn = document.createElement("button");
            chipBtn.type = "button";
            chipBtn.className = "atlas-btn";
            chipBtn.textContent = repo;
            chipBtn.addEventListener("click", () => {
              this.callbacks.onFocusRepo(repo);
            });
            reposWrap.appendChild(chipBtn);
          }
          item.appendChild(reposWrap);
        }

        journalSection.appendChild(item);
      }
    }

    this.journalBodyEl.appendChild(journalSection);
  }

  public showComparison(comparison: ProfileComparison): void {
    this.compareTitleEl.textContent = `So sánh: ${comparison.userA} ↔ ${comparison.userB}`;
    this.compareBodyEl.replaceChildren();

    const summaryEl = document.createElement("p");
    summaryEl.className = "atlas-summary-text";
    summaryEl.textContent = comparison.summaryVi;
    this.compareBodyEl.appendChild(summaryEl);

    // Bang cac chom sao giao nhau
    const sharedSection = document.createElement("div");
    sharedSection.className = "atlas-section";
    const sharedLabel = document.createElement("div");
    sharedLabel.className = "atlas-section__label";
    sharedLabel.textContent = `Chòm sao tương đồng (${comparison.sharedMatches.length})`;
    sharedSection.appendChild(sharedLabel);

    if (comparison.sharedMatches.length === 0) {
      const empty = document.createElement("p");
      empty.className = "atlas-hint-inline";
      empty.textContent = "Hai hồ sơ không có cặp chòm sao nào giao nhau rõ rệt theo từ khóa.";
      sharedSection.appendChild(empty);
    } else {
      const tableWrap = document.createElement("div");
      tableWrap.className = "atlas-table-wrap";
      const table = document.createElement("table");
      table.className = "atlas-table";

      const thead = document.createElement("thead");
      const headRow = document.createElement("tr");
      const headers = [
        `Chòm của ${comparison.userA}`,
        `Chòm của ${comparison.userB}`,
        "Từ khóa chung",
        "Độ tương đồng"
      ];
      for (const h of headers) {
        const th = document.createElement("th");
        th.textContent = h;
        headRow.appendChild(th);
      }
      thead.appendChild(headRow);

      const tbody = document.createElement("tbody");
      for (const match of comparison.sharedMatches) {
        const tr = document.createElement("tr");

        const tdA = document.createElement("td");
        tdA.textContent = match.clusterALabel;

        const tdB = document.createElement("td");
        tdB.textContent = match.clusterBLabel;

        const tdKw = document.createElement("td");
        const kwWrap = document.createElement("div");
        kwWrap.className = "atlas-chips";
        for (const kw of match.sharedKeywords) {
          const chip = document.createElement("span");
          chip.className = "atlas-chip atlas-chip--cyan";
          chip.textContent = kw;
          kwWrap.appendChild(chip);
        }
        tdKw.appendChild(kwWrap);

        const tdSim = document.createElement("td");
        tdSim.className = "atlas-mono";
        tdSim.textContent = `${Math.round(match.similarity * 100)}%`;

        tr.append(tdA, tdB, tdKw, tdSim);
        tbody.appendChild(tr);
      }

      table.append(thead, tbody);
      tableWrap.appendChild(table);
      sharedSection.appendChild(tableWrap);
    }
    this.compareBodyEl.appendChild(sharedSection);

    // Cac chom sao rieng biet cua userA va userB
    const uniqueGrid = document.createElement("div");
    uniqueGrid.className = "atlas-unique-grid";

    uniqueGrid.append(
      this.renderUniqueColumn(`Chòm riêng của ${comparison.userA}`, comparison.uniqueToA),
      this.renderUniqueColumn(`Chòm riêng của ${comparison.userB}`, comparison.uniqueToB)
    );
    this.compareBodyEl.appendChild(uniqueGrid);

    this.compareBackdropEl.hidden = false;
  }

  private renderUniqueColumn(title: string, clusters: ProfileComparison["uniqueToA"]): HTMLElement {
    const box = document.createElement("div");
    box.className = "atlas-section";

    const label = document.createElement("div");
    label.className = "atlas-section__label";
    label.textContent = `${title} (${clusters.length})`;
    box.appendChild(label);

    if (clusters.length === 0) {
      const empty = document.createElement("div");
      empty.className = "atlas-hint-inline";
      empty.textContent = "Không có chòm sao riêng biệt.";
      box.appendChild(empty);
      return box;
    }

    for (const c of clusters) {
      const card = document.createElement("div");
      card.className = "atlas-related-card";

      const top = document.createElement("div");
      top.className = "atlas-related-card__top";
      const name = document.createElement("strong");
      name.textContent = c.labelVi;
      const count = document.createElement("span");
      count.className = "atlas-pill atlas-mono";
      count.textContent = `${c.repoNames.length} repo`;
      top.append(name, count);

      const kw = document.createElement("div");
      kw.className = "atlas-hint-inline";
      kw.textContent = c.keywords.slice(0, 5).join(", ");

      card.append(top, kw);
      box.appendChild(card);
    }

    return box;
  }

  public hideComparison(): void {
    this.compareBackdropEl.hidden = true;
  }
}
