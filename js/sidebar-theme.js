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
  // Delegasi memastikan tautan navigasi dinamis juga menutup sidebar HP.
  sidebar.addEventListener("click", event => {
    if (event.target.closest?.("a[href]")) closeMenu();
  });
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
      ["Data Seluruh Kelas","data-kelas-admin.html","fa-school"],["Data Guru","data-guru-admin.html","fa-chalkboard-user"],
      ["Data Siswa","data-siswa-admin.html","fa-user-graduate"],["Data Absensi","data-absensi-admin.html","fa-calendar-check"],
      ["Konten & Unggahan","kelola-materi.html","fa-cloud-arrow-up"],
      ["Laporan Sekolah","laporan-sekolah-admin.html","fa-chart-column"],["Riwayat Aktivitas","riwayat-aktivitas-admin.html","fa-clock-rotate-left"],
      ["Pengaturan Sistem","pengaturan-admin.html","fa-sliders"]
    ];
    const menuPengelola = [
      ["Dashboard Pengelola","dashboard-pengelola.html","fa-gauge-high"],
      ["Kelola Admin","admin-pengguna.html","fa-users-gear"],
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
      ["Manajemen Kelas","kelola-kelas.html","fa-users"],["Kelola Materi","kelola-materi.html","fa-book-open"],
      ["Tugas","tugas-guru.html","fa-file-pen"],["Materi","materi-guru.html","fa-book"],
      ["Pengumpulan Tugas","pengumpulan-guru.html","fa-folder-open"],["Pengumuman","pengumuman-guru.html","fa-bullhorn"],
      ["Anggota Kelas","anggota-guru.html","fa-users"],["Absensi","absensi-guru.html","fa-calendar-check"],
      ["Jadwal Pelajaran","jadwal-guru.html","fa-calendar-days"],["Riwayat","riwayat-guru.html","fa-clock-rotate-left"]
    ];
    const menuSiswa = [
      ["Dashboard","dashboard-siswa.html","fa-house"],["Ruang Kelas","ruang-kelas.html","fa-door-open"],
      ["Absensi Saya","absensi-saya.html","fa-calendar-check"],["Jadwal Pelajaran","jadwal-pelajaran.html","fa-calendar-days"],
      ["Materi Pelajaran","materi-pelajaran.html","fa-book-open"],["Tugas Saya","tugas-saya.html","fa-file-pen"],
      ["Pengumpulan Tugas","pengumpulan-tugas.html","fa-folder-open"],["Pengumuman Kelas","pengumuman-siswa.html","fa-bullhorn"],
      ["Anggota Kelas","anggota-kelas.html","fa-users"],["Riwayat Kehadiran","riwayat-kehadiran.html","fa-clock-rotate-left"]
    ];
    const profilePage = activeRole === "guru" ? "profil-guru.html" : activeRole === "siswa" ? "dashboard-siswa.html#profilePanel" : "profil-admin.html";
    const manager = activeRole === "developer_admin" || activeRole === "super_admin";
    let groups = [];
    const managerTestLinks = [
      ["Dashboard Guru","dashboard-guru.html","fa-chalkboard-user"],
      ["Dashboard Siswa","dashboard-siswa.html","fa-user-graduate"]
    ].filter(([,file]) => manager || roleValues.includes(file === "dashboard-guru.html" ? "guru" : "siswa"));
    if (manager) groups = [
      ["MENU PENGELOLA",menuPengelola],["PENGELOLAAN SEKOLAH",menuAdmin.filter(item => !["dashboard-admin.html","persetujuan-siswa.html","admin-pengguna.html"].includes(item[1]))],
      ...(managerTestLinks.length ? [["AKSES PENGUJIAN",managerTestLinks]] : [])
    ];
    else if (activeRole === "admin") groups = [["MENU ADMIN",menuAdmin]];
    else if (activeRole === "guru") groups = [["MENU GURU",menuGuru]];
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
      const target = link.getAttribute("href") || "";
      const role = target.endsWith("dashboard-guru.html") ? "guru"
        : target.endsWith("dashboard-siswa.html") ? "siswa" : "";
      if (!role || !manager) return;
      link.addEventListener("click", event => {
        try {
          sessionStorage.setItem("absensi.activeRole.v1", role);
          sessionStorage.removeItem("absensi.previewClassId");
          if (activeRole === "super_admin" || activeRole === "developer_admin") {
            sessionStorage.setItem("absensi.previewMode", "super_admin");
            sessionStorage.setItem("absensi.previewUserUid", user.uid);
          } else {
            sessionStorage.removeItem("absensi.previewMode");
            sessionStorage.removeItem("absensi.previewUserUid");
          }
        } catch (error) {
          event.preventDefault();
          console.error("Gagal menyiapkan mode dashboard:", error);
        }
      });
    };
    const makeLink = ([label,file,icon]) => {
      const [targetFile,targetHash] = file.toLowerCase().split("#");
      const active = currentFile === targetFile && (!targetHash || location.hash.toLowerCase() === "#" + targetHash);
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
    if (quickAccess) {
      const quickDescriptions = {
        "dashboard-pengelola.html":"Ringkasan utama pengelolaan sekolah",
        "tukar-peran.html":"Beralih ke tampilan Guru atau Siswa sesuai hak akun",
        "kelola-jabatan.html":"Atur jabatan dan hak peran pengguna",
        "persetujuan-guru.html":"Periksa pengajuan akun Guru",
        "penugasan-guru.html":"Tentukan Guru pengampu setiap kelas",
        "persetujuan-siswa.html":"Periksa dan setujui pengajuan Siswa",
        "sinkronisasi-anggota.html":"Periksa dan pulihkan sinkronisasi anggota",
        "buat-undangan.html":"Buat undangan pendaftaran Guru",
        "dashboard-guru.html":"Pratinjau tampilan Dashboard Guru",
        "dashboard-siswa.html":"Pratinjau tampilan Dashboard Siswa",
        "profil-admin.html":"Lihat profil akun pengelola"
      };
      const quickGroups = groups.concat(activeRole
        ? [["AKUN", [["Profil Saya", profilePage, "fa-user"]]]]
        : []);
      quickAccess.innerHTML = quickGroups.map(([heading, items]) =>
        '<div class="quick-group-title">' + heading + '</div>' +
        items.map(([label, file, icon]) =>
          '<a href="./' + file + '" class="quick-link">' +
            '<div class="quick-icon"><i class="fa-solid ' + icon + '"></i></div>' +
            '<div><strong>' + label + '</strong><small>' +
              (quickDescriptions[file.split("#")[0]] || "Buka halaman " + label) +
            '</small></div>' +
          '</a>'
        ).join("")
      ).join("");
      if (manager) {
        quickAccess.querySelectorAll('a[href="./dashboard-guru.html"],a[href="./dashboard-siswa.html"]').forEach(siapkanModeOperasional);
      }
    }

    // Akses Cepat Dashboard Siswa untuk mode sementara Pengelola memakai
    // daftar groups yang sama dengan navigasi, termasuk tautan untuk kembali.
    const studentQuickAccess = document.getElementById("studentQuickAccess");
    if (validPreview && activeRole === "siswa" && studentQuickAccess) {
      const roomCard = document.getElementById("roomQuickCard");
      const quickDescriptions = {
        "dashboard-siswa.html":"Ringkasan informasi siswa dan kelas",
        "ruang-kelas.html":"Pilih kelas aktif dan buka aktivitas kelas",
        "absensi-saya.html":"Lihat catatan kehadiran",
        "jadwal-pelajaran.html":"Lihat jadwal pelajaran",
        "materi-pelajaran.html":"Akses materi pembelajaran",
        "tugas-saya.html":"Lihat tugas yang diberikan",
        "pengumpulan-tugas.html":"Lihat pengumpulan tugas",
        "pengumuman-siswa.html":"Baca pengumuman kelas",
        "anggota-kelas.html":"Lihat anggota kelas",
        "riwayat-kehadiran.html":"Lihat riwayat kehadiran",
        "dashboard-pengelola.html":"Kembali ke pengelolaan utama sekolah"
      };
      const quickGroups = groups.concat([
        ["AKUN", [["Profil Saya", profilePage, "fa-user"]]]
      ]);
      studentQuickAccess.replaceChildren();

      quickGroups.forEach(([heading, items]) => {
        const headingElement = document.createElement("div");
        headingElement.className = "quick-group-title";
        headingElement.textContent = heading;
        studentQuickAccess.appendChild(headingElement);

        items.forEach(([label, file, icon]) => {
          if (file === "ruang-kelas.html" && roomCard) {
            studentQuickAccess.appendChild(roomCard);
            return;
          }

          const link = document.createElement("a");
          link.href = "./" + file;
          link.className = "quick-link";

          const iconElement = document.createElement("i");
          iconElement.className = "fa-solid " + icon;
          iconElement.setAttribute("aria-hidden", "true");

          const titleElement = document.createElement("strong");
          titleElement.textContent = label;

          const descriptionElement = document.createElement("span");
          descriptionElement.textContent = quickDescriptions[file.split("#")[0]] || ("Buka halaman " + label);

          link.append(iconElement, titleElement, descriptionElement);
          if (file === "dashboard-pengelola.html") {
            link.addEventListener("click", hapusModeSiswaPengelola);
          }
          studentQuickAccess.appendChild(link);
        });
      });
    }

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