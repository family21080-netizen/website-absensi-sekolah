import {
  collection,
  doc,
  setDoc,
  serverTimestamp,
  Timestamp
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

/**
 * Catat tindakan penting ke koleksi terpusat riwayatAktivitas.
 * Kegagalan audit tidak membatalkan operasi utama yang sudah berhasil.
 */
export async function catatAktivitas(db, actor, data = {}) {
  if (!db || !actor?.uid) {
    return { ok: false, error: new Error("Sesi pelaku tidak tersedia.") };
  }

  const activityRef = doc(collection(db, "riwayatAktivitas"));
  const payload = {
    idAudit: activityRef.id,
    jenisAktivitas: String(data.jenisAktivitas || "aktivitas_lainnya"),
    aktivitas: String(data.aktivitas || "Melakukan aktivitas"),
    pelakuUid: actor.uid,
    namaPelaku: String(data.namaPelaku || actor.displayName || actor.email || "Pengguna"),
    targetNama: String(data.targetNama || "—"),
    targetUid: String(data.targetUid || ""),
    idKelas: String(data.idKelas || ""),
    keterangan: String(data.keterangan || ""),
    statusBaru: String(data.statusBaru || ""),
    dibuatPada: serverTimestamp(),
    // Field ini dipakai oleh Firestore TTL untuk menghapus riwayat setelah 30 hari.
    hapusPada: Timestamp.fromMillis(Date.now() + 30 * 24 * 60 * 60 * 1000)
  };

  try {
    await setDoc(activityRef, payload);
    return { ok: true, id: activityRef.id };
  } catch (error) {
    console.error("Gagal mencatat riwayat aktivitas:", error);
    return { ok: false, error };
  }
}
