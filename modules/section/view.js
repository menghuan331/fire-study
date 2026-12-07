// 私有节文件只给真题位置。题干、选项、答案和解析使用公开题库。
function escapeText(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function questionHtml(q) {
  const options = Object.entries(q.options).map(([key, text]) =>
    `<button type="button" data-choice="${escapeText(key)}">${escapeText(key)}　${escapeText(text)}</button>`).join("");
  const explanation = q.explanation != null ? escapeText(q.explanation) : escapeText(q.why)
    .replace(/&lt;br\s*\/?&gt;/gi, "<br>").replace(/&lt;(\/?b)&gt;/gi, "<$1>");
  const multi = q.type ? q.type !== "单选" : q.answer.length > 1;
  return `<section class="sec-question" data-question="${escapeText(q.id)}">
    <small>${escapeText(q.label)}</small><p>${escapeText(q.stem)}</p><div class="sec-options">${options}</div>
    ${multi ? '<button type="button" data-submit disabled>提交答案</button>' : ""}
    <div class="sec-result" hidden><strong></strong><p>${explanation}</p>
      ${q.blocks.length ? '<button type="button" data-source>原文</button>' : ""}</div></section>`;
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

const filters = ["未做", "错题", "全部"];

class SectionPage extends HTMLElement {
  mount(data, model) {
    this.data = data;
    this.model = model;
    const exams = data.questions.map(({ id, blocks }) => {
      const q = model.question(id);
      return { ...q, blocks, label: `${q.year} 年真题 · ${q.subject}` };
    });
    this.exams = exams;
    this.questions = new Map([...exams, ...data.extra].map(q => [q.id, q]));
    this.localChoices = new Map();
    this.filter = exams.some(q => !model.latestTry(q.id)) ? "未做" : "全部";
    this.wide = matchMedia("(min-width:900px)");
    this.innerHTML = `<header class="sec-head"><a href="#home">目录</a>
      <h1>${escapeText(model.unitTitle)} · ${escapeText(data.subject)} · ${escapeText(data.title)}</h1>
      <span data-count></span><button type="button" id="flow-menu-open">菜单</button></header>
      <div class="sec-layout"><article class="sec-article">
      ${exams.length ? `<div class="sec-filters">${filters.map(f => `<button type="button" data-filter="${f}"></button>`).join("")}</div>
        ${exams.map(questionHtml).join("")}` : "<p>这一节没出过真题。</p>"}
      ${exams.length && data.extra.length ? `<details><summary>补充练习（自编题，不计进度）</summary>${data.extra.map(questionHtml).join("")}</details>` : ""}
      <button type="button" data-finish hidden></button></article>
      <aside class="sec-side" aria-label="教材原文"><button type="button" data-close>收回</button>
        <div class="sec-pages">${pagesHtml(data.pages)}</div>
        <div class="sec-ask" hidden><div class="sec-meta"><span></span><button type="button" data-ask-close>收起</button></div>
          <div class="sec-ask-slot"></div></div></aside></div>
      <div class="sec-bar"><button type="button" data-open>原文</button></div>`;
    this.source = this.querySelector(".sec-pages");
    this.askBox = this.querySelector(".sec-ask");
    this.askButton = Object.assign(document.createElement("button"), { type: "button", textContent: "问这一段" });
    this.askButton.dataset.askRegion = "";
    this.pageNodes = [...this.source.querySelectorAll(".sec-page")];
    this.zoom = 1;
    this.bindZoom();
    this.observer = new IntersectionObserver(entries => {
      if (!(this.wide.matches || this.opened)) return;
      for (const entry of entries) if (entry.isIntersecting) this.loadPage(entry.target);
    }, { root: this.source, rootMargin: "240px 0px" });
    this.handleResize = () => this.updatePanel();
    this.wide.addEventListener("change", this.handleResize);
    this.addEventListener("click", this.handleClick);
    this.updatePanel();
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
    this.observer.disconnect();
    if (visible) for (const page of this.pageNodes) {
      if (!page.querySelector("img").hasAttribute("src")) this.observer.observe(page);
    }
  }

  openSource(blocks) {
    this.opened = true;
    this.updatePanel();
    if (!blocks?.length) return;
    let first;
    for (const mark of this.source.querySelectorAll("[data-block]")) {
      const hit = blocks.includes(Number(mark.dataset.block));
      mark.classList.toggle("highlight", hit);
      if (hit && !first) first = mark;
    }
    if (!first) return;
    this.select(first);
    this.source.scrollTop += first.getBoundingClientRect().top - this.source.getBoundingClientRect().top - 36;
    this.loadPage(first.closest("[data-page]"));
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
    const box = (region || pageNode).getBoundingClientRect(), view = this.source.getBoundingClientRect();
    if (box.top < view.top + 36 || box.bottom > view.bottom) this.source.scrollTop += box.top - view.top - 36;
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

  // 书页缩放：zoom 写进 CSS 变量（页宽 = 容器宽 × zoom）；(cx, cy) 是屏幕坐标，其下的内容留在原处。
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
    // 手机上手动判断双击（300ms 内两次轻点），并拦掉后续 dblclick，避免切换两次。
    s.addEventListener("touchend", e => {
      pinch = 0;
      const t = e.changedTouches[0];
      if (!tap || e.touches.length || e.target.closest("button") || Math.hypot(t.clientX - tap.x, t.clientY - tap.y) > 10) return;
      const now = Date.now();
      if (now - last < 300) { e.preventDefault(); last = 0; toggle(t.clientX, t.clientY); } else last = now;
    });
    s.addEventListener("touchcancel", () => { pinch = 0; tap = null; });
    s.addEventListener("dblclick", e => toggle(e.clientX, e.clientY));
    // 电脑：ctrl+滚轮（触控板捏合同此事件）。
    s.addEventListener("wheel", e => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      this.setZoom(this.zoom * Math.exp(-e.deltaY / 100), e.clientX, e.clientY);
    }, { passive: false });
    // 拦掉 Safari 的整页捏合放大。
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
      // 首次定位靠占位的整页高度，图到达后按原图比例叠框。
      img.parentElement.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`;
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
    for (const node of this.querySelectorAll("[data-question]")) {
      const q = this.questions.get(node.dataset.question);
      const extra = !!node.closest("details");
      const last = this.answerFor(q, extra);
      if (!extra) {
        if (last) done++;
        if (last && !last.ok) wrong++;
        // 刚答的题保留解析，切换筛选或作答下一题后再收起。
        const matches = this.filter === "全部" || (this.filter === "未做" ? !last : last?.ok === false);
        node.hidden = !matches && q.id !== this.justAnswered;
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
    const total = this.exams.length;
    this.querySelector("[data-count]").textContent = `做过 ${done} / ${total} 题`;
    const counts = { "未做": total - done, "错题": wrong, "全部": total };
    for (const btn of this.querySelectorAll("[data-filter]")) {
      const f = btn.dataset.filter;
      btn.textContent = `${f} ${counts[f]}`;
      btn.setAttribute("aria-pressed", String(this.filter === f));
    }
    const finish = this.querySelector("[data-finish]");
    const complete = this.model.done();
    finish.hidden = !complete && total > 0;
    finish.textContent = complete ? "下一节" : "标记已看";
    if (!complete && total > 0 && done === total && !this.finishing) {
      // 进度写入会触发同步重绘，等本次渲染结束再一次补齐未完成块。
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
    if (!button && this.source.contains(event.target)) return this.select(event.target.closest("[data-region]"));
    if (!button || button.disabled) return;
    const pageNode = button.closest("[data-page]");
    if (button.hasAttribute("data-ask-page")) return this.ask(null, pageNode);
    if (button.hasAttribute("data-ask-region") || button.hasAttribute("data-asked")) {
      const region = button.closest("[data-region]");
      this.select(region);
      return this.ask(region, pageNode);
    }
    if (button.hasAttribute("data-ask-close")) {
      this.askBox.hidden = true;
      return;
    }
    if (button.id === "flow-menu-open") return this.model.onMenu();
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
    if (button.hasAttribute("data-source")) return this.openSource(q.blocks);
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
      this.model.onAnswer(q.id, selected);
    }
    this.update();
    if (!this.answerFor(q, extra).ok && q.blocks.length) this.openSource(q.blocks);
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
  }
  page.model = model;
  page.update();
}
