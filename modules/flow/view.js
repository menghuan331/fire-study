export { mountSourceDisclosure } from "./reading.js";

const MARK_SPACE = /\s/u;
const CLOZE_BLANK = /_{3,}/;
const CONTEXT_CHARS = 4;
const FAR_PUNCT = new Set(Array.from("，。！？、；：,.!?;:…—～~·“”‘’「」『』《》〈〉（）()[]【】{}\"'`"));

const ui = { chunkId: "", itemId: "", notesOpen: false, lessonRetell: {} };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text) {
  const node = el("button", className, text);
  node.type = "button";
  return node;
}

function decodeMark(value) {
  return String(value ?? "")
    .replace(/&gt;/gi, ">")
    .replace(/&lt;/gi, "<")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&");
}

function foldMark(value) {
  const source = String(value ?? "");
  let folded = "";
  const spans = [];
  let index = 0;
  for (const ch of Array.from(source)) {
    const start = index;
    index += ch.length;
    const piece = ch.normalize("NFKC");
    for (const out of Array.from(piece)) {
      if (MARK_SPACE.test(out)) continue;
      folded += out;
      spans.push({ start, end: index });
    }
  }
  return { folded, spans };
}

/** NFKC plus whitespace only. Decimal points, signs, and inequality marks stay, then the hit maps back onto the original text. */
export function locateFold(text, needle, from = 0, to) {
  const raw = String(text ?? "");
  const end = to == null ? raw.length : to;
  const startAt = Math.max(0, Number(from) || 0);
  if (startAt >= end) return null;
  const hay = foldMark(raw.slice(startAt, end));
  const pin = foldMark(decodeMark(needle));
  if (!pin.folded) return null;
  const at = hay.folded.indexOf(pin.folded);
  if (at < 0) return null;
  return {
    start: startAt + hay.spans[at].start,
    end: startAt + hay.spans[at + pin.folded.length - 1].end
  };
}

export function locateSource(text, src) {
  return locateFold(text, src);
}

export function answerForms(answer) {
  const text = String(answer ?? "").trim();
  if (!text) return [];
  const forms = [text];
  if (/[/、]/.test(text)) {
    for (const part of text.split(/[/、]/)) {
      const item = part.trim();
      if (item && !forms.includes(item)) forms.push(item);
    }
  }
  return forms;
}

function locateNext(text, needle, used) {
  const raw = String(text ?? "");
  let from = 0;
  while (from < raw.length) {
    const found = locateFold(raw, needle, from, raw.length);
    if (!found) return null;
    const taken = (used || []).some((span) => span.start === found.start && span.end === found.end);
    if (!taken) return found;
    const next = found.end > from ? found.end : from + 1;
    if (next <= from) return null;
    from = next;
  }
  return null;
}

function rangesOverlap(left, right) {
  return left.start < right.end && right.start < left.end;
}

function dedupeRanges(ranges) {
  const sorted = ranges.slice().sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const kept = [];
  for (const range of sorted) {
    if (!range || range.end <= range.start) continue;
    if (kept.some((item) => rangesOverlap(item, range))) continue;
    kept.push(range);
  }
  return kept.sort((a, b) => a.start - b.start || a.end - b.end);
}

function clozeSentence(item) {
  if (!item) return "";
  if (typeof item.text === "string") return item.text;
  if (typeof item.cloze === "string") return item.cloze;
  if (item.cloze && typeof item.cloze.text === "string") return item.cloze.text;
  return "";
}

function edgeChars(fragment, side) {
  const chars = Array.from(foldMark(decodeMark(fragment)).folded);
  if (!chars.length) return "";
  const window = side === "before" ? chars.slice(-CONTEXT_CHARS) : chars.slice(0, CONTEXT_CHARS);
  if (side === "before") {
    while (window.length > 1 && FAR_PUNCT.has(window[0])) window.shift();
  } else {
    while (window.length > 1 && FAR_PUNCT.has(window[window.length - 1])) window.pop();
  }
  return window.join("");
}

function answerExtends(folded, at, length) {
  const pin = folded.slice(at, at + length);
  if (!/[0-9]/.test(pin)) return false;
  const before = at > 0 ? folded[at - 1] : "";
  const after = folded[at + length] || "";
  return /[0-9.]/.test(before) || /[0-9]/.test(after);
}

