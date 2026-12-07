const MENU_SELECTOR = "details.record-menu,details.member-menu,details.attendance-menu";

function closeRecordMenus(except = null) {
  document.querySelectorAll(MENU_SELECTOR + "[open]").forEach(menu => {
    if (menu === except) return;
    menu.open = false;
    const panel = menu.querySelector(":scope > div");
    if (panel) {
      panel.style.removeProperty("left");
      panel.style.removeProperty("top");
      panel.style.removeProperty("right");
      panel.style.removeProperty("visibility");
      panel.style.removeProperty("position");
    }
  });
}

function positionRecordMenu(menu) {
  if (!menu?.open) return;
  const summary = menu.querySelector(":scope > summary");
  const panel = menu.querySelector(":scope > div");
  if (!summary || !panel) return;

  panel.style.position = "fixed";
  panel.style.left = "0px";
  panel.style.top = "0px";
  panel.style.right = "auto";
  panel.style.visibility = "hidden";
  panel.style.display = "grid";

  const anchor = summary.getBoundingClientRect();
  const bounds = panel.getBoundingClientRect();
  const margin = 12;
  const gap = 6;
  const width = Math.min(bounds.width, Math.max(160, window.innerWidth - margin * 2));
  const left = Math.max(margin, Math.min(anchor.right - width, window.innerWidth - width - margin));
  let top = anchor.bottom + gap;
  if (top + bounds.height > window.innerHeight - margin) {
    top = anchor.top - bounds.height - gap;
  }
  top = Math.max(margin, Math.min(top, window.innerHeight - bounds.height - margin));

  panel.style.width = width + "px";
  panel.style.left = left + "px";
  panel.style.top = top + "px";
  panel.style.visibility = "";
}

export function initRecordMenus() {
  if (document.documentElement.dataset.recordMenusReady === "true") return;
  document.documentElement.dataset.recordMenusReady = "true";

  document.addEventListener("click", event => {
    const summary = event.target.closest("summary");
    const menu = summary?.parentElement?.matches(MENU_SELECTOR) ? summary.parentElement : null;

    if (menu) {
      closeRecordMenus(menu);
      requestAnimationFrame(() => {
        if (menu.open) positionRecordMenu(menu);
      });
      return;
    }

    const insideMenu = event.target.closest(MENU_SELECTOR);
    if (insideMenu) {
      closeRecordMenus();
      return;
    }

    closeRecordMenus();
  }, true);

  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const openMenu = document.querySelector(MENU_SELECTOR + "[open]");
    if (!openMenu) return;
    closeRecordMenus();
    openMenu.querySelector(":scope > summary")?.focus();
  });

  window.addEventListener("scroll", () => closeRecordMenus(), true);
  window.addEventListener("resize", () => closeRecordMenus());
}
