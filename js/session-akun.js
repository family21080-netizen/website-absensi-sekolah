import { db } from "./firebase.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const KEY = "absensi.account.session.v1";
let memory = null;
let pending = null;

// Cache ini hanya untuk mempercepat identitas/tampilan ant halaman.
// Firestore Rules tetap wajib memvalidasi setiap operasi data.
export async function getProfilSesi(user, options = {}) {
  if (!user?.uid) throw new Error("Sesi login tidak ditemukan.");
  const force = options.force === true;

  if (!force && memory?.uid === user.uid) return memory.profile;

  if (!force) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
      if (saved?.uid === user.uid && saved?.exists === true && saved.profile) {
        memory = { uid: user.uid, profile: saved.profile };
        return saved.profile;
      }
      if (saved?.uid === user.uid && saved?.exists === false) {
        memory = { uid: user.uid, profile: null };
        return null;
      }
    } catch (_) {}
  }

  if (pending?.uid === user.uid && !force) return pending.promise;

  const promise = (async () => {
    const snap = await getDoc(doc(db, "sekolah", "utama", "pengguna", user.uid));
    const profile = snap.exists() ? snap.data() : null;
    memory = { uid: user.uid, profile };
    try {
      sessionStorage.setItem(KEY, JSON.stringify({
        uid: user.uid,
        exists: !!profile,
        profile: profile || null,
        savedAt: Date.now()
      }));
    } catch (_) {}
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
  if (!user?.uid || (memory && memory.uid !== user.uid)) hapusSesiAkun();
}
