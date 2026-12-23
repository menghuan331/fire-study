// 私有节文件只给真题位置。题干、选项、答案和解析使用公开题库。
// 右侧默认为「三层防绝望依据卡」（先抽命中行 + 同表其余行默认折叠 + 按需切扫描原书局部放大）。
function escapeText(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function normText(value) {
  return String(value ?? "").replace(/\s+/g, "").replace(/[，。；：、（）()【】《》“”"'`]/g, "").toLowerCase();
}

function questionHtml(q) {
  const options = Object.entries(q.options).map(([key, text]) =>
    `<button type="button" data-choice="${escapeText(key)}"><span class="sec-opt-key">${escapeText(key)}</span><span class="sec-opt-text">${escapeText(text)}</span></button>`).join("");
  const explanation = q.explanation != null ? escapeText(q.explanation) : escapeText(q.why)
    .replace(/&lt;br\s*\/?&gt;/gi, "<br>").replace(/&lt;(\/?b)&gt;/gi, "<$1>");
  const multi = q.type ? q.type !== "单选" : q.answer.length > 1;
  return `<section class="sec-question" data-question="${escapeText(q.id)}">
    <div class="sec-q-head"><small>${escapeText(q.label)}</small><span class="sec-q-badge" hidden></span></div>
    <p class="sec-q-stem">${escapeText(q.stem)}</p><div class="sec-options">${options}</div>
    ${multi ? '<button type="button" data-submit disabled>提交答案</button>' : ""}
    <div class="sec-result" hidden><strong></strong><p>${explanation}</p>
      ${q.blocks.length ? '<button type="button" data-source>看命中依据</button>' : ""}</div></section>`;
}

function pagesHtml(pages) {
  return pages.map(page => {
    const regions = page.regions.map(r => `<div class="sec-region" data-region="${escapeText(r.id)}"
      data-block="${r.block}" style="top:${r.top}%;height:${r.bottom - r.top}%"></div>`).join("");
    return `<section class="sec-page" data-page="${page.page}"><div class="sec-meta">${escapeText(page.label)}
      <button type="button" data-ask-page>问这一页</button></div>
      <div class="sec-paper"><img alt="${escapeText(page.label)}">${regions}</div>
      <button type="button" data-retry hidden>重新加载此页</button></section>`;
  }).join("");
}

function parseHtmlTable(md) {
  const m = String(md || "").match(/<table\b[\s\S]*?<\/table>/i);
  if (!m) return null;
  const doc = new DOMParser().parseFromString(m[0], "text/html");
  const trs = [...doc.querySelectorAll("tr")];
  if (!trs.length) return null;
  const matrix = [];
  const pending = new Map();
  let maxCols = 0;
  trs.forEach((tr, r) => {
    const cells = [];
    let c = 0;
    for (const td of tr.querySelectorAll("td, th")) {
      while (pending.has(`${r}:${c}`)) {
        cells.push(pending.get(`${r}:${c}`));
        pending.delete(`${r}:${c}`);
        c += 1;
      }
      const rs = Math.max(1, Number(td.getAttribute("rowspan")) || 1);
      const cs = Math.max(1, Number(td.getAttribute("colspan")) || 1);
      const clone = td.cloneNode(true);
      clone.querySelectorAll("br").forEach(br => br.replaceWith("\n"));
      const txt = clone.textContent.replace(/[ \t\r]+/g, " ").replace(/\n+/g, "\n").trim();
      for (let dc = 0; dc < cs; dc += 1) {
        const val = dc === 0 ? txt : "";
        cells.push(val);
        for (let dr = 1; dr < rs; dr += 1) {
          pending.set(`${r + dr}:${c + dc}`, val);
        }
      }
      c += cs;
    }
    while (pending.has(`${r}:${c}`)) {
      cells.push(pending.get(`${r}:${c}`));
      pending.delete(`${r}:${c}`);
      c += 1;
    }
    maxCols = Math.max(maxCols, cells.length);
    matrix.push(cells);
  });
  if (matrix.length < 2) return null;
  const headers = matrix[0].map(h => h.replace(/\n/g, " ").trim());
  const titleMatch = String(md).match(/\*\*([^*]+表[^*]*)\*\*/);
  const tableTitle = titleMatch ? titleMatch[1].trim() : "";
  const bodyRows = matrix.slice(1).map(r => r.concat(Array(Math.max(0, maxCols - r.length)).fill("")));
  // 识别多级 colspan 表头的前导层级列（如「项目」跨 3 列：敷设 › 管线敷设 › 防护措施）
  let labelEnd = 0;
  while (labelEnd + 1 < maxCols - 1 && !headers[labelEnd + 1]) labelEnd += 1;
  if (labelEnd === 0) {
    const distinctCol0 = new Set(bodyRows.map(r => r[0]).filter(Boolean)).size;
    if (distinctCol0 === 1 && maxCols >= 3 && new Set(bodyRows.map(r => r[1]).filter(Boolean)).size > 1) {
      labelEnd = 1;
    }
  }
  const keyCol = labelEnd;
  const groups = [];
  const byKey = new Map();
  for (const r of bodyRows) {
    const parts = [];
    for (let i = 0; i <= keyCol; i += 1) {
      const val = String(r[i] || "").replace(/\n/g, " ").trim();
      if (val && parts[parts.length - 1] !== val) parts.push(val);
    }
    const key = parts.join(" › ") || "条目";
    if (!byKey.has(key)) {
      const g = { title: key, leaf: parts[parts.length - 1] || key, parent: parts[0] || "", rows: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    byKey.get(key).rows.push(r);
  }
  return { tableTitle, headers, keyCol, groups, rawTableHtml: m[0] };
}

function hasLeadingMarker(text) {
  return /^\s*(?:\d+[\.、）\)]|（\d+）|[①-⑩])/.test(String(text || ""));
}

function listStyleFor(md) {
  const s = String(md || "").replace(/^\s*\*\*/, "").trim();
  if (/^（\d+）/.test(s)) return "cn-paren";
  if (/^\d+）/.test(s)) return "paren";
  if (/^[①-⑩]/.test(s)) return "circle";
  if (/^\d+[\.、](?!\d)/.test(s)) return "dot";
  return "";
}

function stripMdBold(md) {
  return String(md || "").replace(/\*\*([^*]+)\*\*/g, "$1").trim();
}

function collectContiguousList(blocks, blockId) {
  if (!Array.isArray(blocks) || blockId == null) return null;
  const idx = blocks.findIndex(b => Number(b.id) === Number(blockId));
  if (idx < 0) return null;
  const cur = blocks[idx];
  const curPlain = stripMdBold(cur.md);
  let style = cur.kind === "para" ? listStyleFor(curPlain) : "";
  let start = idx;
  let end = idx;
  let leadIn = "";
  let leadIdx = -1;

  if (style) {
    while (start > 0 && blocks[start - 1].kind === "para" && listStyleFor(stripMdBold(blocks[start - 1].md)) === style && (end - start + 1) < 12) {
      start -= 1;
    }
    while (end + 1 < blocks.length && blocks[end + 1].kind === "para" && listStyleFor(stripMdBold(blocks[end + 1].md)) === style && (end - start + 1) < 12) {
      end += 1;
    }
    leadIdx = start - 1;
  } else if (cur.kind === "para" && /[：:]\s*$/.test(curPlain) && idx + 1 < blocks.length && blocks[idx + 1].kind === "para") {
    style = listStyleFor(stripMdBold(blocks[idx + 1].md));
    if (style) {
      leadIn = curPlain;
      start = idx + 1;
      end = idx + 1;
      while (end + 1 < blocks.length && blocks[end + 1].kind === "para" && listStyleFor(stripMdBold(blocks[end + 1].md)) === style && (end - start + 1) < 12) {
        end += 1;
      }
      leadIdx = idx - 1;
    }
  }

  if (!style || end - start + 1 < 2) return null;
  const items = blocks.slice(start, end + 1).map(b => ({ id: b.id, text: stripMdBold(b.md) }));
  const heads = [];
  for (let i = leadIdx, n = 0; i >= 0 && n < 2; i -= 1, n += 1) {
    const b = blocks[i];
    const p = stripMdBold(b.md);
    if (!p || p.startsWith("#")) break;
    if (b.kind === "bold" || (b.kind === "para" && /[：:]\s*$/.test(p))) {
      heads.unshift(p.replace(/[。．]$/, ""));
    } else {
      break;
    }
  }
  if (leadIn) heads.push(leadIn);
  return { title: heads.join(" · "), items };
}

function splitClauses(text) {
  return String(text || "")
    .split(/\n+|(?=(?:^|[。；;！!\s])\d+[\.、](?!\d))/)
    .map(s => s.trim())
    .filter(Boolean);
}

function scoreGroupMatch(group, excerpt, regionName) {
  const hay = normText(group.rows.map(r => r.join(" ")).join(" "));
  const ex = normText(excerpt);
  let score = 0;
  if (regionName && normText(group.title).includes(normText(regionName))) score += 20;
  if (regionName && normText(regionName).includes(normText(group.title))) score += 20;
  if (ex) {
    const probe = ex.slice(0, 26);
    if (probe && hay.includes(probe)) score += 60;
    const mid = ex.slice(10, 36);
    if (mid && hay.includes(mid)) score += 30;
    // 字符二元组重叠兜底
    let hits = 0;
    for (let i = 0; i < Math.min(ex.length - 1, 60); i += 2) {
      if (hay.includes(ex.slice(i, i + 2))) hits += 1;
    }
    score += hits;
  }
  return score;
}

const filters = ["未做", "错题", "全部"];
const MODE_KEY = "study-section-mode";

class SectionPage extends HTMLElement {
  mount(data, model) {
    this.data = data;
    this.model = model;
    const exams = data.questions.map(({ id, blocks, page }) => {
      const q = model.question(id);
      const label = (q.id?.startsWith("W-") || q.provenance?.answer === "written")
        ? `补充自编题 · ${q.subject}`
        : (q.year ? `${q.year} 年真题 · ${q.subject}` : `练习题 · ${q.subject}`);
      return { ...q, blocks, page, label };
    });
    this.exams = exams;
    this.questions = new Map(exams.map(q => [q.id, q]));
    this.localChoices = new Map();
    let savedMode = "focus";
    try { savedMode = localStorage.getItem(MODE_KEY) || "focus"; } catch {}
    this.viewMode = (exams.length && savedMode === "list") ? "list" : "focus";
    this.evTab = "card";
    this.cropZoom = false;
    this.rawPaper = false;
    this.expandedSibling = "";
    this.activeEvQ = null;
    this.activeBlocks = [];
    this.activeFocusTitle = "";
    this.evSeq = 0;

    if (model.focusQid && exams.some(q => q.id === model.focusQid)) {
      this.focusId = model.focusQid;
      this.filter = model.latestTry(model.focusQid) ? "全部" : "未做";
    } else {
      this.filter = exams.some(q => !model.latestTry(q.id)) ? "未做" : "全部";
      const firstMatch = exams.find(q => this.filter === "全部" || !model.latestTry(q.id)) || exams[0];
      this.focusId = firstMatch ? firstMatch.id : "";
    }

    this.wide = matchMedia("(min-width:900px)");
    const nlm = model.notebooklm;
    const nlmHtml = nlm && nlm.url
      ? `<a class="sec-tool-link" href="${escapeText(nlm.url)}" target="_blank" rel="noopener">NotebookLM</a>`
      : "";
    this.innerHTML = `<header class="sec-head">
      <a href="#home">目录</a>
      <h1>${escapeText(model.unitTitle)} · ${escapeText(data.subject)} · ${escapeText(data.title)}</h1>
      <div class="sec-head-tools">
        ${exams.length ? `<div class="sec-seg" role="group" aria-label="做题模式">
          <button type="button" data-view-mode="focus">单题专注</button>
          <button type="button" data-view-mode="list">列表模式</button>
        </div>` : ""}
        ${nlmHtml}
        <button type="button" class="sec-tool-btn" data-copy-prompt hidden>复制难点</button>
        <span data-count></span>
        <button type="button" id="flow-menu-open">菜单</button>
      </div>
    </header>
    <div class="sec-layout">
      <article class="sec-article">
        ${exams.length ? `<div class="sec-toolbar">
          <div class="sec-filters">${filters.map(f => `<button type="button" data-filter="${f}"></button>`).join("")}</div>
          <div class="sec-q-pills" data-q-pills></div>
        </div>
        ${exams.map(questionHtml).join("")}` : "<p class=\"sec-empty\">这一节没出过真题。</p>"}
        <div class="sec-done-card" data-done-card hidden></div>
        <div class="sec-foot-nav">
          <button type="button" data-prev-q hidden>上一题</button>
          <button type="button" data-finish hidden></button>
          <button type="button" data-next-q hidden>下一题</button>
        </div>
      </article>
      <aside class="sec-side" aria-label="教材依据">
        <div class="sec-side-head">
          <div class="sec-seg" role="group" aria-label="依据视图">
            <button type="button" data-ev-tab="card">精炼依据卡</button>
            <button type="button" data-ev-tab="scan">扫描原书</button>
          </div>
          <div class="sec-scan-tools" data-scan-tools hidden>
            <button type="button" data-crop-toggle="crop">局部聚焦</button>
            <button type="button" data-crop-toggle="full">看整页</button>
            <button type="button" data-raw-paper aria-pressed="false">原图白底</button>
          </div>
          <button type="button" data-close>收回</button>
        </div>
        <div class="sec-ev-panel" data-ev-panel></div>
        <div class="sec-pages" hidden>${pagesHtml(data.pages)}</div>
        <div class="sec-ask" hidden><div class="sec-meta"><span></span><button type="button" data-ask-close>收起</button></div>
          <div class="sec-ask-slot"></div></div>
      </aside>
    </div>
    <div class="sec-bar"><button type="button" data-open>精炼依据</button></div>`;

    this.source = this.querySelector(".sec-pages");
    this.evPanel = this.querySelector("[data-ev-panel]");
    this.askBox = this.querySelector(".sec-ask");
    this.askButton = Object.assign(document.createElement("button"), { type: "button", textContent: "问这一段" });
    this.askButton.dataset.askRegion = "";
    this.pageNodes = [...this.source.querySelectorAll(".sec-page")];
    this.zoom = 1;
    this.bindZoom();
    this.observer = new IntersectionObserver(entries => {
      if (!(this.wide.matches || this.opened) || this.evTab !== "scan") return;
      for (const entry of entries) if (entry.isIntersecting) this.loadPage(entry.target);
    }, { root: this.source, rootMargin: "240px 0px" });
    this.handleResize = () => this.updatePanel();
    this.wide.addEventListener("change", this.handleResize);
    this.addEventListener("click", this.handleClick);
    this.updatePanel();

    // 初始展示当前题的精炼依据卡（不加载任何 .webp 扫描图）。
    const initQ = this.questions.get(this.focusId);
    if (initQ) this.showEvidenceFor(initQ, initQ.blocks);
    else this.renderEmptyEvidence();
  }

  disconnectedCallback() {
    this.observer?.disconnect();
    this.wide?.removeEventListener("change", this.handleResize);
  }

  updatePanel() {
    const visible = this.opened || this.wide.matches;
    this.querySelector(".sec-side").inert = !visible;
    this.classList.toggle("panel-open", !!this.opened);
    this.querySelector("[data-open]").setAttribute("aria-expanded", String(visible));
    this.evPanel.hidden = this.evTab !== "card";
    this.source.hidden = this.evTab !== "scan";
    this.querySelector("[data-scan-tools]").hidden = this.evTab !== "scan";
    for (const btn of this.querySelectorAll("[data-ev-tab]")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.evTab === this.evTab));
    }
    for (const btn of this.querySelectorAll("[data-crop-toggle]")) {
      const on = (btn.dataset.cropToggle === "crop") === this.cropZoom;
      btn.setAttribute("aria-pressed", String(on));
    }
    this.observer.disconnect();
    if (visible && this.evTab === "scan") {
      for (const page of this.pageNodes) {
        if (!page.querySelector("img").hasAttribute("src")) this.observer.observe(page);
      }
    }
  }

  renderEmptyEvidence() {
    this.evPanel.innerHTML = `<div class="sec-ev-empty">
      <p>作答后这里会自动弹出命中那一条依据；也可以直接切换到「扫描原书」翻看教材。</p>
      <button type="button" class="sec-ev-scan-link" data-ev-tab="scan">查看扫描原书</button>
    </div>`;
  }

  findPageForBlock(blockId) {
    if (blockId == null) return null;
    for (const p of this.data.pages) {
      const region = p.regions.find(r => Number(r.block) === Number(blockId));
      if (region) return { page: p, region };
    }
    return null;
  }

  async resolveBlockData(blockId, pageInfo) {
    if (blockId == null || !this.model.chunkForBlock) return null;
    const hit = this.model.chunkForBlock(blockId);
    if (hit) return { chunkId: hit.chunkId, block: hit.body.blocks.find(b => Number(b.id) === Number(blockId)), body: hit.body };
    const printed = pageInfo?.page?.printed;
    const candidates = this.data.chunks.filter(cid => {
      const meta = this.model.chunkMeta?.(cid);
      if (!meta || printed == null) return true;
      return meta.printedFrom <= printed && meta.printedTo >= printed;
    });
    for (const cid of candidates) {
      try {
        const body = await this.model.loadChunk(cid);
        const block = body?.blocks?.find(b => Number(b.id) === Number(blockId));
        if (block) return { chunkId: cid, block, body };
      } catch {}
    }
    return null;
  }

  renderEvidenceCard(q, blockId, pageInfo, resolved) {
    const verify = q?.verify || {};
    const extraMatch = blockId != null
      ? (verify.extra_anchors || []).find(ea => String(ea?.anchor || "").endsWith(`:b${blockId}`))
      : null;
    const excerpt = (extraMatch && extraMatch.excerpt) ? extraMatch.excerpt : (verify.excerpt || "");
    const pageLabel = pageInfo?.page?.label || (q?.page ? `第 ${q.page} 页` : "教材依据");
    const regionName = pageInfo?.region?.name || "";
    const scanBtn = pageInfo
      ? `<button type="button" class="sec-ev-scan-link" data-goto-scan="${pageInfo.page.page}">核对${escapeText(pageLabel)}扫描原图 →</button>`
      : `<button type="button" class="sec-ev-scan-link" data-ev-tab="scan">查看扫描原书 →</button>`;

    const block = resolved?.block;
    if (block?.md && /<table\b/i.test(block.md)) {
      const parsed = parseHtmlTable(block.md);
      if (parsed && parsed.groups.length) {
        let bestIdx = 0;
        let bestScore = -1;
        parsed.groups.forEach((g, idx) => {
          const s = scoreGroupMatch(g, excerpt, regionName);
          if (s > bestScore) { bestScore = s; bestIdx = idx; }
        });
        const focused = parsed.groups[bestIdx];
        const siblings = parsed.groups.filter((_, idx) => idx !== bestIdx);
        this.activeFocusTitle = focused.title || "";

        // 区分主要要求列 vs 次要操作/方法列（自动折叠）
        const reqCols = [];
        const extraCols = [];
        parsed.headers.forEach((h, i) => {
          if (i <= parsed.keyCol) return;
          if (/方法|器具|不合格|缺陷/.test(h)) extraCols.push({ i, h });
          else reqCols.push({ i, h });
        });
        if (!reqCols.length && parsed.headers.length > 1) {
          reqCols.push({ i: parsed.keyCol === 0 ? 1 : 0, h: parsed.headers[parsed.keyCol === 0 ? 1 : 0] || "要求" });
        }

        const clauses = [];
        const seenClauses = new Set();
        for (const row of focused.rows) {
          for (const col of reqCols) {
            for (const line of splitClauses(row[col.i])) {
              const nk = normText(line);
              if (line && !seenClauses.has(nk)) {
                seenClauses.add(nk);
                clauses.push(line);
              }
            }
          }
        }
        const exNorm = normText(excerpt);
        const clausesHtml = clauses.map((text, idx) => {
          const cNorm = normText(text);
          const isKey = exNorm && cNorm && (exNorm.includes(cNorm.slice(0, 14)) || cNorm.includes(exNorm.slice(0, 14)));
          const numHtml = hasLeadingMarker(text) ? "" : `<span class="sec-ev-num">${idx + 1}</span>`;
          return `<div class="sec-ev-clause${isKey ? " is-key" : ""}">
            ${numHtml}
            <div class="sec-ev-text">${isKey ? '<span class="sec-ev-tag">本题考点</span>' : ""}${escapeText(text)}</div>
          </div>`;
        }).join("");

        const methodParts = [];
        const seenMethods = new Set();
        for (const row of focused.rows) {
          for (const col of extraCols) {
            const val = (row[col.i] || "").trim();
            const mk = normText(`${col.h}:${val}`);
            if (val && !seenMethods.has(mk)) {
              seenMethods.add(mk);
              methodParts.push(`<p><strong>${escapeText(col.h)}：</strong>${escapeText(val)}</p>`);
            }
          }
        }
        const methodHtml = methodParts.length
          ? `<details class="sec-ev-method"><summary>展开检查方法与细则</summary><div class="sec-ev-method-body">${methodParts.join("")}</div></details>`
          : "";

        const siblingsHtml = siblings.length
          ? `<details class="sec-ev-more">
              <summary>同表其余 ${siblings.length} 项（需要对比再展开）</summary>
              <div class="sec-ev-acc">${siblings.map((g, idx) => {
                const sid = `sib-${idx}`;
                const expanded = this.expandedSibling === sid;
                const brief = g.rows.map(r => reqCols.map(col => r[col.i]).filter(Boolean).join(" ")).filter(Boolean).join("\n");
                return `<div class="sec-ev-acc-item">
                  <button type="button" data-ev-sib="${sid}" aria-expanded="${expanded}">
                    <span>${expanded ? "▾" : "▸"} ${escapeText(g.title)}</span>
                    <small>${expanded ? "收起" : "展开"}</small>
                  </button>
                  <div class="sec-ev-acc-body"${expanded ? "" : " hidden"}>${escapeText(brief || "无更多文字").replace(/\n/g, "<br>")}</div>
                </div>`;
              }).join("")}</div>
            </details>`
          : "";

        const rawTableHtml = parsed.rawTableHtml
          ? `<details class="sec-ev-more"><summary>查看本表完整原文排布</summary><div class="sec-ev-raw-table">${parsed.rawTableHtml}</div></details>`
          : "";

        const askBtn = (blockId != null && pageInfo)
          ? `<button type="button" class="sec-ev-ask" data-ev-ask="${blockId}" data-ev-page="${pageInfo.page.page}">问这一段</button>`
          : "";

        this.evPanel.innerHTML = `<div class="sec-ev-stack">
          <div class="sec-ev-meta">
            <span>${escapeText(pageLabel)}${parsed.tableTitle ? ` · ${escapeText(parsed.tableTitle)}` : ""}</span>
            <span class="sec-ev-pill">仅抽命中项</span>
          </div>
          <section class="sec-ev-card">
            <div class="sec-ev-card-head">
              <strong>${escapeText(focused.title)}</strong>
              ${askBtn}
            </div>
            <div class="sec-ev-clauses">${clausesHtml || `<p class="sec-ev-text">${escapeText(excerpt)}</p>`}</div>
            ${methodHtml}
          </section>
          ${rawTableHtml}
          ${siblingsHtml}
          ${scanBtn}
        </div>`;
        return;
      }
    }

    this.activeFocusTitle = "";
    // 段落类或尚未加载 chunk 时的 instant Layer 1 卡片
    let bodyHtml = "";
    let cardTitle = regionName || "命中原文";
    let pillLabel = "精炼摘录";
    const listGroup = block ? collectContiguousList(resolved?.body?.blocks, blockId) : null;
    if (listGroup && listGroup.items.length >= 2) {
      const exNorm = normText(excerpt);
      if (listGroup.title) cardTitle = listGroup.title;
      pillLabel = `同组 ${listGroup.items.length} 条`;
      bodyHtml = `<div class="sec-ev-clauses">${listGroup.items.map((item, idx) => {
        const cNorm = normText(item.text);
        const isKey = Number(item.id) === Number(blockId) || (exNorm && cNorm && (exNorm.includes(cNorm.slice(0, 14)) || cNorm.includes(exNorm.slice(0, 14))));
        const numHtml = hasLeadingMarker(item.text) ? "" : `<span class="sec-ev-num">${idx + 1}</span>`;
        return `<div class="sec-ev-clause${isKey ? " is-key" : ""}">
          ${numHtml}
          <div class="sec-ev-text">${isKey ? '<span class="sec-ev-tag">本题考点</span>' : ""}${escapeText(item.text)}</div>
        </div>`;
      }).join("")}</div>`;
    } else if (block?.md) {
      const plain = stripMdBold(block.md);
      const shortEx = excerpt.replace(/…$/, "").trim().slice(0, 48);
      const hitAt = shortEx ? plain.indexOf(shortEx) : -1;
      if (hitAt >= 0) {
        bodyHtml = `<p class="sec-ev-para">${escapeText(plain.slice(0, hitAt))}<mark class="sec-ev-hit">${escapeText(plain.slice(hitAt, hitAt + shortEx.length))}</mark>${escapeText(plain.slice(hitAt + shortEx.length))}</p>`;
      } else {
        bodyHtml = `<p class="sec-ev-para">${escapeText(plain)}</p>`;
      }
    } else if (excerpt) {
      bodyHtml = `<div class="sec-ev-clause is-key"><div class="sec-ev-text"><span class="sec-ev-tag">本题考点</span>${escapeText(excerpt)}</div></div>`;
    } else {
      bodyHtml = `<p class="sec-ev-para">本题暂未关联原文摘录，可切换「扫描原书」查看。</p>`;
    }

    const askBtn = (blockId != null && pageInfo)
      ? `<button type="button" class="sec-ev-ask" data-ev-ask="${blockId}" data-ev-page="${pageInfo.page.page}">问这一段</button>`
      : "";

    this.evPanel.innerHTML = `<div class="sec-ev-stack">
      <div class="sec-ev-meta">
        <span>${escapeText(pageLabel)}${regionName ? ` · ${escapeText(regionName)}` : ""}</span>
        <span class="sec-ev-pill">${escapeText(pillLabel)}</span>
      </div>
      <section class="sec-ev-card">
        <div class="sec-ev-card-head">
          <strong>${escapeText(cardTitle)}</strong>
          ${askBtn}
        </div>
        ${bodyHtml}
      </section>
      ${scanBtn}
    </div>`;
  }

  async showEvidenceFor(q, blocks) {
    this.activeEvQ = q;
    this.activeBlocks = blocks || q?.blocks || [];
    this.expandedSibling = "";
    this.activeFocusTitle = "";
    const blockId = this.activeBlocks.length ? this.activeBlocks[0] : null;
    const pageInfo = this.findPageForBlock(blockId);
    const seq = ++this.evSeq;
    // 立刻渲染 Layer 1（零等待，不拉扫描图）
    this.renderEvidenceCard(q, blockId, pageInfo, null);
    if (blockId != null) {
      const resolved = await this.resolveBlockData(blockId, pageInfo);
      if (seq === this.evSeq && resolved && this.isConnected) {
        this.activeResolved = resolved;
        this.renderEvidenceCard(q, blockId, pageInfo, resolved);
        if (this.evTab === "scan" && (this.wide.matches || this.opened)) {
          this.openScanAt(pageInfo?.page?.page ?? null, this.activeBlocks);
        }
      }
    } else if (this.evTab === "scan" && (this.wide.matches || this.opened)) {
      this.openScanAt(null, this.activeBlocks);
    }
  }

  matchingRegionsFor(blocks, scope = this.source) {
    if (!blocks?.length || !scope) return [];
    const rawMarks = [...scope.querySelectorAll("[data-block]")].filter(m => blocks.includes(Number(m.dataset.block)));
    if (rawMarks.length <= 1) return rawMarks;
    const focusNorm = normText(this.activeFocusTitle || "");
    const exNorm = normText(this.activeEvQ?.verify?.excerpt || "");
    const byRegion = rawMarks.map(mark => {
      const pageNode = mark.closest("[data-page]");
      const page = pageNode ? this.data.pages[this.pageNodes.indexOf(pageNode)] : null;
      const region = page?.regions?.find(r => r.id === mark.dataset.region);
      const rName = normText(region?.name || "");
      let score = 0;
      if (rName && focusNorm) {
        if (focusNorm.startsWith(rName)) score += 40;
        else if (focusNorm.includes(rName)) score += 25;
      }
      if (rName && exNorm && exNorm.includes(rName)) score += 10;
      return { mark, score };
    });
    const maxScore = Math.max(...byRegion.map(item => item.score));
    if (maxScore > 0) return byRegion.filter(item => item.score === maxScore).map(item => item.mark);
    return rawMarks;
  }

  openSource(blocks, q = null) {
    this.opened = true;
    this.activeBlocks = blocks || this.activeBlocks || [];
    if (q) this.activeEvQ = q;
    // 默认打开精炼依据卡，不直接拉整页扫描图
    this.evTab = "card";
    this.updatePanel();
    this.highlightScanBlocks(this.activeBlocks);
    if (this.activeEvQ || this.activeBlocks.length) {
      this.showEvidenceFor(this.activeEvQ, this.activeBlocks);
    }
  }

  openScanAt(pageNum = null, blocks = null) {
    this.opened = true;
    this.evTab = "scan";
    this.updatePanel();
    const targets = blocks || this.activeBlocks || [];
    const matched = this.highlightScanBlocks(targets);
    let targetPage = pageNum != null ? this.pageNodes.find(n => Number(n.dataset.page) === Number(pageNum)) : null;
    const firstMark = (targetPage ? matched.find(m => m.closest("[data-page]") === targetPage) : null) || matched[0] || null;
    if (firstMark) {
      this.select(firstMark);
      if (!targetPage) targetPage = firstMark.closest("[data-page]");
    }
    for (const p of this.pageNodes) {
      if (p !== targetPage) p.classList.remove("is-crop");
    }
    if (targetPage) {
      if (this.cropZoom && firstMark) {
        const page = this.data.pages[this.pageNodes.indexOf(targetPage)];
        const region = page?.regions?.find(r => r.id === firstMark.dataset.region);
        const centerPct = region ? Math.round((region.top + region.bottom) / 2) : 50;
        const paper = targetPage.querySelector(".sec-paper");
        paper.style.setProperty("--crop-y", `${centerPct}%`);
        paper.style.setProperty("--crop-origin", `50% ${centerPct}%`);
        targetPage.classList.add("is-crop");
      } else {
        targetPage.classList.remove("is-crop");
      }
      const anchorEl = (!this.cropZoom && firstMark && firstMark.getBoundingClientRect().height > 0) ? firstMark : targetPage;
      const offset = anchorEl === firstMark ? 36 : 12;
      this.source.scrollTop += anchorEl.getBoundingClientRect().top - this.source.getBoundingClientRect().top - offset;
      this.loadPage(targetPage);
    }
  }

  highlightScanBlocks(blocks) {
    const matched = this.matchingRegionsFor(blocks);
    const matchedSet = new Set(matched);
    for (const mark of this.source.querySelectorAll("[data-block]")) {
      mark.classList.toggle("highlight", matchedSet.has(mark));
    }
    if (matched.length) this.select(matched[0]);
    return matched;
  }

  select(region) {
    this.selected?.classList.remove("selected");
    this.selected = region;
    if (!region) return this.askButton.remove();
    region.classList.add("selected");
    region.append(this.askButton);
  }

  async ask(region, pageNode) {
    // 每次提问用新的挂载点，切换段落后迟到的请求不能覆盖当前问答。
    const slot = document.createElement("div");
    slot.className = "sec-ask-slot";
    this.askBox.querySelector(".sec-ask-slot").replaceWith(slot);
    const label = this.askBox.querySelector("span");
    const page = this.data.pages[this.pageNodes.indexOf(pageNode)];
    const mark = region && page.regions.find(r => r.id === region.dataset.region);
    this.askBox.hidden = false;
    label.textContent = "正在读取…";
    try {
      const title = await this.model.mountQa(slot, mark?.block, page, mark?.name);
      if (slot.isConnected) label.textContent = title;
    } catch (error) {
      if (slot.isConnected) label.textContent = error.message;
    }
    if (!slot.isConnected || this.askBox.hidden) return;
    if (!this.source.hidden) {
      const box = (region || pageNode).getBoundingClientRect(), view = this.source.getBoundingClientRect();
      if (box.top < view.top + 36 || box.bottom > view.bottom) this.source.scrollTop += box.top - view.top - 36;
    }
  }

  markAsked() {
    const asked = this.model.askedBlocks();
    if (this.asked && asked.size === this.asked.size && [...asked].every(id => this.asked.has(id))) return;
    this.asked = asked;
    for (const region of this.source.querySelectorAll("[data-block]")) {
      const mark = region.querySelector("[data-asked]");
      if (!asked.has(region.dataset.block)) mark?.remove();
      else if (!mark) {
        const dot = Object.assign(document.createElement("button"), { type: "button", className: "sec-asked" });
        dot.dataset.asked = "";
        dot.setAttribute("aria-label", "看问过的问答");
        region.append(dot);
      }
    }
  }

  setZoom(z, cx, cy) {
    const s = this.source;
    z = Math.min(3, Math.max(1, z));
    const r = z / this.zoom;
    if (r === 1) return;
    const box = s.getBoundingClientRect(), x = cx - box.left, y = cy - box.top;
    const left = (s.scrollLeft + x) * r - x, top = (s.scrollTop + y) * r - y;
    this.zoom = z;
    s.style.setProperty("--zoom", z);
    s.scrollLeft = left;
    s.scrollTop = top;
  }

  bindZoom() {
    const s = this.source;
    const gap = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    let pinch = 0, tap = null, last = 0;
    const toggle = (x, y) => this.setZoom(this.zoom > 1 ? 1 : 2, x, y);
    s.addEventListener("touchstart", e => {
      pinch = e.touches.length === 2 ? gap(e.touches) : 0;
      const t = e.touches[0];
      tap = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
    }, { passive: true });
    s.addEventListener("touchmove", e => {
      if (e.touches.length !== 2 || !pinch) return;
      e.preventDefault();
      const [a, b] = e.touches, d = gap(e.touches);
      this.setZoom(this.zoom * d / pinch, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
      pinch = d;
    }, { passive: false });
    s.addEventListener("touchend", e => {
      pinch = 0;
      const t = e.changedTouches[0];
      if (!tap || e.touches.length || e.target.closest("button") || Math.hypot(t.clientX - tap.x, t.clientY - tap.y) > 10) return;
      const now = Date.now();
      if (now - last < 300) { e.preventDefault(); last = 0; toggle(t.clientX, t.clientY); } else last = now;
    });
    s.addEventListener("touchcancel", () => { pinch = 0; tap = null; });
    s.addEventListener("dblclick", e => toggle(e.clientX, e.clientY));
    s.addEventListener("wheel", e => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      this.setZoom(this.zoom * Math.exp(-e.deltaY / 100), e.clientX, e.clientY);
    }, { passive: false });
    for (const name of ["gesturestart", "gesturechange"]) s.addEventListener(name, e => e.preventDefault());
  }

  async loadPage(node) {
    const img = node.querySelector("img");
    if (node.dataset.loading || img.hasAttribute("src")) return;
    node.dataset.loading = "true";
    const page = this.data.pages[this.pageNodes.indexOf(node)];
    const path = `教材/原页/${page.book}/${String(page.page).padStart(4, "0")}.webp`;
    const retry = node.querySelector("[data-retry]");
    retry.hidden = true;
    try {
      img.src = await this.model.loadImage(path);
      await img.decode();
      img.parentElement.style.setProperty("--page-ratio", `${img.naturalWidth} / ${img.naturalHeight}`);
      this.observer.unobserve(node);
    } catch {
      img.removeAttribute("src");
      retry.hidden = false;
    } finally {
      delete node.dataset.loading;
    }
  }

  answerFor(q, extra) {
    if (!extra) return this.model.latestTry(q.id);
    let choice = this.localChoices.get(q.id);
    if (!choice) {
      try { choice = localStorage.getItem(`study-steps:${q.id}`); } catch {}
    }
    return choice && { choice, ok: choice === q.answer };
  }

  update() {
    let done = 0, wrong = 0;
    const matching = [];
    for (const q of this.exams) {
      const last = this.model.latestTry(q.id);
      if (last) done++;
      if (last && !last.ok) wrong++;
      const matches = this.filter === "全部" || (this.filter === "未做" ? !last : last?.ok === false);
      if (matches || q.id === this.justAnswered) matching.push(q);
    }
    if (this.viewMode === "focus" && matching.length && !matching.some(q => q.id === this.focusId)) {
      this.focusId = matching[0].id;
    }

    for (const node of this.querySelectorAll("[data-question]")) {
      const q = this.questions.get(node.dataset.question);
      const extra = !!node.closest("details");
      const last = this.answerFor(q, extra);
      if (!extra) {
        const matches = this.filter === "全部" || (this.filter === "未做" ? !last : last?.ok === false) || q.id === this.justAnswered;
        node.hidden = this.viewMode === "focus" ? q.id !== this.focusId : !matches;
      }
      const badge = node.querySelector(".sec-q-badge");
      if (badge) {
        badge.hidden = !last;
        if (last) {
          badge.textContent = last.ok ? "答对了" : "答错了";
          badge.className = `sec-q-badge ${last.ok ? "is-ok" : "is-bad"}`;
        }
      }
      const result = node.querySelector(".sec-result");
      result.hidden = !last;
      const submit = node.querySelector("[data-submit]");
      if (submit) submit.hidden = !!last;
      for (const opt of node.querySelectorAll("[data-choice]")) {
        const key = opt.dataset.choice;
        opt.disabled = !!last;
        opt.classList.toggle("correct", !!last && q.answer.includes(key));
        opt.classList.toggle("wrong", !!last && last.choice.includes(key) && !q.answer.includes(key));
        if (last) opt.setAttribute("aria-pressed", String(last.choice.includes(key)));
      }
      if (last) result.querySelector("strong").textContent =
        `${last.ok ? "答对了" : "答错了"}。上次选了 ${last.choice}，正确答案 ${q.answer}。`;
    }

    for (const btn of this.querySelectorAll("[data-view-mode]")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.viewMode === this.viewMode));
    }
    const pillsEl = this.querySelector("[data-q-pills]");
    if (pillsEl) {
      pillsEl.hidden = this.viewMode !== "focus" || matching.length <= 1;
      if (!pillsEl.hidden) {
        pillsEl.innerHTML = matching.map((q, idx) =>
          `<button type="button" data-focus-q="${escapeText(q.id)}" aria-pressed="${q.id === this.focusId}">题 ${idx + 1}</button>`
        ).join("");
      }
    }
    const prevBtn = this.querySelector("[data-prev-q]");
    const nextBtn = this.querySelector("[data-next-q]");
    const curIdx = matching.findIndex(q => q.id === this.focusId);
    if (prevBtn && nextBtn) {
      const showStep = this.viewMode === "focus" && matching.length > 1;
      prevBtn.hidden = !showStep;
      nextBtn.hidden = !showStep;
      prevBtn.disabled = curIdx <= 0;
      nextBtn.disabled = curIdx < 0 || curIdx >= matching.length - 1;
    }

    const total = this.exams.length;
    this.querySelector("[data-count]").textContent = `做过 ${done} / ${total} 题`;
    const copyBtn = this.querySelector("[data-copy-prompt]");
    if (copyBtn) copyBtn.hidden = wrong === 0 && !this.activeEvQ;
    const counts = { "未做": total - done, "错题": wrong, "全部": total };
    for (const btn of this.querySelectorAll(".sec-filters [data-filter]")) {
      const f = btn.dataset.filter;
      btn.textContent = `${f} ${counts[f]}`;
      btn.setAttribute("aria-pressed", String(this.filter === f));
    }
    const doneCard = this.querySelector("[data-done-card]");
    if (doneCard) {
      const showDone = total > 0 && done === total;
      doneCard.hidden = !showDone;
      if (showDone) {
        const wrongActions = wrong > 0
          ? `<button type="button" data-filter="错题">只看错题</button><button type="button" data-copy-prompt>复制难点去 NotebookLM</button>`
          : "";
        doneCard.innerHTML = `<div class="sec-done-head">本节 ${total} 道真题已全部做完${wrong ? `（错 ${wrong} 题）` : "（全对）"}</div>
          <div class="sec-done-actions">${wrongActions}<a class="sec-done-next" href="${escapeText(this.model.nextHash || "#home")}">${escapeText(this.model.nextLabel || "下一节")}</a></div>`;
      }
    }
    const finish = this.querySelector("[data-finish]");
    const complete = this.model.done();
    finish.hidden = !complete && total > 0;
    finish.textContent = complete ? "下一节" : "标记已看";
    if (!complete && total > 0 && done === total && !this.finishing) {
      this.finishing = true;
      queueMicrotask(() => {
        if (this.isConnected) this.model.finish();
        this.finishing = false;
      });
    }
    this.markAsked();
  }

  handleClick(event) {
    const button = event.target.closest("button");
    if (!button && !this.source.hidden && this.source.contains(event.target)) {
      return this.select(event.target.closest("[data-region]"));
    }
    if (!button || button.disabled) return;
    const pageNode = button.closest("[data-page]");
    if (button.hasAttribute("data-ask-page")) return this.ask(null, pageNode);
    if (button.hasAttribute("data-ask-region") || button.hasAttribute("data-asked")) {
      const region = button.closest("[data-region]");
      this.select(region);
      return this.ask(region, pageNode);
    }
    if (button.hasAttribute("data-ev-ask")) {
      const targetPage = this.pageNodes.find(n => Number(n.dataset.page) === Number(button.dataset.evPage));
      const targetRegion = targetPage?.querySelector(`[data-block="${button.dataset.evAsk}"]`);
      if (targetPage) return this.ask(targetRegion || null, targetPage);
      return;
    }
    if (button.hasAttribute("data-ask-close")) {
      this.askBox.hidden = true;
      return;
    }
    if (button.id === "flow-menu-open") return this.model.onMenu();
    if (button.hasAttribute("data-view-mode")) {
      this.viewMode = button.dataset.viewMode;
      try { localStorage.setItem(MODE_KEY, this.viewMode); } catch {}
      return this.update();
    }
    if (button.hasAttribute("data-ev-tab")) {
      if (button.dataset.evTab === "scan") return this.openScanAt(null, this.activeBlocks);
      this.evTab = "card";
      return this.updatePanel();
    }
    if (button.hasAttribute("data-goto-scan")) {
      return this.openScanAt(Number(button.dataset.gotoScan), this.activeBlocks);
    }
    if (button.hasAttribute("data-crop-toggle")) {
      this.cropZoom = button.dataset.cropToggle === "crop";
      for (const p of this.pageNodes) {
        const hi = p.querySelector(".highlight");
        if (this.cropZoom && hi) {
          const page = this.data.pages[this.pageNodes.indexOf(p)];
          const region = page?.regions?.find(r => r.id === hi.dataset.region);
          const centerPct = region ? Math.round((region.top + region.bottom) / 2) : 50;
          const paper = p.querySelector(".sec-paper");
          paper.style.setProperty("--crop-y", `${centerPct}%`);
          paper.style.setProperty("--crop-origin", `50% ${centerPct}%`);
          p.classList.add("is-crop");
        } else {
          p.classList.remove("is-crop");
        }
      }
      this.updatePanel();
      if (this.selected && !this.source.hidden) {
        const target = (!this.cropZoom && this.selected.getBoundingClientRect().height > 0)
          ? this.selected
          : this.selected.closest("[data-page]");
        if (target) {
          const offset = target === this.selected ? 36 : 12;
          this.source.scrollTop += target.getBoundingClientRect().top - this.source.getBoundingClientRect().top - offset;
        }
      }
      return;
    }
    if (button.hasAttribute("data-raw-paper")) {
      this.rawPaper = !this.rawPaper;
      for (const paper of this.source.querySelectorAll(".sec-paper")) {
        paper.classList.toggle("is-raw-paper", this.rawPaper);
      }
      button.setAttribute("aria-pressed", String(this.rawPaper));
      button.textContent = this.rawPaper ? "护眼暗底" : "原图白底";
      return;
    }
    if (button.hasAttribute("data-ev-sib")) {
      const sid = button.dataset.evSib;
      this.expandedSibling = this.expandedSibling === sid ? "" : sid;
      if (this.activeEvQ || this.activeBlocks.length) {
        const bid = this.activeBlocks[0];
        this.renderEvidenceCard(this.activeEvQ, bid, this.findPageForBlock(bid), this.activeResolved || null);
      }
      return;
    }
    if (button.hasAttribute("data-copy-prompt")) {
      const wrongs = this.exams.filter(q => this.model.latestTry(q.id)?.ok === false);
      const list = wrongs.length ? wrongs : (this.activeEvQ ? [this.activeEvQ] : this.exams.slice(0, 3));
      const text = `请只勾选 ${this.model.unitId || ""}（${this.model.unitTitle}），用中文给我讲清楚以下知识点为什么容易错，并做对比记忆：\n` +
        list.slice(0, 5).map((q, i) => `${i + 1}. ${q.stem.slice(0, 60)}（答案 ${q.answer}）`).join("\n");
      navigator.clipboard?.writeText(text).then(() => {
        button.textContent = "已复制";
        setTimeout(() => { button.textContent = "复制难点"; }, 1800);
      }).catch(() => {});
      return;
    }
    if (button.hasAttribute("data-focus-q")) {
      this.focusId = button.dataset.focusQ;
      const q = this.questions.get(this.focusId);
      if (q) this.showEvidenceFor(q, q.blocks);
      return this.update();
    }
    if (button.hasAttribute("data-prev-q") || button.hasAttribute("data-next-q")) {
      const matching = this.exams.filter(q => {
        const last = this.model.latestTry(q.id);
        return this.filter === "全部" || (this.filter === "未做" ? !last : last?.ok === false) || q.id === this.justAnswered;
      });
      const idx = matching.findIndex(q => q.id === this.focusId);
      const nextIdx = button.hasAttribute("data-next-q") ? idx + 1 : idx - 1;
      if (matching[nextIdx]) {
        this.focusId = matching[nextIdx].id;
        this.showEvidenceFor(matching[nextIdx], matching[nextIdx].blocks);
        this.update();
      }
      return;
    }
    if (button.hasAttribute("data-finish")) {
      if (this.model.done()) location.hash = this.model.nextHash;
      else this.model.finish();
      return;
    }
    if (button.hasAttribute("data-close") || button.hasAttribute("data-open")) {
      this.opened = button.hasAttribute("data-open") && !this.opened;
      return this.updatePanel();
    }
    if (button.hasAttribute("data-retry")) return this.loadPage(pageNode);
    if (button.dataset.filter) {
      this.justAnswered = null;
      this.filter = button.dataset.filter;
      return this.update();
    }
    const node = button.closest("[data-question]");
    if (!node) return;
    const q = this.questions.get(node.dataset.question);
    if (button.hasAttribute("data-source")) return this.openSource(q.blocks, q);
    const extra = !!node.closest("details");
    if (this.answerFor(q, extra)) return;
    const submit = node.querySelector("[data-submit]");
    const key = button.dataset.choice;
    if (submit && key) {
      button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
      submit.disabled = !node.querySelector('[data-choice][aria-pressed="true"]');
      return;
    }
    const selected = key || [...node.querySelectorAll('[data-choice][aria-pressed="true"]')]
      .map(option => option.dataset.choice).sort().join("");
    if (!selected) return;
    if (extra) {
      this.localChoices.set(q.id, selected);
      try { localStorage.setItem(`study-steps:${q.id}`, selected); } catch {}
    } else {
      this.justAnswered = q.id;
      this.focusId = q.id;
      this.model.onAnswer(q.id, selected);
    }
    this.update();
    if (!this.answerFor(q, extra).ok && q.blocks.length) this.openSource(q.blocks, q);
  }
}

customElements.define("study-section", SectionPage);

export function renderSection(root, data, model) {
  let page = root.querySelector("study-section");
  if (page?.data !== data) {
    page = document.createElement("study-section");
    root.replaceChildren(page);
    root.dataset.mode = "section";
    delete root.dataset.chunk;
    page.mount(data, model);
  } else if (model.focusQid && model.focusQid !== page.lastAppliedFocus && page.questions.has(model.focusQid)) {
    page.focusId = model.focusQid;
    page.filter = model.latestTry(model.focusQid) ? "全部" : "未做";
    const q = page.questions.get(model.focusQid);
    if (q) page.showEvidenceFor(q, q.blocks);
  }
  page.lastAppliedFocus = model.focusQid || "";
  page.model = model;
  page.update();
}
