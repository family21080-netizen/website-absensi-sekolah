
import { auth, googleProvider } from "./firebase.js";
import { hapusSesiAkun } from "./session-akun.js?v=20261225-session-shared-v2";

import {
  signInWithPopup,
  signInWithRedirect,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

// Meminta Google menampilkan pilihan akun saat proses login.
googleProvider.setCustomParameters({
  prompt: "select_account"
});

function hapusKonteksPeran() {
  try {
    [
      "absensi.activeRole.v1",
      "absensi.previewMode",
      "absensi.previewUserUid",
      "absensi.previewClassId"
    ].forEach(key => sessionStorage.removeItem(key));
  } catch (_) {}
}

export async function loginGoogle() {
  hapusSesiAkun();
  hapusKonteksPeran();
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (error) {
    console.error("Login Google gagal:", error);
    throw error;
  }
}

export function pantauLogin(callback) {
  return onAuthStateChanged(auth, callback);
}

export async function logout() {
  hapusSesiAkun();
  hapusKonteksPeran();
  try {
    await signOut(auth);
  } catch (error) {
    console.error("Logout gagal:", error);
    throw error;
  }
}

// Login berbasis redirect menghindari jendela popup putih pada browser HP.
export async function loginGoogleRedirect() {
  hapusSesiAkun();
  hapusKonteksPeran();
  await signInWithRedirect(auth, googleProvider);
}
