import "./ketahanan-sistem.js";
import { auth } from "./firebase.js";
import { getProfilSesi } from "./session-akun.js";
import { logout } from "./auth.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";


// Memuat awal halaman internal saat pengguna mulai mengarah ke tautan.
 // Hanya HTML satu-origin yang diprefetch; tidak menyimpan data akun atau data Firestore.
const halamanSudahDiprefetch = new Set();
function prefetchHalamanInternal(link) {
  if (!link || link.hasAttribute("download") || link.target === "_blank") return;
  if (navigator.connection?.saveData ||
      ["slow-2g", "2g"].includes(navigator.connection?.effectiveType)) return;

  let tujuan;
  try { tujuan = new URL(link.href, location.href); } catch (_) { return; }
  if (tujuan.origin !== location.origin ||
      !/\.html$/i.test(tujuan.pathname) ||
      tujuan.pathname === location.pathname ||
      tujuan.search) return;

  const href = tujuan.href;
  if (halamanSudahDiprefetch.has(href)) return;
  halamanSudahDiprefetch.add(href);

  const hint = document.createElement("link");
  hint.rel = "prefetch";
  hint.as = "document";
  hint.href = href;
  document.head.appendChild(hint);
}

document.addEventListener("pointerover", event => {
  const link = event.target.closest?.("a[href]");
  if (link) prefetchHalamanInternal(link);
}, { passive: true });

document.addEventListener("focusin", event => {
  const link = event.target.closest?.("a[href]");
  if (link) prefetchHalamanInternal(link);
});

document.addEventListener("touchstart", event => {
  const link = event.target.closest?.("a[href]");
  if (link) prefetchHalamanInternal(link);
}, { passive: true });