function locateBlank(raw, from, to, beforeFrag, afterFrag, answer) {
  const left = edgeChars(beforeFrag, "before");
  const right = edgeChars(afterFrag, "after");
  if (!left && !right) return null;
  const start = Math.max(0, from);
  const end = to == null ? String(raw ?? "").length : to;
  if (start >= end) return null;
  const hay = foldMark(String(raw ?? "").slice(start, end));
  if (!hay.folded) return null;
  for (const form of answerForms(answer)) {
    const pin = foldMark(decodeMark(form)).folded;
    if (!pin) continue;
    const pattern = left + pin + right;
    let at = 0;
    while (at < hay.folded.length) {
      const found = hay.folded.indexOf(pattern, at);
      if (found < 0) break;
      const markAt = found + left.length;
      if (!answerExtends(hay.folded, markAt, pin.length)) {
        const span = hay.spans[markAt];
        const tail = hay.spans[markAt + pin.length - 1];
        if (span && tail) return { start: start + span.start, end: start + tail.end };
      }
      const next = found + 1;
      if (next <= at) break;
      at = next;
    }
  }
  return null;
}

/** Each blank is marked inside its own src, using the cloze text around that blank. A blank whose context does not match is skipped. */
export function planKeywordMarks(text, items) {
  const raw = String(text ?? "");
  const used = [];
  const ranges = [];
  let hits = 0;
  let total = 0;
  let skipped = 0;
  for (const item of items || []) {
    if (!item || item.src == null) continue;
    const answers = Array.isArray(item.answers)
      ? item.answers
      : (item.answers == null || item.answers === "" ? [] : [item.answers]);
    if (!answers.length) continue;
    total += 1;
    const sentence = clozeSentence(item);
    const parts = CLOZE_BLANK.test(sentence) ? sentence.split(CLOZE_BLANK) : null;
    const blanks = parts ? parts.length - 1 : 0;
    const slots = Math.max(blanks, answers.length);
    const src = locateNext(raw, item.src, used);
    if (!src) {
      skipped += slots;
      continue;
    }
    used.push(src);
    if (!parts) {
      skipped += slots;
      continue;
    }
    let cursor = src.start;
    let marked = 0;
    for (let i = 0; i < slots; i += 1) {
      if (i >= blanks || answers[i] == null || answers[i] === "") {
        skipped += 1;
        continue;
      }
      const found = locateBlank(raw, cursor, src.end, parts[i], parts[i + 1], answers[i]);
      if (!found) {
        skipped += 1;
        continue;
      }
      ranges.push(found);
      marked += 1;
      cursor = found.end;
    }
    if (marked) hits += 1;
  }
  return { ranges: dedupeRanges(ranges), hits, total, skipped };
}

function collectText(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let raw = "";
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const marked = !!(node.parentElement && node.parentElement.closest(".flow-src"));
    nodes.push({ node, start: raw.length, marked });
    raw += node.textContent || "";
  }
  return { raw, nodes };
}

function markRange(nodes, start, end) {
  const slices = [];
  for (const entry of nodes) {
    const length = (entry.node.textContent || "").length;
    const nodeEnd = entry.start + length;
    const from = Math.max(start, entry.start);
    const to = Math.min(end, nodeEnd);
    if (from >= to) continue;
    if (entry.marked) return false;
    slices.push({ node: entry.node, from: from - entry.start, to: to - entry.start });
  }
  if (!slices.length) return false;
  for (let i = slices.length - 1; i >= 0; i -= 1) {
    const slice = slices[i];
    const range = document.createRange();
    range.setStart(slice.node, slice.from);
    range.setEnd(slice.node, slice.to);
    const mark = document.createElement("strong");
    mark.className = "flow-src";
    try { range.surroundContents(mark); }
    catch {
      mark.appendChild(range.extractContents());
      range.insertNode(mark);
    }
  }
  return true;
}

function markKeywords(root, items) {
  if (!root) return;
  const seed = collectText(root);
  const ranges = planKeywordMarks(seed.raw, items).ranges.slice().sort((a, b) => b.start - a.start || b.end - a.end);
  for (const range of ranges) {
    const { nodes } = collectText(root);
    markRange(nodes, range.start, range.end);
  }
}

