import "./penyimpanan-draf-lokal.js?v=20261228-safe-restore-v2";
// Perlindungan ringan untuk gangguan koneksi dan error halaman.
// Tidak mengulang operasi Firestore secara otomatis agar penulisan data tidak ganda.
const STYLE_ID = "absensi-ketahanan-style";
const BANNER_ID = "absensi-ketahanan-banner";
let hideNoticeTimer = null;

function siapkanTampilan() {
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${BANNER_ID}{position:fixed;z-index:10050;top:10px;left:50%;transform:translateX(-50%);
        width:min( calc(100% - 24px), 560px );padding:11px 14px;border:1px solid #d8e3f2;
        border-radius:12px;background:#f7faff;color:#294765;box-shadow:0 8px 28px rgba(25,55,90,.14);
        display:none;align-items:center;gap:10px;font:500 13px/1.5 Inter,system-ui,sans-serif}
      #${BANNER_ID}[data-kind="error"]{background:#fff8f1;border-color:#f0d8bd;color:#70451e}
      #${BANNER_ID}[data-kind="offline"]{background:#fff8f1;border-color:#f0d8bd;color:#70451e}
      #${BANNER_ID}[data-kind="success"]{background:#f1faf5;border-color:#cfe8d8;color:#24583b}
      #${BANNER_ID} .absensi-ketahanan-text{flex:1;min-width:0}
      #${BANNER_ID} button{border:0;background:transparent;color:inherit;font-size:18px;
        line-height:1;min-width:28px;min-height:28px;cursor:pointer}
      @media(prefers-reduced-motion:no-preference){#${BANNER_ID}{transition:opacity .18s ease}}
    `;
    document.head.appendChild(style);
  }
  let banner = document.getElementById(BANNER_ID);
  if (!banner) {
    banner = document.createElement("div");
    banner.id = BANNER_ID;
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");
    banner.innerHTML = '<span class="absensi-ketahanan-text"></span><button type="button" aria-label="Tutup pemberitahuan">×</button>';
    document.body.appendChild(banner);
    banner.querySelector("button").addEventListener("click", () => {
      banner.style.display = "none";
      if (hideNoticeTimer) clearTimeout(hideNoticeTimer);
    });
  }
  return banner;
}

function tampilkanPesan(pesan, jenis = "info", otomatisTutup = false) {
  if (!document.body) return;
  const banner = siapkanTampilan();
  banner.dataset.kind = jenis;
  banner.querySelector(".absensi-ketahanan-text").textContent = pesan;
  banner.style.display = "flex";
  if (hideNoticeTimer) clearTimeout(hideNoticeTimer);
  if (otomatisTutup) {
    hideNoticeTimer = setTimeout(() => {
      banner.style.display = "none";
    }, 5000);
  }
}

function periksaKoneksi() {
  if (!navigator.onLine) {
    tampilkanPesan("Koneksi internet terputus. Data belum tentu tersimpan. Periksa jaringan sebelum mengulangi tindakan.", "offline");
    return;
  }
  const infoJaringan = navigator.connection;
  const tipe = infoJaringan?.effectiveType;
  const rtt = Number(infoJaringan?.rtt || 0);
  const downlink = Number(infoJaringan?.downlink || 0);
  const jaringanLambat =
    tipe === "slow-2g" ||
    tipe === "2g" ||
    rtt >= 1500 ||
    (downlink > 0 && downlink < 0.25);

  if (jaringanLambat) {
    tampilkanPesan("Jaringan terdeteksi lambat. Tunggu hasil proses sebelum menekan tombol lagi.", "offline");
  }
}

window.addEventListener("offline", () => {
  tampilkanPesan("Koneksi internet terputus. Jangan ulangi penyimpanan sebelum memeriksa apakah data sudah masuk.", "offline");
});

window.addEventListener("online", () => {
  tampilkanPesan("Koneksi kembali tersedia. Periksa status data, lalu muat ulang bagian yang gagal jika diperlukan.", "success", true);
});

// Periksa ulang setelah halaman kembali dari cache browser atau tab latar belakang.
window.addEventListener("pageshow", periksaKoneksi);

window.addEventListener("error", event => {
  console.error("Gangguan JavaScript halaman:", event.error || event.message);
  tampilkanPesan("Sebagian fitur mengalami gangguan. Muat ulang halaman jika masalah terus terjadi.", "error");
});

window.addEventListener("unhandledrejection", event => {
  console.error("Proses halaman gagal:", event.reason);
  tampilkanPesan("Proses tidak berhasil diselesaikan. Periksa koneksi dan status data sebelum mencoba kembali.", "error");
});

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", periksaKoneksi, { once: true });
} else {
  periksaKoneksi();
}

const koneksi = navigator.connection;
if (koneksi?.addEventListener) {
  koneksi.addEventListener("change", periksaKoneksi);
}
