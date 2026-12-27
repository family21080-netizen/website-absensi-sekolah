const LABELS = {
  id:"ID Data", uid:"ID Pengguna", namaLengkap:"Nama Lengkap", namaSiswa:"Nama Siswa",
  namaKelas:"Nama Kelas", namaGuru:"Nama Guru", email:"Email", peran:"Peran",
  statusAkun:"Status Akun", statusKelas:"Status Kelas", statusKeanggotaan:"Status Keanggotaan",
  nomorAbsen:"Nomor Absen", idKelas:"ID Kelas", kapasitasSiswa:"Kapasitas Siswa",
  jumlahTerisi:"Jumlah Siswa", dibuatPada:"Dibuat Pada", diperbaruiPada:"Diperbarui Pada",
  diprosesPada:"Diproses Pada", diprosesOleh:"Diproses Oleh", aktivitas:"Aktivitas",
  jenisAktivitas:"Jenis Aktivitas", targetNama:"Target", keterangan:"Keterangan",
  statusBaru:"Status Baru", judulMateri:"Judul Materi", judulTugas:"Judul Tugas",
  judulPengumuman:"Judul Pengumuman", namaKegiatan:"Nama Kegiatan", namaMataPelajaran:"Nama Kegiatan (data lama)",
  tanggal:"Tanggal", waktu:"Waktu", kelas:"Kelas", role:"Peran"
};

function labelFor(key) {
  if (LABELS[key]) return LABELS[key];
  return String(key).replace(/([a-z0-9])([A-Z])/g,"$1 $2")
    .replace(/^./,s=>s.toUpperCase());
}

function formatValue(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Ya" : "Tidak";
  if (typeof value === "object" && typeof value.seconds === "number") {
    return new Date(value.seconds * 1000).toLocaleString("id-ID");
  }
  if (Array.isArray(value)) return value.length ? value.map(v =>
    typeof v === "object" ? JSON.stringify(v) : String(v)).join(", ") : "—";
  if (typeof value === "object") return "";
  return String(value);
}

function appendFields(parent, data, depth=0) {
  Object.entries(data || {}).forEach(([key,value]) => {
    if (value === undefined) return;
    const row = document.createElement("div");
    row.className = "record-detail-row";
    const label = document.createElement("span");
    label.className = "record-detail-label";
    label.textContent = labelFor(key);
    row.append(label);

    if (value && typeof value === "object" && !Array.isArray(value) &&
        !(typeof value.seconds === "number")) {
      const nested = document.createElement("div");
      nested.className = "record-detail-nested";
      appendFields(nested,value,depth+1);
      row.append(nested);
    } else {
      const content = document.createElement("strong");
      content.className = "record-detail-value";
      content.textContent = formatValue(value);
      row.append(content);
    }
    parent.append(row);
  });
}

export function renderAdminRecordDetail(data) {
  const content = document.getElementById("adminRecordContent");
  if (!content) return;
  content.replaceChildren();
  content.classList.add("record-detail-grid");
  appendFields(content,data);
}

export function initAdminRecordModal() {
  const modal = document.getElementById("adminRecordModal");
  if (!modal || modal.dataset.closeHandlerReady === "true") return;
  modal.dataset.closeHandlerReady = "true";

  const close = () => {
    modal.classList.add("hidden");
    document.body.classList.remove("record-modal-open");
  };
  const open = () => {
    modal.classList.remove("hidden");
    document.body.classList.add("record-modal-open");
  };

  modal.addEventListener("click",event => {
    if (event.target === modal || event.target.closest("#adminRecordClose")) close();
  });
  document.addEventListener("keydown",event => {
    if (event.key === "Escape" && !modal.classList.contains("hidden")) close();
  });
  document.addEventListener("click",event => {
    const action = event.target.closest('[data-admin-action="detail"]');
    if (action) {
      requestAnimationFrame(open);
    }
  });
}