function optionButton(option, question) {
  const node = button("flow-option");
  node.dataset.choice = option.key;
  const key = el("span", "flow-letter", `${option.label}.`);
  const text = el("span", "flow-option-text", option.text);
  node.append(key, text);
  if (!question.result) return node;
  const correct = new Set(question.result.correctKeys || []);
  const chosen = new Set(question.result.choiceKeys || []);
  if (correct.has(option.key)) { node.classList.add("is-ok"); node.append(el("span", "flow-verdict", "✓")); }
  else if (chosen.has(option.key)) { node.classList.add("is-bad"); node.append(el("span", "flow-verdict", "✕")); }
  else node.classList.add("is-dim");
  node.disabled = true;
  return node;
}

export function answerProvenanceText(provenance) {
  return ({ textbook: "来源没给答案，按教材作答", corrected: "来源答案有误，已按教材改正", written: "仿真题，按教材出" })[provenance?.answer] || "";
}

function drawQuestion(host, question) {
  const wrap = el("div", "flow-question");
  wrap.append(el("p", "flow-stem", question.stem || "（题干缺失）"));
  const list = el("div", "flow-options");
  for (const option of question.options || []) {
    const node = optionButton(option, question);
    if (!question.result) node.addEventListener("click", () => host.onAnswer(option.key));
    list.append(node);
  }
  wrap.append(list);
  if (question.result) {
    const line = el("p", `flow-result${question.result.ok ? " is-ok" : " is-bad"}`, question.result.ok ? "对了" : "错了");
    wrap.append(line);
    if (question.result.why) wrap.append(el("p", "flow-why", question.result.why));
  }
  return wrap;
}

// The host supplies sanitized formatters; without them text stays plain.
function richEl(tag, className, text, format) {
  const node = el(tag, className);
  if (typeof format === "function") node.innerHTML = format(String(text ?? ""));
  else node.textContent = String(text ?? "");
  return node;
}

function drawLesson(model) {
  const lesson = model.lesson;
  const format = model.format || {};
  const wrap = el("div", "flow-lesson");
  wrap.append(richEl("div", "flow-lesson-line", lesson.oneLine, format.model), richEl("div", "flow-lesson-example", lesson.example, format.model));
  const source = el("div", "flow-blocks flow-lesson-source");
  source.append(richEl("div", "", lesson.link.text, format.model));
  source.append(richEl("blockquote", "flow-lesson-quote", lesson.link.quote, format.textbook));
  source.append(el("p", "flow-lesson-citation", model.lessonCitation || lesson.link.anchor));
  wrap.append(source, drawQuestion(model, model.question));
  if (model.question.result && !model.browsing) {
    const state = ui.lessonRetell[model.itemId] ||= { text: "", checked: "", feedback: "" };
    const input = el("textarea", "flow-lesson-retell");
    input.placeholder = "用自己的话说一遍";
    input.setAttribute("aria-label", "用自己的话说一遍（选填）");
    input.maxLength = 1000; input.rows = 2; input.value = state.text;
    const feedback = el("p", "flow-why", state.feedback);
    feedback.setAttribute("aria-live", "polite");
    input.addEventListener("input", () => { state.text = input.value; });
    model.reviewRetell = async () => {
      const text = state.text.trim();
      if (!text || state.checked === text || !model.onRetell) return true;
      if (state.pending) return false;
      state.pending = true; input.disabled = true;
      try { state.feedback = await model.onRetell(text); state.checked = text; feedback.textContent = state.feedback; }
      finally { state.pending = false; input.disabled = false; }
      return false;
    };
    wrap.append(input, feedback);
  }
  const reject = button("flow-ask flow-lesson-reject", "讲得不对");
  reject.addEventListener("click", () => model.onRejectLesson());
  wrap.append(reject);
  return wrap;
}

function drawBar(model) {
  const bar = el("div", "flow-bar");
  const previous = button("flow-ask", "上一页");
  previous.id = "flow-previous";
  previous.disabled = true;
  const next = button("flow-next", "下一页");
  next.id = "flow-next";
  next.disabled = !model.question.result;
  next.addEventListener("click", async () => {
    if (model.reviewRetell && !await model.reviewRetell()) return;
    model.onNext();
  });
  bar.append(previous, next);
  return bar;
}

const qaRegion = { key: "", slot: null, onClose: null };

