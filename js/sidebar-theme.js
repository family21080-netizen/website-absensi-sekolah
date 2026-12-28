import "./ketahanan-sistem.js";
import { auth } from "./firebase.js";
import { getProfilSesi } from "./session-akun.js?v=20261225-session-shared-v3";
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
  const focusableSelector = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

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
    document.body.style.top = "-" + savedScrollY + "px";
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

  const aturAksesibilitas = (open = sidebar.classList.contains("open")) => {
    const hidden = mobileNav.matches && !open;
    sidebar.setAttribute("aria-hidden", String(hidden));
    sidebar.inert = hidden;
    overlay.setAttribute("aria-hidden", String(!mobileNav.matches || !open));
    menuButton?.setAttribute("aria-expanded", String(mobileNav.matches && open));
    menuButton?.setAttribute("aria-label", mobileNav.matches && open ? "Tutup menu" : "Buka menu");
  };

  const closeMenu = ({ restoreFocus = false } = {}) => {
    const wasOpen = sidebar.classList.contains("open");
    sidebar.classList.remove("open");
    overlay.classList.remove("show");
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.pointerEvents = "none";
    unlockPageScroll();
    aturAksesibilitas(false);
    if (restoreFocus && wasOpen) menuButton?.focus({ preventScroll: true });
  };

  const openMenu = () => {
    if (!mobileNav.matches) return;
    sidebar.classList.add("open");
    overlay.classList.add("show");
    overlay.setAttribute("aria-hidden", "false");
    overlay.style.pointerEvents = "auto";
    lockPageScroll();
    aturAksesibilitas(true);
    const firstLink = [...sidebar.querySelectorAll(focusableSelector)]
      .find(el => el.getClientRects().length > 0);
    firstLink?.focus({ preventScroll: true });
  };

  window.closeSharedSidebar = () => closeMenu({ restoreFocus: true });
  menuButton?.setAttribute("aria-controls", sidebar.id || "sidebar");
  aturAksesibilitas(false);

  menuButton?.addEventListener("click", () => {
    if (sidebar.classList.contains("open")) closeMenu({ restoreFocus: true });
    else openMenu();
  });
  overlay.addEventListener("click", () => closeMenu({ restoreFocus: true }));
  sidebar.addEventListener("click", event => {
    if (event.target.closest?.("a[href]")) closeMenu();
  });

  document.addEventListener("keydown", event => {
    if (!mobileNav.matches || !sidebar.classList.contains("open")) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu({ restoreFocus: true });
      return;
    }
    if (event.key !== "Tab") return;
    const items = [...sidebar.querySelectorAll(focusableSelector)]
      .filter(el => el.getClientRects().length > 0);
    if (!items.length) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || !sidebar.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !sidebar.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  });

  const handleViewportChange = () => {
    closeMenu();
    aturAksesibilitas(false);
  };
  if (mobileNav.addEventListener) mobileNav.addEventListener("change", handleViewportChange);
  else mobileNav.addListener(handleViewportChange);
}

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


    // Navigasi terpusat: isi menu ditentukan oleh peran dari profil akun.
    const normalisasiPeran = value => (Array.isArray(value) ? value : (typeof value === "string" ? [value] : []))
      .filter(item => typeof item === "string").map(item => item.trim().toLowerCase()).filter(Boolean);
    const roleValues = normalisasiPeran(profile.peran);
    let requestedRole = "", previewMode = "", previewUid = "";
    try {
      requestedRole = sessionStorage.getItem("absensi.activeRole.v1") || "";
      previewMode = sessionStorage.getItem("absensi.previewMode") || "";
      previewUid = sessionStorage.getItem("absensi.previewUserUid") || "";
    } catch (_) {}
    const validPreview = (roleValues.includes("super_admin") || roleValues.includes("developer_admin"))
      && previewMode === "super_admin"
      && previewUid === user.uid
      && ["guru", "siswa"].includes(requestedRole);
    const selectedRoleAllowed = roleValues.includes(requestedRole)
      && !(requestedRole === "admin" && (roleValues.includes("developer_admin") || roleValues.includes("super_admin")))
      && !(roleValues.includes("super_admin") && ["guru", "siswa"].includes(requestedRole) && !validPreview);
    const activeRole = selectedRoleAllowed || validPreview
      ? requestedRole
      : (roleValues.includes("developer_admin") ? "developer_admin"
        : roleValues.includes("super_admin") ? "super_admin" : roleValues.includes("admin") ? "admin"
        : roleValues.includes("guru") ? "guru" : roleValues.includes("siswa") ? "siswa" : "");
    const menuAdmin = [
      ["Dashboard","dashboard-admin.html","fa-house"],["Persetujuan Siswa","persetujuan-siswa.html","fa-user-check"],
      ["Kelola Pengguna","admin-pengguna.html","fa-users-gear"],["Kelola Kelas","kelola-kelas.html","fa-door-open"],
      ["Mata Pelajaran","kelola-mata-pelajaran.html","fa-book"],["Kelas Pembelajaran","kelas-pembelajaran.html","fa-layer-group"],["Kelola Jurusan","kelola-jurusan.html","fa-diagram-project"],
      ["Data Seluruh Kelas","data-kelas-admin.html","fa-school"],["Data Guru","data-guru-admin.html","fa-chalkboard-user"],
      ["Data Siswa","data-siswa-admin.html","fa-user-graduate"],["Data Absensi","data-absensi-admin.html","fa-calendar-check"],
      ["Konten & Unggahan","kelola-materi.html","fa-cloud-arrow-up"],
      ["Laporan Sekolah","laporan-sekolah-admin.html","fa-chart-column"],["Riwayat Aktivitas","riwayat-aktivitas-admin.html","fa-clock-rotate-left"],
      ["Pengaturan Sistem","pengaturan-admin.html","fa-sliders"]
    ];
    const menuPengelola = [
      ["Dashboard Pengelola","dashboard-pengelola.html","fa-gauge-high"],
      ["Kelola Admin","admin-pengguna.html","fa-users-gear"],
      ["Mata Pelajaran","kelola-mata-pelajaran.html","fa-book"],["Kelas Pembelajaran","kelas-pembelajaran.html","fa-layer-group"],["Kelola Jurusan","kelola-jurusan.html","fa-diagram-project"],
      ["Kelola Jabatan","kelola-jabatan.html","fa-user-shield"],
      ["Tukar Peran","tukar-peran.html","fa-repeat"],
      ["Persetujuan Guru","persetujuan-guru.html","fa-user-check"],
      ["Penugasan Guru","penugasan-guru.html","fa-chalkboard-user"],
      ["Persetujuan Siswa","persetujuan-siswa.html","fa-user-graduate"],
      ["Sinkronisasi Anggota","sinkronisasi-anggota.html","fa-arrows-rotate"],
      ["Buat Kode Undangan","buat-undangan.html","fa-ticket"]
    ];
    const menuGuru = [
      ["Dashboard","dashboard-guru.html","fa-house"],["Ruang Kelas","ruang-kelas-guru.html","fa-door-open"],
      ["Manajemen Kelas","kelola-kelas.html","fa-users"],
      ["Mata Pelajaran","kelola-mata-pelajaran.html","fa-book"],["Kelas Pembelajaran","kelas-pembelajaran.html","fa-layer-group"],["Kelola Jurusan","kelola-jurusan.html","fa-diagram-project"],["Kelola Materi","kelola-materi.html","fa-book-open"],
      ["Tugas","tugas-guru.html","fa-file-pen"],
      ["Pengumpulan Tugas","pengumpulan-guru.html","fa-folder-open"],["Pengumuman","pengumuman-guru.html","fa-bullhorn"],
      ["Anggota Kelas","anggota-guru.html","fa-users"],["Absensi","absensi-guru.html","fa-calendar-check"],["Data Absensi","data-absensi-guru.html","fa-table-list"],
      ["Jadwal Pelajaran","jadwal-guru.html","fa-calendar-days"],["Riwayat Kehadiran","riwayat-guru.html","fa-clock"],["Riwayat Aktivitas","riwayat-aktivitas-guru.html","fa-clock-rotate-left"]
    ];
    const menuSiswa = [
      ["Dashboard","dashboard-siswa.html","fa-house"],["Ruang Kelas","ruang-kelas.html","fa-door-open"],
      ["Kelas Pembelajaran","kelas-pembelajaran.html","fa-layer-group"],
      ["Absensi Saya","absensi-saya.html","fa-calendar-check"],["Jadwal Pelajaran","jadwal-pelajaran.html","fa-calendar-days"],
      ["Materi Pelajaran","materi-pelajaran.html","fa-book-open"],["Tugas Saya","tugas-saya.html","fa-file-pen"],
      ["Pengumpulan Tugas","pengumpulan-tugas.html","fa-folder-open"],["Pengumuman Kelas","pengumuman-siswa.html","fa-bullhorn"],
      ["Anggota Kelas","anggota-kelas.html","fa-users"],["Riwayat Kehadiran","riwayat-kehadiran.html","fa-clock-rotate-left"]
    ];
    const profilePage = activeRole === "guru" ? "profil-guru.html" : activeRole === "siswa" ? "profil-siswa.html" : "profil-admin.html";
    const manager = activeRole === "developer_admin" || activeRole === "super_admin";
    let groups = [];
    const managerTestLinks = [
      ["Dashboard Guru","dashboard-guru.html?mode=super_admin&role=guru","fa-chalkboard-user"],
      ["Dashboard Siswa","dashboard-siswa.html?mode=super_admin&role=siswa","fa-user-graduate"]
    ].filter(() => manager);
    if (manager) groups = [
      ["MENU PENGELOLA",menuPengelola],["PENGELOLAAN SEKOLAH",menuAdmin.filter(item => !["dashboard-admin.html","persetujuan-siswa.html","admin-pengguna.html"].includes(item[1]))],
      ["AKSES DASHBOARD",managerTestLinks]
    ];
    else if (activeRole === "admin") groups = [["MENU ADMIN",menuAdmin]];
    else if (activeRole === "guru") {
      groups = [["MENU GURU",menuGuru]];
      if (validPreview) {
        groups.push(["PENGELOLA", [[
          "Kembali ke Dashboard Pengelola",
          "dashboard-pengelola.html",
          "fa-arrow-left"
        ]]]);
      }
    }
    else if (activeRole === "siswa") {
      groups = [["MENU SISWA",menuSiswa]];
      if (validPreview) {
        groups.push(["PENGELOLA", [[
          "Kembali ke Dashboard Pengelola",
          "dashboard-pengelola.html",
          "fa-arrow-left"
        ]]]);
      }
    }
    const currentFile = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    const siapkanModeOperasional = link => {
      let file = "";
      try { file = new URL(link.href, location.href).pathname.split("/").pop().toLowerCase(); } catch (_) {}
      const role = file === "dashboard-guru.html" ? "guru"
        : file === "dashboard-siswa.html" ? "siswa" : "";
      if (!role || !manager) return;
      link.addEventListener("click", event => {
        try {
          sessionStorage.setItem("absensi.activeRole.v1", role);
          sessionStorage.removeItem("absensi.previewClassId");
          if (manager) {
            sessionStorage.setItem("absensi.previewMode", "super_admin");
            sessionStorage.setItem("absensi.previewUserUid", user.uid);
          } else {
            // Kedua jabatan tertinggi boleh memakai mode operasional sementara.
            sessionStorage.setItem("absensi.previewMode", "super_admin");
            sessionStorage.setItem("absensi.previewUserUid", user.uid);
          }
        } catch (error) {
          event.preventDefault();
          console.error("Gagal menyiapkan mode dashboard:", error);
        }
      });
    };
    const makeLink = ([label,file,icon]) => {
      let targetFile = "", targetHash = "";
      try {
        const targetUrl = new URL("./" + file, location.href);
        targetFile = targetUrl.pathname.split("/").pop().toLowerCase();
        targetHash = targetUrl.hash.toLowerCase();
      } catch (_) {}
      const active = currentFile === targetFile && (!targetHash || location.hash.toLowerCase() === targetHash);
      return '<a href="./' + file + '" class="nav-link' + (active ? ' active' : '') + '"' +
        (active ? ' aria-current="page"' : '') + '><i class="fa-solid ' + icon + '"></i><span>' + label + '</span></a>';
    };
    const preservedRoomLink = sidebar.querySelector("a[data-room-link]");
    const preservedProfileLink = sidebar.querySelector("#profileMenuLink");
    sidebar.querySelector("#roleNavigation")?.remove();
    sidebar.querySelectorAll(".nav-label,.nav-title,nav").forEach(node => node.remove());
    sidebar.querySelectorAll(":scope > a.nav-link").forEach(node => node.remove());
    const navigation = document.createElement("div");
    navigation.id = "roleNavigation";
    navigation.className = "role-navigation";
    navigation.innerHTML = groups.map(([heading,items]) =>
      '<div class="nav-label">' + heading + '</div><nav class="nav-menu">' + items.map(makeLink).join("") + '</nav>'
    ).join("") + (activeRole
      ? '<div class="nav-label">AKUN</div><nav class="nav-menu">' + makeLink(["Profil Saya",profilePage,"fa-user"]) + '</nav>'
      : '<div class="nav-label">AKUN</div><p class="nav-link">Peran akun belum dikenali.</p>');
    if (manager) {
      navigation.querySelectorAll('a[href="./dashboard-guru.html"],a[href="./dashboard-siswa.html"]').forEach(siapkanModeOperasional);
    }
    if (activeRole === "siswa") {
      const roomTarget = navigation.querySelector('a[href="./ruang-kelas.html"]');
      if (roomTarget && preservedRoomLink) {
        preservedRoomLink.href = "./ruang-kelas.html";
        roomTarget.replaceWith(preservedRoomLink);
      }
      const profileTarget = navigation.querySelector('a[href="./dashboard-siswa.html#profilePanel"]');
      if (profileTarget && preservedProfileLink) {
        preservedProfileLink.href = "./dashboard-siswa.html#profilePanel";
        profileTarget.replaceWith(preservedProfileLink);
      }
    }
    const hapusModeSiswaPengelola = () => {
      try {
        [
          "absensi.activeRole.v1",
          "absensi.previewMode",
          "absensi.previewUserUid",
          "absensi.previewClassId"
        ].forEach(key => sessionStorage.removeItem(key));
      } catch (_) {}
    };
    if (validPreview) {
      navigation.querySelectorAll('a[href="./dashboard-pengelola.html"]').forEach(link => {
        link.addEventListener("click", hapusModeSiswaPengelola);
      });
    }

    const brand = sidebar.querySelector(".brand");
    if (brand) brand.insertAdjacentElement("afterend",navigation);
    else sidebar.insertBefore(navigation,sidebar.firstChild);
    sidebar.dataset.activeRole = activeRole || "unknown";

    // Akses Cepat menggunakan sumber data groups yang sama dengan navigasi sidebar.
    // Dengan demikian tautan, label, ikon, dan hak tampil tidak berbeda antarbagian.
    const quickAccess = document.getElementById("managerQuickAccess");
    if (quickAccess && manager) {
      // Pertahankan 15 tombol statis dan tata letak dua kolom.
      quickAccess.querySelectorAll('a[href*="dashboard-guru.html"],a[href*="dashboard-siswa.html"]')
        .forEach(siapkanModeOperasional);
    }

    // Akses Cepat Siswa tidak dibangun ulang dari sidebar.
    // dashboard-siswa.html sudah memiliki tab Pilih Kelas, Ruang Kelas,
    // Pilih Peran, dan kartu navigasi lain. Mempertahankan DOM asli mencegah
    // kontrol khusus tersebut terhapus saat navigasi sidebar dimuat.

    const name = profile.namaLengkap || profile["Nama lengkap "] || user.displayName || user.email || "Pengguna";
    const roles = normalisasiPeran(profile.peran);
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