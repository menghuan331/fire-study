function quotesHtml(quotes = []) {
  // 标题是纯数字（教材段号）时不显示；有 region 的原句可以跳回书页并选中那一段。
  return quotes.map(quote => `<details><summary>原句${quote.title && !/^\d+$/.test(quote.title) ? `（${quote.title}）` : ""}</summary>
    ${quote.text.map(line => `<div class="steps-quote">${line}</div>`).join("")}
    ${quote.region ? `<button type="button" data-quote="${quote.region}">在原文里看</button>` : ""}</details>`).join("");
}

function questionHtml(question, index) {
  const options = Object.entries(question.options).map(([key, text]) =>
    `<button type="button" data-choice="${key}">${key}　${text}</button>`).join("");
  return `<section class="steps-question" data-question="${question.id}">
    <div class="steps-meta">${index + 1} · ${question.label}
      ${question.regions?.length ? '<button type="button" data-source>原文</button>' : ""}</div>
    <p>${question.stem}</p><div class="steps-options">${options}</div>
    ${question.answer.length > 1 ? '<button type="button" data-submit disabled>提交答案</button>' : ""}
    <div class="steps-result" hidden><strong></strong><p>${question.why}</p>${quotesHtml(question.quotes)}</div>
  </section>`;
}

function pagesHtml(pages) {
  return pages.map(page => {
    const regions = page.regions.map(r => `<div class="steps-region" data-region="${r.id}"
      style="top:${r.top}%;height:${r.bottom - r.top}%"><span>${r.step}</span></div>`).join("");
    return `<section class="steps-page" data-page="${page.page}"><div class="steps-meta">${page.label}
      <button type="button" data-ask-page>问这一页</button></div>
      <div class="steps-paper"><img alt="${page.label}">${regions}</div>
      <button type="button" data-retry hidden>重新加载此页</button></section>`;
  }).join("");
}

function tabButtons() {
  return '<button type="button" data-tab="steps">步骤</button><button type="button" data-tab="source">原文</button>';
}