const sidebar = document.querySelector("#sidebar, #guruSidebar, aside.sidebar");
if (sidebar) {
  let overlay = document.querySelector("#sidebarOverlay, #overlay, .shared-sidebar-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.className = "shared-sidebar-overlay";
    overlay.id = "sharedSidebarOverlay";
    document.body.appendChild(overlay);
  } else {
    overlay.classList.add("shared-sidebar-overlay");
  }

  let menuButton = document.querySelector("#menuBtn, #menuButton, .menu-btn, .menu-button, .menu-toggle, .mobile-menu");
  if (!menuButton) {
    const topbar = document.querySelector(".topbar, .top, header");
    if (topbar) {
      menuButton = document.createElement("button");
      menuButton.type = "button";
      menuButton.className = "menu-btn";
      menuButton.setAttribute("aria-label", "Buka menu");
      menuButton.innerHTML = '<i class="fa-solid fa-bars" aria-hidden="true"></i>';
      topbar.insertBefore(menuButton, topbar.firstChild);
    }
  }

  let savedScrollY = 0;
  let savedBodyStyles = null;
  const mobileNav = window.matchMedia("(max-width: 850px)");

  const lockPageScroll = () => {
    if (!mobileNav.matches || savedBodyStyles) return;
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    savedBodyStyles = {
      position: document.body.style.position,
      top: document.body.style.top,
      left: document.body.style.left,
      right: document.body.style.right,
      width: document.body.style.width,
      overflow: document.body.style.overflow
    };
    document.body.style.position = "fixed";
    document.body.style.top = `-${savedScrollY}px`;
    document.body.style.left = "0";
    document.body.style.right = "0";
    document.body.style.width = "100%";
    document.body.style.overflow = "hidden";
    document.documentElement.classList.add("sidebar-page-locked");
  };

  const unlockPageScroll = () => {
    if (!savedBodyStyles) return;
    Object.assign(document.body.style, savedBodyStyles);
    savedBodyStyles = null;
    document.documentElement.classList.remove("sidebar-page-locked");
    window.scrollTo(0, savedScrollY);
  };

  const closeMenu = () => {
    sidebar.classList.remove("open");
    overlay.classList.remove("show");
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.pointerEvents = "none";
    menuButton?.setAttribute("aria-expanded", "false");
    unlockPageScroll();
  };

  const openMenu = () => {
    if (!mobileNav.matches) return;
    overlay.setAttribute("aria-hidden", "false");
    overlay.style.pointerEvents = "auto";
    sidebar.classList.add("open");
    overlay.classList.add("show");
    menuButton?.setAttribute("aria-expanded", "true");
    lockPageScroll();
  };

  window.closeSharedSidebar = closeMenu;
  menuButton?.setAttribute("aria-controls", sidebar.id || "sidebar");
  menuButton?.setAttribute("aria-expanded", "false");
  menuButton?.addEventListener("click", () => {
    if (sidebar.classList.contains("open")) closeMenu();
    else openMenu();
  });
  overlay.addEventListener("click", closeMenu);
  sidebar.querySelectorAll("a").forEach(link => link.addEventListener("click", closeMenu));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && sidebar.classList.contains("open")) closeMenu();
  });
  const handleViewportChange = () => {
    if (!mobileNav.matches) closeMenu();
  };
  if (mobileNav.addEventListener) mobileNav.addEventListener("change", handleViewportChange);
  else mobileNav.addListener(handleViewportChange);

  const hasExistingProfile = sidebar.querySelector("#sidebarAvatar") && sidebar.querySelector("#sidebarName");
  if (!hasExistingProfile && !sidebar.querySelector(".shared-sidebar-account")) {
    const legacyLogout = sidebar.querySelector("#logoutButton, #logoutBtn");
    if (legacyLogout) legacyLogout.style.display = "none";

    const account = document.createElement("section");
    account.className = "shared-sidebar-account";
    account.innerHTML = `
      <div class="shared-account-user">
        <div class="shared-account-avatar" id="sharedAccountAvatar"><i class="fa-solid fa-user"></i></div>
        <div class="shared-account-meta">
          <strong id="sharedAccountName">Memuat akun...</strong>
          <span id="sharedAccountRole">Pengguna</span>
        </div>
      </div>
      <button class="shared-logout" id="sharedLogoutButton" type="button">
        <i class="fa-solid fa-right-from-bracket"></i> Keluar dari akun
      </button>`;
    sidebar.appendChild(account);

    document.getElementById("sharedLogoutButton").addEventListener("click", async () => {
      const oldButton = sidebar.querySelector("#logoutButton, #logoutBtn");
      if (oldButton) { oldButton.click(); return; }
      const button = document.getElementById("sharedLogoutButton");
      button.disabled = true;
      button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Keluar...';
      try { await logout(); location.replace("./index.html"); }
      catch (error) {
        console.error("Logout gagal:", error);
        button.disabled = false;
        button.innerHTML = '<i class="fa-solid fa-right-from-bracket"></i> Keluar dari akun';
        alert("Tidak dapat keluar dari akun. Silakan coba lagi.");
      }
    });
  }

  onAuthStateChanged(auth, async user => {
    if (!user) return;
    let profile = {};
    try {
      profile = await getProfilSesi(user) || {};
    } catch (error) { console.warn("Profil sidebar tidak dapat dimuat:", error); }

    const name = profile.namaLengkap || profile["Nama lengkap "] || user.displayName || user.email || "Pengguna";
    const roles = Array.isArray(profile.peran) ? profile.peran : (typeof profile.peran === "string" ? [profile.peran] : []);
    const roleLabels = {developer_admin:"Pengembang",super_admin:"Admin Utama",admin:"Admin",guru:"Guru",siswa:"Siswa"};
    const role = roles.map(value => roleLabels[value] || value).join(" / ") || "Pengguna";
    const photo = user.photoURL || profile.fotoProfil || profile.photoURL || profile.fotoUrl || "";

    const nameTarget = document.getElementById("sharedAccountName");
    const roleTarget = document.getElementById("sharedAccountRole");
    const avatarTarget = document.getElementById("sharedAccountAvatar");
    if (nameTarget) nameTarget.textContent = name;
    if (roleTarget) roleTarget.textContent = role;
    if (avatarTarget && photo) {
      const image = document.createElement("img");
      image.src = photo; image.alt = "Foto profil";
      image.onerror = () => { avatarTarget.innerHTML = '<i class="fa-solid fa-user"></i>'; };
      avatarTarget.replaceChildren(image);
    }

    const existingName = sidebar.querySelector("#sidebarName");
    const existingAvatar = sidebar.querySelector("#sidebarAvatar");
    const existingRole = sidebar.querySelector("#sidebarRole");
    if (existingName && !existingName.textContent.trim()) existingName.textContent = name;
    if (existingRole && !existingRole.textContent.trim()) existingRole.textContent = role;
    if (existingAvatar && photo && !existingAvatar.querySelector("img")) {
      const image = document.createElement("img"); image.src = photo; image.alt = "Foto profil";
      existingAvatar.replaceChildren(image);
    }
  });
}