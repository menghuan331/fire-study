export function mountSourceDisclosure(article, trigger, source, state, refresh, renderContent, scrollTop = article.scrollTop) {
  if (!trigger) return;
  const toggle = () => {
    if (!state.open) state.returnTop = article.scrollTop;
    state.open = !state.open;
    state.scroll = state.open ? "source" : "return";
    refresh();
  };
  trigger.setAttribute("aria-expanded", String(!!state.open));
  trigger.setAttribute("aria-controls", "flow-source-panel");
  trigger.addEventListener("click", toggle);
  let panel;
  if (state.open) {
    panel = document.createElement("section");
    panel.className = "flow-source-panel";
    panel.id = "flow-source-panel";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "flow-source-close";
    close.setAttribute("aria-label", "收起原文");
    close.textContent = "×";
    close.addEventListener("click", toggle);
    panel.append(close, renderContent(source));
    article.append(panel);
    const anchor = String(source.anchor || "").match(/b(\d+)\s*$/)?.[1];
    for (const block of panel.querySelectorAll("[data-block-id]")) {
      if (block.dataset.blockId === anchor) block.classList.add("flow-anchor");
    }
  }
  // Restore only after appending the source, otherwise the shorter question clamps the offset.
  article.scrollTop = scrollTop;
  if (state.open && state.scroll === "source") {
    article.scrollTop += panel.getBoundingClientRect().top - article.getBoundingClientRect().top;
    state.scroll = "";
  } else if (!state.open && state.scroll === "return") {
    article.scrollTop = state.returnTop || 0;
    state.scroll = "";
    trigger.focus({ preventScroll: true });
  }
}
