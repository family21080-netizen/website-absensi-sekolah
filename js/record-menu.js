const MENU_SELECTOR = "details.record-menu,details.member-menu,details.attendance-menu";

// position:fixed berubah acuan jika induk memakai transform.
// Netralisasi transform pada rantai induk selama menu terbuka.
function stabilizeMenuAncestors() {
  if (document.getElementById("record-menu-viewport-fix")) return;
  const style = document.createElement("style");
  style.id = "record-menu-viewport-fix";
  style.textContent = `
    *:has(details.record-menu[open]),
    *:has(details.member-menu[open]),
    *:has(details.attendance-menu[open]) {
      transform: none !important;
    }
  `;
  document.head.appendChild(style);
}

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

  const margin = 12;
  const gap = 6;
  const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth;

  // Ukur panel dalam keadaan tersembunyi, tanpa mengubah posisi tombol pemicu.
  panel.style.position = "fixed";
  panel.style.left = "0px";
  panel.style.top = "0px";
  panel.style.right = "auto";
  panel.style.visibility = "hidden";
  panel.style.maxHeight = "none";
  panel.style.overflowY = "auto";

  const anchor = summary.getBoundingClientRect();
  const width = Math.min(Math.max(panel.getBoundingClientRect().width, 180), viewportWidth - margin * 2);
  panel.style.width = width + "px";

  // Ukur tinggi setelah lebar final diterapkan agar pembungkusan teks akurat.
  const naturalHeight = panel.scrollHeight;
  const belowSpace = Math.max(0, viewportHeight - margin - anchor.bottom - gap);
  const aboveSpace = Math.max(0, anchor.top - gap - margin);

  // Prioritaskan bawah jika panel muat penuh. Pindah ke atas hanya jika perlu.
  const placeBelow = naturalHeight <= belowSpace
    ? true
    : naturalHeight <= aboveSpace
      ? false
      : belowSpace >= aboveSpace;
  const availableHeight = placeBelow ? belowSpace : aboveSpace;
  const panelMaxHeight = Math.max(0, Math.min(naturalHeight, availableHeight));
  panel.style.maxHeight = panelMaxHeight + "px";

  const left = Math.max(margin, Math.min(anchor.right - width, viewportWidth - width - margin));
  const measuredHeight = panel.getBoundingClientRect().height;
  const top = placeBelow
    ? anchor.bottom + gap
    : anchor.top - measuredHeight - gap;

  panel.style.width = width + "px";
  panel.style.left = left + "px";
  panel.style.top = Math.max(margin, top) + "px";
  panel.style.visibility = "visible";
}

export function initRecordMenus() {
  if (document.documentElement.dataset.recordMenusReady === "true") return;
  document.documentElement.dataset.recordMenusReady = "true";
  stabilizeMenuAncestors();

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

  // Scroll di dalam panel tidak boleh menutup panel itu sendiri.
  window.addEventListener("scroll", event => {
    const openMenu = document.querySelector(MENU_SELECTOR + "[open]");
    const panel = openMenu?.querySelector(":scope > div");
    if (panel && (event.target === panel || panel.contains(event.target))) return;
    closeRecordMenus();
  }, true);

  // Perubahan viewport hanya menghitung ulang posisi; tidak menutup/membuka ulang menu.
  window.addEventListener("resize", () => {
    const openMenu = document.querySelector(MENU_SELECTOR + "[open]");
    if (openMenu) requestAnimationFrame(() => positionRecordMenu(openMenu));
  });
}