class StepsPage extends HTMLElement {
  mount(data, model) {
    this.data = data;
    this.model = model;
    this.tab = "steps";
    this.opened = false;
    this.localChoices = new Map();
    this.wide = matchMedia("(min-width:900px)");
    const example = data.example;
    this.innerHTML = `<header class="flow-top"><button type="button" class="flow-ask" id="flow-menu-open">菜单</button></header>
      <div class="steps-layout"><article class="steps-article"><h1>${data.title}</h1>
        <div class="steps-intro">${data.intro.map(s => `<p>${s}</p>`).join("")}</div>
        ${example?.stem ? `<h2>例题</h2><p>${example.stem}</p>
          ${example.walk.map((s, i) => `<p><b class="steps-number">${i + 1}</b> ${s}</p>`).join("")}
          ${quotesHtml(example.quotes)}` : ""}
        ${data.questions.length ? "<h2>练习</h2>" + data.questions.map(questionHtml).join("") : ""}
        ${data.extras.length ? `<h2>没考到的细节</h2><ul class="steps-extras">${data.extras.map(s => `<li>${s}</li>`).join("")}</ul>` : ""}
        <button type="button" data-finish hidden>学完这一块</button>
      </article><aside class="steps-side" aria-label="学习参考">
        <div class="steps-tabs">${tabButtons()}<button type="button" data-close>收回</button></div>
        <div class="steps-content" data-pane="steps"><ol>${data.steps.map(s => `<li>${s}</li>`).join("")}</ol>
          ${data.table ? `<div class="steps-table">${data.table}</div>` : ""}
          ${data.tableNote ? `<p class="steps-meta">${data.tableNote}</p>` : ""}</div>
        <div class="steps-content" data-pane="source" hidden><div class="steps-pages">${pagesHtml(data.pages)}</div>
          <div class="steps-ask" hidden><div class="steps-meta"><span></span><button type="button" data-ask-close>收起</button></div>
            <div class="steps-ask-slot"></div></div></div>
      </aside></div><div class="steps-bar">${tabButtons()}</div>`;
    // this.source 是书页滚动区（缩放、懒加载、定位都以它为准）；问答区在它下方。
    this.source = this.querySelector(".steps-pages");
    this.askBox = this.querySelector(".steps-ask");
    this.askButton = Object.assign(document.createElement("button"), { type: "button", textContent: "问这一段" });
    this.askButton.dataset.askRegion = "";
    this.pageNodes = [...this.source.querySelectorAll(".steps-page")];
    this.zoom = 1;
    this.bindZoom();
    this.observer = new IntersectionObserver(entries => {
      if (this.tab !== "source" || !(this.wide.matches || this.opened)) return;
      for (const entry of entries) {
        if (entry.isIntersecting) this.loadPage(entry.target);
      }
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
    this.querySelector(".steps-side").inert = !visible;
    this.classList.toggle("panel-open", this.opened);
    for (const button of this.querySelectorAll("[data-tab]")) {
      button.setAttribute("aria-pressed", String(visible && button.dataset.tab === this.tab));
    }
    for (const pane of this.querySelectorAll("[data-pane]")) pane.hidden = pane.dataset.pane !== this.tab;
    this.observer.disconnect();
    if (this.tab === "source" && visible) {
      for (const node of this.pageNodes) {
        if (!node.querySelector("img").hasAttribute("src")) this.observer.observe(node);
      }
    }
  }

  openTab(tab, regions) {
    this.tab = tab;
    this.opened = true;
    this.updatePanel();
    if (tab !== "source") return;
    const openAt = this.data.openAt;
    let target;
    let fraction = 0;
    if (regions?.length) {
      const marks = [...this.source.querySelectorAll("[data-region]")];
      for (const mark of marks) mark.classList.toggle("highlight", regions.includes(mark.dataset.region));
      for (const id of regions) {
        target = marks.find(mark => mark.dataset.region === id);
        if (target) break;
      }
    } else if (!this.sourceVisited && openAt) {
      target = this.pageNodes.find(node => Number(node.dataset.page) === openAt.page)?.querySelector(".steps-paper");
      fraction = openAt.top / 100;
    }
    if (target) {
      const rect = target.getBoundingClientRect();
      this.source.scrollTop += rect.top + rect.height * fraction - this.source.getBoundingClientRect().top - 8;
    }
    this.sourceVisited = true;
  }

  // 单击书页上的段：选中并在右上角放「问这一段」；点空白处取消。
  select(region) {
    this.markAsked();
    this.selected?.classList.remove("selected");
    this.selected = region;
    if (!region) return this.askButton.remove();
    region.classList.add("selected");
    region.append(this.askButton);
  }

  // 在书页下方打开问答区。region 为空时问整页。
  ask(region, pageNode) {
    const slot = this.askBox.querySelector(".steps-ask-slot"), label = this.askBox.querySelector("span");
    slot.replaceChildren();
    const qa = this.model.mountQa(slot, region?.dataset.region || "", Number(pageNode.dataset.page));
    slot.hidden = !qa;
    this.askBox.hidden = false;
    if (!qa) label.textContent = "这一页的原文还没载入，稍后再试";
    else if (!region) label.textContent = pageNode.querySelector(".steps-meta").firstChild.textContent.trim();
    else {
      const id = region.dataset.region.slice(2);
      const block = /^\d+$/.test(id) && this.model.qaPick(region.dataset.region, Number(pageNode.dataset.page))?.blocks[0];
      label.textContent = block ? block.md.replace(/<[^>]+>|[#*_`$]/g, "").replace(/\s+/g, " ").trim().slice(0, 14) + "…" : id;
    }
    const target = region || pageNode;
    const box = target.getBoundingClientRect(), view = this.source.getBoundingClientRect();
    // 留出段上方「问这一段」按钮的高度。
    if (box.top < view.top + 36 || box.bottom > view.bottom) this.source.scrollTop += box.top - view.top - 36;
  }

  markAsked() {
    for (const node of this.pageNodes) {
      for (const region of node.querySelectorAll("[data-region]")) {
        let mark = region.querySelector("[data-asked]");
        const asked = this.model.asked(region.dataset.region, Number(node.dataset.page));
        if (asked && !mark) {
          mark = Object.assign(document.createElement("button"), { type: "button", className: "steps-asked" });
          mark.dataset.asked = "";
          mark.setAttribute("aria-label", "看问过的问答");
          region.append(mark);
        } else if (!asked) mark?.remove();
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

  answerFor(q) {
    if (!q.self) return this.model.latestTry(q.id) || this.localChoices.get(q.id);
    let choice = this.localChoices.get(q.id)?.choice;
    if (!choice) {
      try { choice = localStorage.getItem(`study-steps:${q.id}`); } catch {}
    }
    return choice && { choice, ok: choice === q.answer };
  }

  updateAnswers(model) {
    this.model = model;
    this.markAsked();
    let complete = true;
    this.querySelectorAll(".steps-question").forEach((node, index) => {
      const q = this.data.questions[index];
      const attempt = this.answerFor(q);
      if (!attempt) complete = false;
      const result = node.querySelector(".steps-result");
      result.hidden = !attempt;
      for (const button of node.querySelectorAll("[data-choice]")) {
        const key = button.dataset.choice;
        button.disabled = !!attempt;
        button.classList.toggle("correct", !!attempt && q.answer.includes(key));
        button.classList.toggle("wrong", !!attempt && attempt.choice.includes(key) && !q.answer.includes(key));
      }
      const submit = node.querySelector("[data-submit]");
      if (submit) submit.hidden = !!attempt;
      if (attempt) result.querySelector("strong").textContent =
        `${attempt.ok ? "对。" : `错，你选了 ${attempt.choice}。`}答案 ${q.answer}`;
    });
    const finish = this.querySelector("[data-finish]");
    finish.hidden = !(complete || model.done);
    finish.textContent = model.done ? "返回学习流程" : "学完这一块";
  }

  handleClick(event) {
    const button = event.target.closest("button");
    if (!button && this.source.contains(event.target)) return this.select(event.target.closest("[data-region]"));
    if (!button || button.disabled) return;
    const pageNode = button.closest(".steps-page");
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
    const { tab, choice } = button.dataset;
    if (button.id === "flow-menu-open") return this.model.onMenu();
    if (button.hasAttribute("data-finish")) return this.model.onFinish();
    if (button.hasAttribute("data-close") || (tab === this.tab && this.opened && !this.wide.matches)) {
      this.opened = false;
      this.updatePanel();
      return;
    }
    if (tab) return this.openTab(tab);
    if (button.dataset.quote) {
      this.openTab("source", [button.dataset.quote]);
      return this.select(this.source.querySelector(`[data-region="${CSS.escape(button.dataset.quote)}"]`));
    }
    if (button.hasAttribute("data-retry")) return this.loadPage(button.closest(".steps-page"));
    const node = button.closest(".steps-question");
    if (!node) return;
    const q = this.data.questions.find(item => item.id === node.dataset.question);
    if (button.hasAttribute("data-source")) return this.openTab("source", q.regions);
    if (this.answerFor(q)) return;
    const submit = node.querySelector("[data-submit]");
    if (submit && choice) {
      button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
      submit.disabled = !node.querySelector('[data-choice][aria-pressed="true"]');
      return;
    }
    const selected = choice || [...node.querySelectorAll('[data-choice][aria-pressed="true"]')]
      .map(option => option.dataset.choice).sort().join("");
    if (!selected) return;
    if (!q.self && !this.model.done) {
      this.model.onAnswer(q.id, selected);
    } else {
      this.localChoices.set(q.id, { choice: selected, ok: selected === q.answer });
      if (q.self && !this.model.done) {
        try { localStorage.setItem(`study-steps:${q.id}`, selected); } catch {}
      }
    }
    this.updateAnswers(this.model);
  }
}

customElements.define("study-steps", StepsPage);

export function renderSteps(root, data, model) {
  let page = root.querySelector("study-steps");
  if (page?.data !== data) {
    page = document.createElement("study-steps");
    root.replaceChildren(page);
    root.dataset.chunk = data.chunk;
    root.dataset.mode = "steps";
    page.mount(data, model);
  }
  page.updateAnswers(model);
}
