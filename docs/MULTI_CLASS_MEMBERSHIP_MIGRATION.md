# Rencana Migrasi Keanggotaan Siswa Multi-Kelas

Status: rancangan teknis dan gerbang keselamatan; belum mengubah data produksi atau Firestore Rules aktif.

## Tujuan

Satu akun Firebase Authentication (UID) dapat mempunyai beberapa keanggotaan kelas. Penonaktifan permanen oleh Guru hanya berlaku pada satu keanggotaan kelas, bukan pada akun global dan bukan pada kelas lain.

## Model data sasaran

- `sekolah/utama/pengguna/{uid}`: identitas akun global dan status akun. UID Firebase Auth tidak pernah diganti.
- `anggotaKelas/{idKeanggotaan}`: satu dokumen per kombinasi siswa-kelas; wajib menyimpan `uid`, `idKelas`, `nomorAbsen`, `statusKeanggotaan`.
- `pengajuanSiswa/{idPengajuan}`: satu dokumen per pengajuan kelas; wajib menyimpan `uid`, `idKelas`, `nomorAbsen`, `statusPengajuan`.
- `profilAnggotaKelas/{idProfil}` dan `pemetaanProfilAnggota/{idProfil}`: profil publik dan pemetaan privat per keanggotaan, bukan per akun global.
- `nomorAbsenKelas/{idKelas}/nomor/{nomorAbsen}`: tetap unik dalam lingkup kelas.
- `absensi`: tetap memakai UID siswa dan ID kelas; histori tidak dihapus saat keanggotaan dinonaktifkan.

ID keanggotaan/pengajuan harus unik per pendaftaran dan tidak boleh menggunakan Firebase Auth UID sebagai satu-satunya ID dokumen. Dokumen lama dengan ID = UID tetap didukung selama masa transisi.

## Aturan status

1. Guru hanya boleh mengubah `statusKeanggotaan` pada dokumen keanggotaan kelas yang sedang dia kelola.
2. `nonaktif_permanen` bersifat final untuk kombinasi UID + kelas; tidak dapat diaktifkan kembali oleh Guru.
3. Penonaktifan tidak mengubah `statusAkun` di profil global.
4. Admin/Pengelola tetap mengendalikan status akun global.
5. Pengajuan kelas baru harus memeriksa duplikasi hanya untuk UID + kelas tujuan, bukan menolak hanya karena profil global sudah ada.
6. Persetujuan pengajuan baru tidak boleh menimpa identitas, kontak, peran, atau status akun global yang sudah ada.
7. Nomor absen dan kapasitas divalidasi serta dikunci per kelas secara atomik.

## Dampak yang wajib ditangani

- Pendaftaran: izinkan akun siswa yang sudah mempunyai profil untuk mengajukan kelas lain; cegah pengajuan ganda untuk kelas yang sama.
- Persetujuan: gunakan UID dari data pengajuan, buat ID keanggotaan baru, dan jangan membuat ulang profil akun yang sudah ada.
- Dashboard/profil: tampilkan kelas-kelas yang keanggotaannya aktif dan sediakan pemilihan kelas yang tervalidasi.
- Ruang Kelas: validasi keanggotaan berdasarkan UID + ID kelas terpilih; tetap dukung dokumen lama.
- Guru: daftar anggota dan perubahan status harus menggunakan ID dokumen keanggotaan, bukan UID sebagai ID dokumen.
- Absensi/izin/tugas: akses siswa harus divalidasi terhadap keanggotaan aktif di kelas pada dokumen tersebut.
- Profil publik dan pemetaan: pasangan profil harus unik per keanggotaan; jangan cocokkan hanya berdasarkan nomor absen.
- Sinkronisasi: jangan menganggap satu UID hanya mempunyai satu dokumen anggota.
- Rules: semua operasi baca/tulis harus membuktikan hubungan UID, kelas, pengajuan, nomor absen, dan ID keanggotaan yang sama.

## Risiko dan mitigasi

| Risiko | Mitigasi wajib |
|---|---|
| Siswa lama terkunci karena dokumen lama memakai UID | Jalur kompatibilitas baca untuk dokumen lama dan uji akun lama |
| Persetujuan menimpa kelas utama lama | Transaksi hanya memperbarui pointer kelas terpilih; jangan mengganti data identitas |
| Dua siswa mendapat nomor absen sama | Kunci nomor per kelas dan validasi transaksi/Rules |
| Guru menonaktifkan siswa pada kelas yang salah | Cocokkan ID keanggotaan, UID, dan ID kelas di transaksi |
| Siswa melihat anggota kelas lain | Rules query harus membatasi ID kelas yang aktif dan terverifikasi |
| Histori absensi hilang | Jangan menghapus dokumen absensi atau keanggotaan lama |
| Rules menolak query karena bentuk query berubah | Uji query aktual dari setiap halaman menggunakan Rules Emulator |
| Perubahan memengaruhi Ruang Kelas yang sudah stabil | Jalur legacy dipertahankan; regression test terpisah untuk Ruang Kelas |

## Gerbang sebelum merge/deploy

- Tambahkan Firebase Emulator + Rules Unit Testing; tidak ada emulator/test harness pada repo saat audit.
- Uji: akun baru, akun siswa lama, daftar kelas kedua, pengajuan ganda, persetujuan kelas kedua, penonaktifan permanen kelas A, pendaftaran kelas B, penolakan pengajuan, nomor penuh/duplikat, akun global nonaktif oleh Admin.
- Uji role Siswa, Guru, Admin, Pengelola.
- Uji semua query dashboard, profil, Ruang Kelas, absensi, daftar anggota, dan sinkronisasi.
- Pastikan Rules diuji pada emulator sebelum dipublikasikan.
- Jangan melakukan migrasi massal atau menghapus dokumen legacy sebelum hasil audit data dan backup tersedia.

## Batas perubahan

Pengerjaan berada di cabang fitur terpisah. `main`, Firebase Rules produksi, dan data Firestore produksi tidak boleh diubah sebelum pengujian dan pemeriksaan dampak selesai.
