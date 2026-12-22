// 展开状态和滚动位置只在当前标签页保留，最近学习的节由学习页同步到 state.lastRow。
const placeKey = "study-home-place";
const ONLY_EXAM_KEY = "study-home-only-exam";
let place = {};
try { place = JSON.parse(sessionStorage.getItem(placeKey)) || {}; } catch {}
let previousHtml;

function savePlace(root) {
  if (root.hidden) return;
  place.top = root.scrollTop;
  try { sessionStorage.setItem(placeKey, JSON.stringify(place)); } catch {}
}

function count(ids, latestTry) {
  let done = 0, wrong = 0;
  for (const id of ids) {
    const last = latestTry(id);
    if (last) done++;
    if (last?.ok === false) wrong++;
  }
  return { done, wrong, total: ids.size };
}

export function renderHome(root, {
  entering,
  units,
  bank,
  lastRow: syncedLastRow,
  latestTry,
  chunkDone,
  reviewCount,
  examDays,
  canCache,
  offlineUnits,
  cachingUnits,
  onCacheUnit,
  notebookLmForUnit,
  onReview,
  onMenu,
  escapeHtml
}) {
  let localLastRow = "";
  let onlyExam = true;
  try {
    localLastRow = localStorage.getItem("study-last-row") || "";
    if (localStorage.getItem(ONLY_EXAM_KEY) === "0") onlyExam = false;
  } catch {}
  const lastRow = syncedLastRow || localLastRow;
  const sections = units.flatMap(unit => unit.sections);
  const emptyCount = sections.filter(s => !s.questions.length).length;
  const isActionable = s => s.questions.length > 0 && s.questions.some(id => !latestTry(id));
  const lastIdx = sections.findIndex(s => s.row === lastRow);
  let resume = null;
  if (lastIdx >= 0 && isActionable(sections[lastIdx])) {
    resume = sections[lastIdx];
  } else {
    const start = lastIdx >= 0 ? lastIdx + 1 : 0;
    resume = sections.slice(start).find(isActionable)
      || sections.slice(0, start).find(isActionable)
      || sections.find(s => s.row === lastRow)
      || sections[0];
  }
  const resumeUnit = resume && units.find(unit => unit.sections.includes(resume));
  const openUnits = new Set(place.units || (resumeUnit ? [resumeUnit.id] : []));
  const score = ids => count(new Set(ids), latestTry);
  const doneText = ({ done, total }) => `做过 ${done} / ${total} 题`;
  const pct = ({ done, total }) => (total ? Math.round((done / total) * 100) : 0);
  const href = s => "#sec-" + encodeURIComponent(s.row);

  const rowHtml = s => {
    const { done, total, wrong } = score(s.questions);
    const current = s === resume ? ' aria-current="true"' : "";
    const complete = s.chunks.every(chunkDone);
    return `<a class="home-row" href="${href(s)}"${current}>
      <span class="home-mark" aria-label="${complete ? "已学完" : "未学完"}">${complete ? "✓" : (s === resume ? "●" : "○")}</span>
      <span class="home-row-title"><span class="home-subject">${escapeHtml(s.subject)}</span>${escapeHtml(s.title)}</span>
      <span class="home-meta"><span>${total ? `${done} / ${total} 题` : `没出过题 · ${s.pageCount} 页`}</span>
      ${wrong ? `<span class="home-wrong">错 ${wrong}</span>` : ""}
      <small>第 ${s.printedFrom}–${s.printedTo} 页</small></span></a>`;
  };

  const unitHtml = units.map(unit => {
    const open = openUnits.has(unit.id);
    const n = score(unit.sections.flatMap(s => s.questions));
    const nlm = notebookLmForUnit ? notebookLmForUnit(unit.id) : null;
    const isCached = offlineUnits && offlineUnits.has(unit.id);
    const prog = cachingUnits && cachingUnits.get(unit.id);
    const cacheBtn = canCache
      ? `<button type="button" class="home-cache-btn${isCached ? " is-cached" : ""}" data-cache-unit="${escapeHtml(unit.id)}"${prog ? " disabled" : ""}>${
        prog ? `缓存中 ${prog.done}/${prog.total}` : (isCached ? "已离线缓存" : "缓存本单元")
      }</button>`
      : "";
    const nlmLink = nlm && nlm.url
      ? `<a class="home-nlm-link" href="${escapeHtml(nlm.url)}" target="_blank" rel="noopener">NotebookLM</a>`
      : "";
    const visibleSections = onlyExam ? unit.sections.filter(s => s.questions.length > 0) : unit.sections;
    const bodyContent = visibleSections.length
      ? visibleSections.map(rowHtml).join("")
      : `<p class="home-empty-unit">本单元暂无历年真题节</p>`;
    return `<div class="home-unit">
      <div class="home-unit-head">
        <button type="button" data-unit="${escapeHtml(unit.id)}"
          aria-expanded="${open}" aria-controls="home-${escapeHtml(unit.id)}">
          <span class="home-unit-id">${escapeHtml(unit.id)}</span>
          <strong>${escapeHtml(unit.title)}</strong>
          <span class="home-meta">${doneText(n)}</span>
        </button>
        ${(nlmLink || cacheBtn) ? `<span class="home-unit-tools">${nlmLink}${cacheBtn}</span>` : ""}
      </div>
      <div class="home-unit-body" id="home-${escapeHtml(unit.id)}"${open ? "" : " hidden"}>${bodyContent}</div>
    </div>`;
  }).join("");

  const all = score(bank.filter(q => q.verify?.status !== "doubt").map(q => q.id));
  const resumeScore = resume ? score(resume.questions) : { done: 0, total: 0 };
  const resumeUnitScore = resumeUnit ? score(resumeUnit.sections.flatMap(s => s.questions)) : { done: 0, total: 0 };
  const warmupLink = reviewCount > 10
    ? `<a class="home-action home-action-quiet" href="#review?limit=10">先刷 10 张热身</a>`
    : "";

  const html = `<header class="home-header">
      <div class="home-brand">
        <strong class="home-logo">消考学习台</strong>
        <span>${doneText(all)}</span>
        ${typeof examDays === "number" ? `<small class="home-exam">距考试 ${examDays} 天</small>` : ""}
      </div>
      <button type="button" data-menu>菜单</button>
    </header>
    <div class="home-shell">
      <aside class="home-actions">
        <section class="home-card home-card-primary">
          <h2>接着学</h2>
          ${resume ? `
            <p class="home-card-sub">${escapeHtml(resumeUnit.id)} · ${escapeHtml(resume.subject)} · ${escapeHtml(resume.chapterTitle)}</p>
            <p class="home-card-title">${escapeHtml(resume.title)}</p>
            <div class="home-bar" aria-hidden="true"><span style="width:${pct(resumeScore)}%"></span></div>
            <small>${doneText(resumeScore)}${resumeScore.total ? ` · 剩 ${resumeScore.total - resumeScore.done} 题` : ""}</small>
            <a class="home-action home-action-primary" href="${href(resume)}">继续</a>
          ` : "<p>所有真题都已做过</p>"}
        </section>
        <section class="home-card">
          <h2>今天要复习</h2>
          ${reviewCount ? `
            <p class="home-review-count">${reviewCount} 张</p>
            ${reviewCount > 10 ? `<small>每次按 10 张轻量拆批，随时可停</small>` : ""}
            <div class="home-review-btns">
              <button class="home-action" type="button" data-review>开始复习</button>
              ${warmupLink}
            </div>
          ` : "<p>今天没有要复习的</p>"}
        </section>
        <section class="home-card home-progress-card">
          <div class="home-prog-row">
            <div class="home-prog-label"><small>全书真题</small><small>${all.done} / ${all.total} 题</small></div>
            <div class="home-bar" aria-hidden="true"><span style="width:${pct(all)}%"></span></div>
          </div>
          ${resumeUnit ? `<div class="home-prog-row">
            <div class="home-prog-label"><small>${escapeHtml(resumeUnit.id)} ${escapeHtml(resumeUnit.title)}</small><small>${resumeUnitScore.done} / ${resumeUnitScore.total} 题</small></div>
            <div class="home-bar home-bar-warn" aria-hidden="true"><span style="width:${pct(resumeUnitScore)}%"></span></div>
          </div>` : ""}
        </section>
      </aside>
      <nav class="home-nav" aria-label="教材目录">
        <div class="home-nav-head">
          <h2>教材目录 · ${units.length} 个单元</h2>
          <div class="home-nav-tools">
            ${emptyCount ? `<button type="button" class="home-filter-btn" data-toggle-empty aria-pressed="${!onlyExam}">${onlyExam ? `显示无题节 (${emptyCount})` : "只看真题节"}</button>` : ""}
            <small>共 ${sections.length - (onlyExam ? emptyCount : 0)} 节</small>
          </div>
        </div>
        ${unitHtml}
      </nav>
    </div>`;

  const changed = html !== previousHtml || !root.querySelector("nav");
  if (changed) {
    const activeUnit = document.activeElement?.dataset.unit;
    root.innerHTML = html;
    previousHtml = html;
    if (activeUnit) root.querySelector(`[data-unit="${CSS.escape(activeUnit)}"]`)?.focus({ preventScroll: true });
  }
  if (changed || entering) root.scrollTop = place.top || 0;
  root.onscroll = () => savePlace(root);
  root.onclick = event => {
    place.units = [...openUnits];
    savePlace(root);
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-menu")) return onMenu();
    if (button.hasAttribute("data-review")) return onReview();
    if (button.hasAttribute("data-toggle-empty")) {
      onlyExam = !onlyExam;
      try { localStorage.setItem(ONLY_EXAM_KEY, onlyExam ? "1" : "0"); } catch {}
      renderHome(root, {
        entering: false,
        units, bank, lastRow: syncedLastRow, latestTry, chunkDone, reviewCount,
        examDays, canCache, offlineUnits, cachingUnits, onCacheUnit,
        notebookLmForUnit, onReview, onMenu, escapeHtml
      });
      return;
    }
    if (button.hasAttribute("data-cache-unit")) {
      return onCacheUnit && onCacheUnit(button.dataset.cacheUnit);
    }
    const id = button.dataset.unit;
    if (!id) return;
    const open = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(open));
    document.getElementById(button.getAttribute("aria-controls")).hidden = !open;
    if (open) openUnits.add(id);
    else openUnits.delete(id);
    place.units = [...openUnits];
    savePlace(root);
  };
}
