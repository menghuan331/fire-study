// 展开状态和滚动位置只在当前标签页保留，最近学习的节由学习页记录。
const placeKey = "study-home-place";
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

export function renderHome(root, { entering, units, bank, latestTry, chunkDone, reviewCount, onReview, onMenu, escapeHtml }) {
  let lastRow;
  try { lastRow = localStorage.getItem("study-last-row"); } catch {}
  const sections = units.flatMap(unit => unit.sections);
  const resume = sections.find(s => s.row === lastRow)
    || sections.find(s => s.questions.some(id => !latestTry(id)));
  const resumeUnit = resume && units.find(unit => unit.sections.includes(resume));
  const openUnits = new Set(place.units || (resumeUnit ? [resumeUnit.id] : []));
  const score = ids => count(new Set(ids), latestTry);
  const doneText = ({ done, total }) => `做过 ${done} / ${total} 题`;
  const href = s => "#sec-" + encodeURIComponent(s.row);
  const rowHtml = s => {
    const { done, total, wrong } = score(s.questions);
    const current = s === resume ? ' aria-current="true"' : "";
    const complete = s.chunks.every(chunkDone);
    return `<a class="home-row" href="${href(s)}"${current}>
      <span class="home-mark" aria-label="${complete ? "已学完" : "未学完"}">${complete ? "✓" : ""}</span>
      <span><span class="home-subject">${escapeHtml(s.subject)} · </span>${escapeHtml(s.title)}</span>
      <span class="home-meta"><span>${total ? `${done} / ${total} 题` : `没出过题 · ${s.pageCount} 页`}</span>
      ${wrong ? `<span class="home-wrong">错 ${wrong}</span>` : ""}
      <small>第 ${s.printedFrom}–${s.printedTo} 页</small></span></a>`;
  };
  const unitHtml = units.map(unit => {
    const open = openUnits.has(unit.id);
    const n = score(unit.sections.flatMap(s => s.questions));
    return `<div class="home-unit"><button type="button" data-unit="${escapeHtml(unit.id)}"
      aria-expanded="${open}" aria-controls="home-${escapeHtml(unit.id)}">
      <strong>${escapeHtml(unit.title)}</strong><span class="home-meta">${doneText(n)}</span></button>
      <div id="home-${escapeHtml(unit.id)}"${open ? "" : " hidden"}>${unit.sections.map(rowHtml).join("")}</div></div>`;
  }).join("");
  const all = score(bank.filter(q => q.verify?.status !== "doubt").map(q => q.id));
  const html = `<header><span class="home-meta">${doneText(all)}</span><button type="button" data-menu>菜单</button></header>
    <div class="home-actions">
      <section><h2>接着学</h2>${resume ? `<p>${escapeHtml(resume.chapterTitle)} · ${escapeHtml(resume.title)}</p>
        <small>${doneText(score(resume.questions))}</small><a class="home-action" href="${href(resume)}">继续</a>`
        : "<p>所有真题都已做过</p>"}</section>
      <section><h2>今天要复习</h2>${reviewCount ? `<p>${reviewCount} 张</p><button class="home-action" type="button" data-review>开始复习</button>`
        : "<p>今天没有要复习的</p>"}</section>
    </div><nav aria-label="教材目录">${unitHtml}</nav>`;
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