function createQaRegion() {
  const slot = el("aside", "flow-qa");
  slot.id = "flow-qa";
  slot.setAttribute("aria-label", "答疑");
  const close = button("flow-qa-close", "×");
  close.setAttribute("aria-label", "收起答疑");
  close.addEventListener("click", () => qaRegion.onClose?.());
  slot.append(close);
  return slot;
}

/** 重绘复习卡时保留已打开的答疑栏及输入框。 */
export function paintFlow(root, { top = [], article, bar, qa = null }) {
  const kept = qa && qaRegion.key === qa.key && qaRegion.slot?.parentElement?.parentElement === root ? qaRegion.slot : null;
  let slot = kept;
  if (kept) {
    const workspace = kept.parentElement;
    for (const child of [...root.children]) if (child !== workspace) child.remove();
    for (const child of [...workspace.children]) if (child !== kept) child.remove();
    root.prepend(...top);
    workspace.prepend(article);
    if (bar) root.append(bar);
  } else {
    const workspace = el("div", "flow-workspace");
    slot = qa ? createQaRegion() : null;
    workspace.append(article, ...(slot ? [slot] : []));
    root.replaceChildren(...top, workspace, ...(bar ? [bar] : []));
  }
  Object.assign(qaRegion, qa ? { key: qa.key, slot, onClose: qa.onClose } : { key: "", slot: null, onClose: null });
  root.classList.toggle("has-qa", !!slot);
  return slot;
}

/** iPad keyboard: the page follows the visual viewport, so content, transcript and composer all stay visible. */
export function trackViewport(win = globalThis) {
  const viewport = win.visualViewport;
  if (!viewport) return;
  const style = win.document.documentElement.style;
  const apply = () => {
    style.setProperty("--flow-vh", `${viewport.height}px`);
    style.setProperty("--flow-vtop", `${viewport.offsetTop}px`);
  };
  viewport.addEventListener("resize", apply);
  viewport.addEventListener("scroll", apply);
  apply();
}

export function readingContent(source) {
  const blocks = el("div", "flow-blocks");
  blocks.innerHTML = source.html || "";
  markKeywords(blocks, source.sources);
  return blocks;
}

export function renderFlow(root, model) {
  if (!root || !model) return;
  if (ui.chunkId !== model.chunkId) {
    ui.chunkId = model.chunkId || "";
    ui.itemId = "";
    ui.notesOpen = false;
  }
  const changed = model.itemId !== ui.itemId;
  if (changed) {
    ui.itemId = model.itemId || "";
  }
  const oldArticle = root.querySelector("#flow-copy");
  const scrollTop = changed ? 0 : (oldArticle?.scrollTop ?? 0);
  root.classList.add("flow");
  root.dataset.chunk = model.chunkId || "";
  root.dataset.item = model.itemId || "";
  root.dataset.mode = model.mode || model.status || "";
  root.dataset.cursor = String(model.cursor || 0);
  root.dataset.total = String(model.total || 0);

  const head = el("header", "flow-top");
  const count = el("p", "flow-count", model.total ? `${model.cursor} / ${model.total}` : "");
  count.id = "flow-count";
  const exit = button("flow-ask", "菜单");
  exit.id = "flow-menu-open";
  exit.addEventListener("click", () => model.onMenu());
  head.append(count);
  head.append(el("span", "flow-lesson-label", "补课"));
  const progress = el("div", "flow-progress");
  const fill = el("span");
  const ratio = model.total ? model.cursor / model.total : 0;
  fill.style.width = `${Math.round(ratio * 100)}%`;
  progress.append(fill);
  progress.setAttribute("aria-hidden", "true");

  const why = button("flow-ask", "笔记");
  why.id = "flow-why";
  why.addEventListener("click", () => {
    ui.notesOpen = !ui.notesOpen;
    model.refresh();
  });
  const tools = el("div", "flow-top-tools");
  tools.append(why, exit);
  head.append(tools);

  const article = el("article", "flow-copy");
  article.id = "flow-copy";
  if (changed) article.classList.add(model.animation === "back" ? "flow-slide-back" : "flow-slide-forward");
  article.append(drawLesson(model));
  if (ui.notesOpen) {
    const notes = el("section", "flow-notes");
    notes.id = "flow-notes";
    notes.append(el("p", "flow-note", "还没有档案"));
    article.prepend(notes);
  }
  paintFlow(root, { top: [head, progress], article, bar: drawBar(model) });
  article.scrollTop = scrollTop;
}
