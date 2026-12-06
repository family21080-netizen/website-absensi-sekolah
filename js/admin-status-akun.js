import {
  collection, doc, getDocs, query, where, runTransaction,
  serverTimestamp, Timestamp
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

function roleOf(profile) {
  const roles = Array.isArray(profile?.peran) ? profile.peran : [];
  if (roles.includes("developer_admin")) return "developer_admin";
  if (roles.includes("super_admin")) return "super_admin";
  if (roles.includes("admin")) return "admin";
  if (roles.includes("guru")) return "guru";
  if (roles.includes("siswa")) return "siswa";
  return "lainnya";
}

function statusNow(profile) {
  return String(profile?.statusAkun || "aktif").trim().toLowerCase();
}

export async function ubahStatusAkunAdmin({
  db, actor, actorProfile, target, tindakan, alasan, durasiHari = null
}) {
  if (!db || !actor?.uid || !actorProfile || !target?.id) {
    throw new Error("Sesi atau data target tidak lengkap.");
  }
  const actorRole = roleOf(actorProfile);
  const targetRole = roleOf(target);
  const manager = ["developer_admin", "super_admin"].includes(actorRole);
  const admin = actorRole === "admin";
  if (!manager && !admin) throw new Error("Tidak memiliki kewenangan.");
  if (!["siswa", "guru", "admin"].includes(targetRole)) {
    throw new Error("Akun Pengelola dan peran khusus dilindungi.");
  }
  if (target.id === actor.uid) throw new Error("Tidak dapat mengubah status akun sendiri.");
  if (targetRole === "admin" && !manager) throw new Error("Hanya Pengelola yang dapat mengubah status Admin.");
  if (targetRole === "guru" && tindakan === "nonaktif_permanen" && !manager) {
    throw new Error("Admin tidak diizinkan menonaktifkan guru secara permanen.");
  }
  if (!["nonaktif_sementara", "nonaktif_permanen", "aktifkan"].includes(tindakan)) {
    throw new Error("Tindakan tidak valid.");
  }
  alasan = String(alasan || "").trim();
  if (alasan.length < 5 || alasan.length > 500) {
    throw new Error("Alasan wajib 5–500 karakter.");
  }
  if (tindakan === "nonaktif_sementara") {
    durasiHari = Number(durasiHari);
    if (!Number.isInteger(durasiHari) || durasiHari < 1 || durasiHari > 365) {
      throw new Error("Durasi sementara harus 1–365 hari.");
    }
  } else {
    durasiHari = null;
  }

  const profileRef = doc(db, "sekolah", "utama", "pengguna", target.id);
  const memberRef = targetRole === "siswa" ? doc(db, "anggotaKelas", target.id) : null;
  const auditRef = doc(collection(db, "riwayatAktivitas"));
  let publicRef = null;

  if (targetRole === "siswa") {
    const classId = String(target.idKelas || "");
    const number = Number(target.nomorAbsen);
    if (!classId || !Number.isInteger(number) || number < 1) {
      throw new Error("Identitas kelas atau nomor absen siswa tidak valid.");
    }
    const publicQuery = query(
      collection(db, "profilAnggotaKelas"),
      where("idKelas", "==", classId)
    );
    const publicSnap = await getDocs(publicQuery);
    const matches = publicSnap.docs.filter(s => Number(s.data().nomorAbsen) === number);
    if (matches.length !== 1) {
      throw new Error("Profil anggota publik tidak ditemukan atau tidak unik. Status tidak diubah.");
    }
    publicRef = matches[0].ref;
  }

  const nextStatus = tindakan === "aktifkan" ? "aktif" : tindakan;
  const until = tindakan === "nonaktif_sementara"
    ? Timestamp.fromMillis(Date.now() + durasiHari * 86400000)
    : null;

  await runTransaction(db, async tx => {
    const profileSnap = await tx.get(profileRef);
    if (!profileSnap.exists()) throw new Error("Profil target tidak ditemukan.");
    const current = profileSnap.data();
    const currentRole = roleOf(current);
    const currentStatus = statusNow(current);
    if (currentRole !== targetRole) throw new Error("Peran akun berubah. Muat ulang data.");
    if (["developer_admin", "super_admin"].includes(currentRole)) {
      throw new Error("Akun Pengelola dilindungi dan tidak dapat diubah melalui menu ini.");
    }
    if (tindakan === "aktifkan") {
      if (currentStatus === "aktif") throw new Error("Akun sudah aktif.");
      if (currentStatus === "nonaktif_permanen" && targetRole === "guru" && !manager) {
        throw new Error("Hanya Pengelola yang dapat memulihkan guru nonaktif permanen.");
      }
    } else if (currentStatus !== "aktif") {
      throw new Error("Akun sudah nonaktif. Pulihkan terlebih dahulu jika diperlukan.");
    }

    let memberSnap = null;
    let publicSnap = null;
    if (targetRole === "siswa") {
      memberSnap = await tx.get(memberRef);
      publicSnap = await tx.get(publicRef);
      if (!memberSnap.exists() || !publicSnap.exists()) {
        throw new Error("Data keanggotaan siswa tidak lengkap. Tidak ada perubahan yang disimpan.");
      }
      if (memberSnap.data().idKelas !== current.idKelas ||
          Number(memberSnap.data().nomorAbsen) !== Number(current.nomorAbsen) ||
          publicSnap.data().idKelas !== current.idKelas ||
          Number(publicSnap.data().nomorAbsen) !== Number(current.nomorAbsen)) {
        throw new Error("Data profil dan keanggotaan tidak cocok.");
      }
      const memberStatus = String(memberSnap.data().statusKeanggotaan || "aktif");
      const publicStatus = String(publicSnap.data().statusKeanggotaan || "aktif");
      if (memberStatus !== currentStatus || publicStatus !== currentStatus) {
        throw new Error("Status profil dan keanggotaan tidak sinkron. Hubungi Pengelola.");
      }
    }

    const metadata = tindakan === "aktifkan" ? null : {
      jenis: tindakan,
      alasan,
      durasiHari,
      dibuatPada: serverTimestamp(),
      berlakuSampai: until,
      oleh: actor.uid,
      statusSebelumnya: currentStatus
    };
    const profileUpdate = {
      statusAkun: nextStatus,
      statusNonaktif: metadata,
      auditStatusTerakhir: auditRef.id,
      diperbaruiPada: serverTimestamp()
    };
    tx.update(profileRef, profileUpdate);

    if (targetRole === "siswa") {
      tx.update(memberRef, {
        statusKeanggotaan: nextStatus,
        statusNonaktif: metadata,
        auditStatusTerakhir: auditRef.id
      });
      tx.update(publicRef, {
        statusKeanggotaan: nextStatus,
        statusNonaktif: metadata,
        auditStatusTerakhir: auditRef.id
      });
    }

    tx.set(auditRef, {
      idAudit: auditRef.id,
      jenisAktivitas: tindakan === "aktifkan" ? "pengaktifan_akun" : "penonaktifan_akun",
      aktivitas: tindakan === "aktifkan" ? "Mengaktifkan akun" : "Menonaktifkan akun",
      pelakuUid: actor.uid,
      targetUid: target.id,
      targetNama: String(current.namaLengkap || target.namaLengkap || "Pengguna").slice(0, 120),
      targetPeran: targetRole,
      idKelas: targetRole === "siswa" ? String(current.idKelas || "") : "",
      idProfilAnggota: publicRef?.id || null,
      statusSebelumnya: currentStatus,
      statusBaru: nextStatus,
      alasan,
      durasiHari,
      dibuatPada: serverTimestamp(),
      hapusPada: Timestamp.fromMillis(Date.now() + 30 * 24 * 60 * 60 * 1000)
    });
  });
  return { status: nextStatus, auditId: auditRef.id };
}
