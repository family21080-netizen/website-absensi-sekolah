import { auth, db } from "./firebase.js";
import { logout } from "./auth.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const sidebar = document.querySelector("#sidebar, #guruSidebar, aside.sidebar");
if (sidebar) {
  let overlay = document.querySelector("#sidebarOverlay, #overlay.shared-sidebar-overlay, .shared-sidebar-overlay");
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

  const closeMenu = () => {
    sidebar.classList.remove("open");
    overlay.classList.remove("show");

    // Paksa overlay langsung nonaktif agar tidak meninggalkan lapisan gelap.
    overlay.style.setProperty("opacity", "0", "important");
    overlay.style.setProperty("visibility", "hidden", "important");
    overlay.style.setProperty("pointer-events", "none", "important");
    overlay.style.setProperty("transition", "none", "important");
    overlay.setAttribute("aria-hidden", "true");

    menuButton?.setAttribute("aria-expanded", "false");
  };
  const openMenu = () => {
    overlay.removeAttribute("aria-hidden");
    overlay.style.removeProperty("opacity");
    overlay.style.removeProperty("visibility");
    overlay.style.removeProperty("pointer-events");
    overlay.style.removeProperty("transition");

    sidebar.classList.add("open");
    overlay.classList.add("show");
    menuButton?.setAttribute("aria-expanded", "true");
  };
  menuButton?.addEventListener("click", openMenu);
  overlay.addEventListener("click", closeMenu);
  sidebar.querySelectorAll("a").forEach(link => link.addEventListener("click", closeMenu));
  document.addEventListener("keydown", event => { if (event.key === "Escape") closeMenu(); });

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
      const snap = await getDoc(doc(db, "sekolah", "utama", "pengguna", user.uid));
      if (snap.exists()) profile = snap.data();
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