const MENU_SELECTOR = "details.record-menu,details.member-menu,details.attendance-menu";

function closeRecordMenus(except = null) {
  document.querySelectorAll(MENU_SELECTOR + "[open]").forEach(menu => {
    if (menu !== except) menu.open = false;
  });
}

export function initRecordMenus() {
  if (document.documentElement.dataset.recordMenusReady === "true") return;
  document.documentElement.dataset.recordMenusReady = "true";

  document.addEventListener("click", event => {
    const target = event.target instanceof Element ? event.target : null;
    const menu = target?.closest(MENU_SELECTOR);
    const summary = target?.closest("summary");
    if (menu && summary && summary.parentElement === menu) {
      closeRecordMenus(menu);
      return;
    }
    if (!menu) closeRecordMenus();
  }, true);

  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const openMenu = document.querySelector(MENU_SELECTOR + "[open]");
    if (!openMenu) return;
    closeRecordMenus();
    openMenu.querySelector(":scope > summary")?.focus();
  });
}
