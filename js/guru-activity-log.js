import {
  collection, doc, setDoc, serverTimestamp, Timestamp
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

/**
 * Riwayat aktivitas Guru disimpan terpisah dari riwayat Pengelola.
 * Kegagalan pencatatan tidak membatalkan operasi utama.
 */
export async function catatAktivitasGuru(db, user, profile, data = {}) {
  if (!db || !user?.uid || typeof data.idKelas !== "string" || !data.idKelas.trim()) {
    return { ok: false, error: new Error("Identitas Guru dan ID kelas wajib tersedia untuk mencatat riwayat.") };
  }
  const ref = doc(collection(db, "riwayatAktivitasGuru"));
  const payload = {
    idAudit: ref.id,
    jenisAktivitas: String(data.jenisAktivitas || "aktivitas_guru"),
    aktivitas: String(data.aktivitas || "Melakukan aktivitas"),
    pelakuUid: user.uid,
    namaPelaku: String(profile?.namaLengkap || user.displayName || user.email || "Guru"),
    targetNama: String(data.targetNama || "—"),
    targetUid: String(data.targetUid || ""),
    idKelas: String(data.idKelas || ""),
    namaKelas: String(data.namaKelas || ""),
    keterangan: String(data.keterangan || ""),
    statusBaru: String(data.statusBaru || ""),
    dibuatPada: serverTimestamp(),
    hapusPada: Timestamp.fromMillis(Date.now() + 30 * 24 * 60 * 60 * 1000)
  };
  try {
    await setDoc(ref, payload);
    return { ok: true, id: ref.id };
  } catch (error) {
    console.error("Gagal mencatat riwayat aktivitas Guru:", error);
    return { ok: false, error };
  }
}
