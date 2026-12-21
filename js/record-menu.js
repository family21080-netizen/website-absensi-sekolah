const MENU_SELECTOR = "details.record-menu,details.member-menu,details.attendance-menu";

function menuElement(target) {
  const element = target instanceof Element ? target : target?.parentElement;
  return element?.closest(MENU_SELECTOR) || null;
}

function closeRecordMenus(except = null) {
  document.querySelectorAll(MENU_SELECTOR + "[open]").forEach(menu => {
    if (menu === except) return;
    menu.open = false;
    const panel = menu.querySelector(":scope > div");
    if (panel) {
      panel.style.removeProperty("left");
      panel.style.removeProperty("top");
      panel.style.removeProperty("right");
      panel.style.removeProperty("width");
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

  const anchor = summary.getBoundingClientRect();
  const bounds = panel.getBoundingClientRect();
  const margin = 12;
  const gap = 6;
  const width = Math.min(Math.max(bounds.width, 180), window.innerWidth - margin * 2);
  const left = Math.max(margin, Math.min(anchor.right - width, window.innerWidth - width - margin));
  let top = anchor.bottom + gap;
  if (top + bounds.height > window.innerHeight - margin) {
    top = anchor.top - bounds.height - gap;
  }
  top = Math.max(margin, Math.min(top, window.innerHeight - bounds.height - margin));

  panel.style.width = width + "px";
  panel.style.left = left + "px";
  panel.style.top = top + "px";
  panel.style.visibility = "visible";
}

export function initRecordMenus() {
  if (document.documentElement.dataset.recordMenusReady === "true") return;
  document.documentElement.dataset.recordMenusReady = "true";

  // Delegasi berlaku juga untuk daftar yang dirender ulang dari Firestore.
  document.addEventListener("click", event => {
    const menu = menuElement(event.target);
    const summary = event.target instanceof Element ? event.target.closest("summary") : null;

    if (menu && summary && summary.parentElement === menu) {
      closeRecordMenus(menu);
      return;
    }

    if (menu) {
      requestAnimationFrame(() => closeRecordMenus());
      return;
    }

    closeRecordMenus();
  }, true);

  // Toggle terjadi setelah browser mengubah status <details>.
  document.addEventListener("toggle", event => {
    const menu = event.target;
    if (!(menu instanceof HTMLDetailsElement) || !menu.matches(MENU_SELECTOR)) return;
    if (menu.open) requestAnimationFrame(() => positionRecordMenu(menu));
    else {
      const panel = menu.querySelector(":scope > div");
      if (panel) {
        panel.style.removeProperty("left");
        panel.style.removeProperty("top");
        panel.style.removeProperty("right");
        panel.style.removeProperty("width");
        panel.style.removeProperty("visibility");
        panel.style.removeProperty("position");
      }
    }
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
