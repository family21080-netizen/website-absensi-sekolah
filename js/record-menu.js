const MENU_SELECTOR = "details.record-menu,details.member-menu,details.attendance-menu";

function closeRecordMenus(except = null) {
  document.querySelectorAll(MENU_SELECTOR + "[open]").forEach(menu => {
    if (menu === except) return;
    menu.open = false;
    menu.classList.remove("menu-open-up", "menu-align-left");
    const panel = menu.querySelector(":scope > div");
    if (panel) {
      panel.style.removeProperty("max-height");
      panel.style.removeProperty("overflow-y");
    }
  });
}

function positionRecordMenu(menu) {
  if (!menu?.open) return;
  const summary = menu.querySelector(":scope > summary");
  const panel = menu.querySelector(":scope > div");
  if (!summary || !panel) return;

  // Panel tetap absolute di dalam details: koordinatnya selalu mengikuti
  // tombol pemicu, tanpa position:fixed dan tanpa mengubah DOM.
  menu.classList.remove("menu-open-up", "menu-align-left");
  panel.style.maxHeight = "none";
  panel.style.overflowY = "auto";

  const margin = 12;
  const gap = 6;
  const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
  const anchor = summary.getBoundingClientRect();
  const width = Math.min(Math.max(panel.getBoundingClientRect().width, 180), viewportWidth - margin * 2);
  const naturalHeight = panel.scrollHeight;
  const belowSpace = Math.max(0, viewportHeight - margin - anchor.bottom - gap);
  const aboveSpace = Math.max(0, anchor.top - gap - margin);

  const placeBelow = naturalHeight <= belowSpace
    ? true
    : naturalHeight <= aboveSpace
      ? false
      : belowSpace >= aboveSpace;

  menu.classList.toggle("menu-open-up", !placeBelow);
  // Pilih sisi horizontal yang tidak keluar dari viewport.
  menu.classList.toggle("menu-align-left", anchor.right - width < margin);

  const availableHeight = placeBelow ? belowSpace : aboveSpace;
  panel.style.maxHeight = Math.max(80, Math.min(naturalHeight, availableHeight)) + "px";
}

export function initRecordMenus() {
  if (document.documentElement.dataset.recordMenusReady === "true") return;
  document.documentElement.dataset.recordMenusReady = "true";

  document.addEventListener("click", event => {
    const menu = event.target instanceof Element ? event.target.closest(MENU_SELECTOR) : null;
    const summary = event.target instanceof Element ? event.target.closest("summary") : null;
    if (menu && summary && summary.parentElement === menu) {
      closeRecordMenus(menu);
      return;
    }
    if (menu) return;
    closeRecordMenus();
  }, true);

  document.addEventListener("toggle", event => {
    const menu = event.target;
    if (!(menu instanceof HTMLDetailsElement) || !menu.matches(MENU_SELECTOR)) return;
    if (menu.open) requestAnimationFrame(() => positionRecordMenu(menu));
    else {
      menu.classList.remove("menu-open-up", "menu-align-left");
      const panel = menu.querySelector(":scope > div");
      if (panel) {
        panel.style.removeProperty("max-height");
        panel.style.removeProperty("overflow-y");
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

  window.addEventListener("scroll", event => {
    const openMenu = document.querySelector(MENU_SELECTOR + "[open]");
    const panel = openMenu?.querySelector(":scope > div");
    if (panel && (event.target === panel || panel.contains(event.target))) return;
    closeRecordMenus();
  }, true);

  window.addEventListener("resize", () => {
    const openMenu = document.querySelector(MENU_SELECTOR + "[open]");
    if (openMenu) requestAnimationFrame(() => positionRecordMenu(openMenu));
  });
}
