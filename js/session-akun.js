import { db } from "./firebase.js";
import {
  doc,
  getDocFromServer,
  updateDoc,
  collection,
  getDocs,
  query,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const KEY = "absensi.account.session.v1";
const MAX_CACHE_AGE_MS = 2 * 60 * 1000;

// Satu state untuk semua URL impor modul ini dalam dokumen yang sama.
const STATE_KEY = Symbol.for("absensi.session-akun.state.v1");
const state = globalThis[STATE_KEY] || (globalThis[STATE_KEY] = { memory: null, pending: null });

function cacheMasihSegar(savedAt, maxAgeMs = MAX_CACHE_AGE_MS) {
  const age = Date.now() - Number(savedAt || 0);
  const batas = Number.isFinite(Number(maxAgeMs)) ? Math.max(0, Number(maxAgeMs)) : MAX_CACHE_AGE_MS;
  return Number.isFinite(age) && age >= 0 && age <= batas;
}

function emailNormal(email) {
  return String(email || "").trim().toLowerCase();
}

function simpanCache(uid, profile) {
  const savedAt = Date.now();
  state.memory = { uid, profile, savedAt };
  try {
    sessionStorage.setItem(KEY, JSON.stringify({
      uid,
      exists: !!profile,
      profile: profile || null,
      savedAt
    }));
  } catch (_) {}
}

async function sinkronkanEmailGoogle(user, profile) {
  if (!profile || !user?.email || user.emailVerified !== true) {
    if (profile) simpanCache(user.uid, profile);
    return profile;
  }
  const emailAktual = String(user.email).trim();
  const emailBerubah = emailNormal(profile.email) !== emailNormal(emailAktual);
  // Jangan membaca profil anggota kelas setiap kali pengguna membuka halaman login.
  // Sinkronisasi Firestore hanya diperlukan jika email akun Google benar-benar berubah.
  if (!emailBerubah) {
    simpanCache(user.uid, profile);
    return profile;
  }
  const updated = { ...profile, email: emailAktual };
  try {
    const batch = writeBatch(db);
    let adaPerubahan = false;
    batch.update(doc(db, "sekolah", "utama", "pengguna", user.uid), { email: emailAktual });
    adaPerubahan = true;
    if (profile.idKelas && Number.isInteger(Number(profile.nomorAbsen))) {
      const publicSnap = await getDocs(query(
        collection(db, "profilAnggotaKelas"),
        where("idKelas", "==", String(profile.idKelas)),
        where("statusKeanggotaan", "==", "aktif")
      ));
      const matches = publicSnap.docs.filter(item =>
        Number(item.data().nomorAbsen) === Number(profile.nomorAbsen) &&
        item.data().statusKeanggotaan === "aktif"
      );
      if (matches.length === 1 &&
          emailNormal(matches[0].data().email) !== emailNormal(emailAktual)) {
        batch.update(matches[0].ref, { email: emailAktual });
        adaPerubahan = true;
      }
    }
    if (adaPerubahan) await batch.commit();
    simpanCache(user.uid, updated);
    return updated;
  } catch (error) {
    console.warn("Sinkronisasi email akun Google ke profil anggota gagal. Login tetap dilanjutkan:", error);
    simpanCache(user.uid, profile);
    return profile;
  }
}

// State bersama mencegah pemeriksaan profil ganda dari modul yang diimpor dengan URL berbeda. Cache hanya mempercepat pemuatan profil. Cache bukan sumber otorisasi;
// Firestore Rules tetap memvalidasi setiap operasi data.
export async function getProfilSesi(user, options = {}) {
  if (!user?.uid) throw new Error("Sesi login tidak ditemukan.");

  const force = options.force === true;
  const syncEmail = options.syncGoogleEmail === true;
  const maxAgeMs = options.maxAgeMs ?? MAX_CACHE_AGE_MS;

  if (!force && state.memory?.uid === user.uid && cacheMasihSegar(state.memory.savedAt, maxAgeMs)) {
    return syncEmail
      ? sinkronkanEmailGoogle(user, state.memory.profile)
      : state.memory.profile;
  }

  if (!force) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
      if (saved?.uid === user.uid && cacheMasihSegar(saved.savedAt, maxAgeMs)) {
        if (saved.exists === true && saved.profile) {
          state.memory = { uid: user.uid, profile: saved.profile, savedAt: saved.savedAt };
          return syncEmail
            ? sinkronkanEmailGoogle(user, saved.profile)
            : saved.profile;
        }
        if (saved.exists === false) {
          state.memory = { uid: user.uid, profile: null, savedAt: saved.savedAt };
          return null;
        }
      }
    } catch (_) {}
  }

  if (state.pending?.uid === user.uid) {
    const profile = await state.pending.promise;
    return syncEmail
      ? sinkronkanEmailGoogle(user, profile)
      : profile;
  }

  const promise = (async () => {
    const reference = doc(db, "sekolah", "utama", "pengguna", user.uid);
    // Cache yang belum kedaluwarsa digunakan untuk perpindahan halaman.
    // Jika cache tidak tersedia/kedaluwarsa, profil diperiksa langsung dari server.
    const snap = await getDocFromServer(reference);
    let profile = snap.exists() ? snap.data() : null;

    if (syncEmail && profile) {
      profile = await sinkronkanEmailGoogle(user, profile);
    } else {
      simpanCache(user.uid, profile);
    }
    return profile;
  })();

  state.pending = { uid: user.uid, promise };
  try {
    return await promise;
  } finally {
    if (state.pending?.promise === promise) state.pending = null;
  }
}

export function hapusSesiAkun() {
  state.memory = null;
  state.pending = null;
  try { sessionStorage.removeItem(KEY); } catch (_) {}
}

export function sinkronkanPenggunaSesi(user) {
  if (!user?.uid || (state.memory && state.memory.uid !== user.uid)) {
    hapusSesiAkun();
  }
}
