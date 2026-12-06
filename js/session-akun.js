import { db } from "./firebase.js";
import {
  doc,
  getDoc,
  getDocFromServer,
  updateDoc
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const KEY = "absensi.account.session.v1";
let memory = null;
let pending = null;

function emailNormal(email) {
  return String(email || "").trim().toLowerCase();
}

function simpanCache(uid, profile) {
  memory = { uid, profile };
  try {
    sessionStorage.setItem(KEY, JSON.stringify({
      uid,
      exists: !!profile,
      profile: profile || null,
      savedAt: Date.now()
    }));
  } catch (_) {}
}

async function sinkronkanEmailGoogle(user, profile) {
  if (
    !profile ||
    !user?.email ||
    user.emailVerified !== true ||
    emailNormal(profile.email) === emailNormal(user.email)
  ) {
    if (profile) simpanCache(user.uid, profile);
    return profile;
  }

  try {
    await updateDoc(
      doc(db, "sekolah", "utama", "pengguna", user.uid),
      { email: user.email }
    );
    const updated = { ...profile, email: user.email };
    simpanCache(user.uid, updated);
    return updated;
  } catch (error) {
    console.warn(
      "Sinkronisasi email Google ke profil Firestore gagal. Login tetap dilanjutkan:",
      error
    );
    simpanCache(user.uid, profile);
    return profile;
  }
}

// Cache hanya mempercepat pemuatan profil. Cache bukan sumber otorisasi;
// Firestore Rules tetap memvalidasi setiap operasi data.
export async function getProfilSesi(user, options = {}) {
  if (!user?.uid) throw new Error("Sesi login tidak ditemukan.");

  const force = options.force === true;
  const syncEmail = options.syncGoogleEmail === true;

  if (!force && memory?.uid === user.uid) {
    return syncEmail
      ? sinkronkanEmailGoogle(user, memory.profile)
      : memory.profile;
  }

  if (!force) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
      if (saved?.uid === user.uid && saved?.exists === true && saved.profile) {
        memory = { uid: user.uid, profile: saved.profile };
        return syncEmail
          ? sinkronkanEmailGoogle(user, saved.profile)
          : saved.profile;
      }
      if (saved?.uid === user.uid && saved?.exists === false) {
        memory = { uid: user.uid, profile: null };
        return null;
      }
    } catch (_) {}
  }

  if (pending?.uid === user.uid && !force) {
    const profile = await pending.promise;
    return syncEmail
      ? sinkronkanEmailGoogle(user, profile)
      : profile;
  }

  const promise = (async () => {
    const reference = doc(db, "sekolah", "utama", "pengguna", user.uid);
    // Pemeriksaan paksa untuk otorisasi harus membaca server, bukan cache lokal.
    const snap = force
      ? await getDocFromServer(reference)
      : await getDoc(reference);
    let profile = snap.exists() ? snap.data() : null;

    if (syncEmail && profile) {
      profile = await sinkronkanEmailGoogle(user, profile);
    } else {
      simpanCache(user.uid, profile);
    }
    return profile;
  })();

  pending = { uid: user.uid, promise };
  try {
    return await promise;
  } finally {
    if (pending?.promise === promise) pending = null;
  }
}

export function hapusSesiAkun() {
  memory = null;
  pending = null;
  try { sessionStorage.removeItem(KEY); } catch (_) {}
}

export function sinkronkanPenggunaSesi(user) {
  if (!user?.uid || (memory && memory.uid !== user.uid)) {
    hapusSesiAkun();
  }
}
