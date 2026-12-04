import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import { doc, getDoc, collection, query, where, getDocs } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const $=id=>document.getElementById(id);
const pageKey=document.body.dataset.page||"";
const pageConfig={
 absensi:{title:"Absensi Saya",subtitle:"Ringkasan kehadiran berdasarkan catatan absensi akun ini.",icon:"fa-calendar-check"},
 jadwal:{title:"Jadwal Pelajaran",subtitle:"Jadwal pelajaran untuk kelas aktif.",icon:"fa-calendar-days"},
 materi:{title:"Materi Pelajaran",subtitle:"Materi yang dibagikan guru untuk kelas ini.",icon:"fa-book-open"},
 tugas:{title:"Tugas Saya",subtitle:"Daftar tugas dan instruksi dari guru kelas.",icon:"fa-file-pen"},
 riwayat:{title:"Riwayat Kehadiran",subtitle:"Riwayat catatan kehadiran akun ini.",icon:"fa-clock-rotate-left"},
 pengumpulan:{title:"Pengumpulan Tugas",subtitle:"Folder Google Drive yang dibagikan guru untuk kelas ini.",icon:"fa-folder-open"},
 anggota:{title:"Anggota Kelas",subtitle:"Daftar siswa aktif dalam kelas ini.",icon:"fa-users"}
};
function safe(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));}
function dateText(v){let d=v?.toDate?.()|| (v instanceof Date?v:typeof v==="number"?new Date(v):typeof v==="string"?new Date(v):null);return d&&!Number.isNaN(d.getTime())?new Intl.DateTimeFormat("id-ID",{day:"2-digit",month:"long",year:"numeric"}).format(d):"Tanggal belum tersedia";}
function timeValue(v){return v?.toMillis?.()||(v instanceof Date?v.getTime():0);}
function urlSafe(v){if(typeof v!=="string"||!v.trim())return "";try{const u=new URL(v);return ["https:","http:"].includes(u.protocol)?u.href:"";}catch{return "";}}
function empty(title,msg,icon="fa-folder-open"){return '<div class="empty-state"><i class="fa-solid '+icon+'"></i><h3>'+safe(title)+'</h3><p>'+safe(msg)+'</p></div>';}
function card(title,desc,meta,link,label,icon="fa-arrow-up-right-from-square"){return '<article class="record-card"><div class="record-top"><div class="record-title">'+safe(title)+'</div></div>'+(desc?'<div class="record-description">'+safe(desc)+'</div>':"")+(meta?'<div class="record-meta">'+meta+'</div>':"")+(link?'<a class="file-link" href="'+safe(link)+'" target="_blank" rel="noopener noreferrer"><i class="fa-solid '+icon+'"></i>'+safe(label)+'</a>':"")+'</article>';}
function meta(items){return items.filter(Boolean).map(x=>'<span>'+x+'</span>').join("");}
async function classDocs(name,idKelas){const snap=await getDocs(query(collection(db,name),where("idKelas","==",idKelas)));return snap.docs.map(d=>({id:d.id,...d.data()}));}
async function absensiMilikSaya(uid,idKelas){
 const fields=["uidSiswa","idSiswa","siswaUid","uid"];const hasil=new Map();const errors=[];
 for(const field of fields){try{const snap=await getDocs(query(collection(db,"absensi"),where("idKelas","==",idKelas),where(field,"==",uid)));snap.docs.forEach(d=>hasil.set(d.id,{id:d.id,...d.data()}));}catch(e){errors.push(e);}}
 if(!hasil.size&&errors.length===fields.length)throw errors[0];
 return [...hasil.values()].sort((a,b)=>timeValue(b.dibuatPada||b.tanggal||b.waktu)-timeValue(a.dibuatPada||a.tanggal||a.waktu));
}
function statusText(v){const s=String(v||"").trim().toLowerCase();if(["hadir","h","present"].includes(s))return "Hadir";if(["sakit","s"].includes(s))return "Sakit";if(["izin","i"].includes(s))return "Izin";if(["alpa","alpha","a","tidak hadir"].includes(s))return "Alpa";return v?String(v):"Belum diketahui";}
function renderAttendance(data,historyOnly){
 const counts={Hadir:0,Sakit:0,Izin:0,Alpa:0};data.forEach(x=>{const s=statusText(x.statusKehadiran??x.statusAbsensi??x.status??x.kehadiran);if(counts[s]!==undefined)counts[s]++;});
 const summary='<div class="summary-grid">'+Object.entries(counts).map(([k,v])=>'<div class="summary-card"><span>'+k+'</span><strong>'+v+'</strong></div>').join("")+'</div>';
 const records=data.map(x=>{const status=statusText(x.statusKehadiran??x.statusAbsensi??x.status??x.kehadiran);const tanggal=dateText(x.tanggalAbsensi??x.tanggal??x.dibuatPada??x.waktu);const mapel=x.namaMataPelajaran||x.mataPelajaran||"";return card(status,mapel,meta(['<i class="fa-regular fa-calendar"></i>'+safe(tanggal),x.keterangan?'<i class="fa-regular fa-note-sticky"></i>'+safe(x.keterangan):""]), "", "");}).join("");
 return (historyOnly?"":summary)+(records?'<div class="record-list">'+records+'</div>':empty("Belum Ada Catatan Absensi","Belum ditemukan catatan absensi dengan UID akun ini.","fa-calendar-xmark"));
}
async function renderPage(user,profile,idKelas,namaKelas){
 const host=$("pageContent");host.innerHTML='<div class="loading-state"><i class="fa-solid fa-circle-notch fa-spin"></i> Memuat data dari Firestore...</div>';
 try{
  if(pageKey==="absensi"||pageKey==="riwayat"){const data=await absensiMilikSaya(user.uid,idKelas);host.innerHTML=renderAttendance(data,pageKey==="riwayat");return;}
  if(pageKey==="jadwal"){
   const data=await classDocs("jadwalPelajaran",idKelas);const order={senin:1,selasa:2,rabu:3,kamis:4,jumat:5,sabtu:6,minggu:7};data.sort((a,b)=>(order[String(a.Hari||"").toLowerCase()]||99)-(order[String(b.Hari||"").toLowerCase()]||99)||String(a.jamMulai||"").localeCompare(String(b.jamMulai||"")));
   host.innerHTML=data.length?'<div class="record-list">'+data.map(x=>card(x.namaMataPelajaran||"Mata pelajaran","",meta(['<i class="fa-regular fa-calendar"></i>'+safe(x.Hari||"Hari belum ditentukan"),'<i class="fa-regular fa-clock"></i>'+safe(x.jamMulai||"—")+'–'+safe(x.jamSelesai||"—"),'<i class="fa-solid fa-location-dot"></i>'+safe(x.ruangKelas||namaKelas)]),"","")).join("")+'</div>':empty("Jadwal Belum Tersedia","Belum ada jadwal untuk kelas ini.","fa-calendar-days");return;
  }
  if(pageKey==="materi"){
   const data=await classDocs("materi",idKelas);data.sort((a,b)=>timeValue(b.dibuatPada)-timeValue(a.dibuatPada));
   host.innerHTML=data.length?'<div class="record-list">'+data.map(x=>{const url=urlSafe(x.fileMateri||x.linkMateri);return card(x.judulMateri||x.namaFile||"Materi",x.deskripsi||x.deskripsiMateri||"",meta([safe(x.namaGuru||"Guru"),safe(dateText(x.dibuatPada)),safe(x.jenisFile||"")]),url,"Buka Materi","fa-arrow-up-right-from-square");}).join("")+'</div>':empty("Belum Ada Materi","Guru belum membagikan materi untuk kelas ini.","fa-book-open");return;
  }
  if(pageKey==="tugas"){
   const data=await classDocs("tugas",idKelas);data.sort((a,b)=>timeValue(b.dibuatPada)-timeValue(a.dibuatPada));
   host.innerHTML=data.length?'<div class="record-list">'+data.map(x=>{const file=urlSafe(x.fileTugas);const folder=urlSafe(x.linkFolderPengumpulan);return '<article class="record-card"><div class="record-top"><div class="record-title">'+safe(x.judulTugas||"Tugas tanpa judul")+'</div><span class="status-label">'+safe(x.statusTugas||"Tugas")+'</span></div><div class="record-description">'+safe(x.deskripsiTugas||"Tidak ada instruksi tambahan.")+'</div><div class="record-meta">'+meta(['<i class="fa-regular fa-calendar-plus"></i>Dibuat: '+safe(dateText(x.dibuatPada)),'<i class="fa-regular fa-clock"></i>Batas: '+safe(dateText(x.batasPengumpulan))])+'</div>'+(file?'<a class="file-link" href="'+safe(file)+'" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-file-arrow-down"></i>Buka File Tugas</a>':"")+(folder?'<a class="file-link" href="'+safe(folder)+'" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-google-drive"></i>Buka Folder Pengumpulan</a>':"")+'</article>';}).join("")+'</div>':empty("Belum Ada Tugas","Belum ada tugas yang diterbitkan untuk kelas ini.","fa-file-pen");return;
  }
  if(pageKey==="pengumpulan"){
   const data=await classDocs("pengumpulanTugas",idKelas);data.sort((a,b)=>timeValue(b.dibuatPada)-timeValue(a.dibuatPada));
   host.innerHTML=data.length?'<div class="record-list">'+data.map(x=>card(x.judulFolder||"Folder Pengumpulan Tugas",x.deskripsiFolder||"",meta([safe(x.namaGuru||"Guru kelas"),safe(dateText(x.dibuatPada))]),urlSafe(x.linkFolder),"Buka Folder Google Drive","fa-brands fa-google-drive")).join("")+'</div>':empty("Belum Ada Folder Pengumpulan","Guru belum membagikan folder pengumpulan tugas untuk kelas ini.","fa-folder-open");return;
  }
  if(pageKey==="anggota"){
   const memberSnap=await getDocs(query(collection(db,"profilAnggotaKelas"),where("idKelas","==",idKelas),where("statusKeanggotaan","==","aktif")));const active=memberSnap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>Number(a.nomorAbsen||0)-Number(b.nomorAbsen||0));
   host.innerHTML=active.length?'<div class="record-list">'+active.map(x=>card((x.namaLengkap||"Siswa")+(x.uid===user.uid?" (Saya)":""),"",meta(['Nomor absen: '+safe(x.nomorAbsen??"—"),safe(x.namaKelas||namaKelas)]),"","")).join("")+'</div>':empty("Belum Ada Anggota","Belum ada profil anggota aktif yang dapat ditampilkan.","fa-users");return;
  }
  host.innerHTML=empty("Halaman Tidak Dikenali","Menu ini belum memiliki halaman yang sesuai.");
 }catch(e){console.error("Gagal memuat halaman siswa:",e);host.innerHTML=empty("Gagal Memuat Data",e.code||e.message||"Periksa koneksi dan aturan akses Firestore.","fa-triangle-exclamation");}
}
function showError(title,msg){$("pageContent").innerHTML=empty(title,msg,"fa-triangle-exclamation");}
onAuthStateChanged(auth,async user=>{
 if(!user){showError("Belum Login","Silakan masuk menggunakan akun Google siswa.");return;}
 try{
  const p=await getDoc(doc(db,"sekolah","utama","pengguna",user.uid));if(!p.exists())throw new Error("Profil siswa tidak ditemukan.");
  const profile=p.data();if(profile.statusAkun!=="aktif"||!Array.isArray(profile.peran)||!profile.peran.includes("siswa"))throw new Error("Akun ini bukan akun siswa aktif.");
  const idKelas=profile.idKelas;if(!idKelas)throw new Error("Akun siswa belum memiliki kelas.");
  const member=await getDoc(doc(db,"anggotaKelas",user.uid));if(!member.exists()||member.data().uid!==user.uid||member.data().idKelas!==idKelas||member.data().statusKeanggotaan!=="aktif")throw new Error("Keanggotaan kelas belum aktif.");
  const kelas=await getDoc(doc(db,"sekolah","utama","kelas",idKelas));if(!kelas.exists()||String(kelas.data().statusKelas||"").toLowerCase()!=="aktif")throw new Error("Kelas tidak ditemukan atau tidak aktif.");
  const nama=profile.namaLengkap||profile["Nama lengkap "]||user.displayName||"Siswa";const namaKelas=kelas.data().namaKelas||profile.namaKelas||"Kelas Siswa";
  $("pageTitle").textContent=pageConfig[pageKey]?.title||"Aktivitas Siswa";$("pageSubtitle").textContent=pageConfig[pageKey]?.subtitle||"Data kelas aktif.";document.title=$("pageTitle").textContent+" | Absensi Sekolah";
  $("studentIdentity").textContent=nama+" · "+namaKelas;
  await renderPage(user,profile,idKelas,namaKelas);
 }catch(e){console.error(e);showError("Akses Tidak Tersedia",e.message||e.code||"Tidak dapat memeriksa akun.");}
});
