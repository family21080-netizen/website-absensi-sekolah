import { auth, db } from "./firebase.js";
import { getProfilSesi } from "./session-akun.js?v=20261225-session-shared-v3";
import { catatAktivitas } from "./activity-log.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import { doc, getDoc, collection, query, where, getDocs, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const $=id=>document.getElementById(id);
const pageKey=document.body.dataset.page||"";
let modePratinjauPengelola = false;
let timerPembaruanPengumuman = null;
const pageConfig={
 absensi:{title:"Absensi Saya",subtitle:"Ringkasan kehadiran berdasarkan catatan absensi akun ini.",icon:"fa-calendar-check"},
 jadwal:{title:"Jadwal Pelajaran",subtitle:"Jadwal pelajaran untuk kelas aktif.",icon:"fa-calendar-days"},
 materi:{title:"Materi Pelajaran",subtitle:"Materi yang dibagikan guru untuk kelas ini.",icon:"fa-book-open"},
 tugas:{title:"Tugas Saya",subtitle:"Daftar tugas dan instruksi dari guru kelas.",icon:"fa-file-pen"},
 riwayat:{title:"Riwayat Kehadiran",subtitle:"Riwayat catatan kehadiran akun ini.",icon:"fa-clock-rotate-left"},
 pengumpulan:{title:"Pengumpulan Tugas",subtitle:"Folder Google Drive yang dibagikan guru untuk kelas ini.",icon:"fa-folder-open"},
 anggota:{title:"Anggota Kelas",subtitle:"Daftar siswa aktif beserta kontak yang dibagikan pada profil mereka.",icon:"fa-users"},
 pengumuman:{title:"Pengumuman Kelas",subtitle:"Informasi dan tautan yang dibagikan guru untuk kelas ini.",icon:"fa-bullhorn"}
};
function safe(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));}
function dateText(v){let d=v?.toDate?.()|| (v instanceof Date?v:typeof v==="number"?new Date(v):typeof v==="string"?new Date(v):null);return d&&!Number.isNaN(d.getTime())?new Intl.DateTimeFormat("id-ID",{day:"2-digit",month:"long",year:"numeric"}).format(d):"Tanggal belum tersedia";}
function timeValue(v){if(v?.toMillis)return v.toMillis();if(v instanceof Date)return v.getTime();if(typeof v==="number")return v;if(typeof v==="string"){const n=Date.parse(v);return Number.isNaN(n)?0:n;}return 0;}
function urlSafe(v){if(typeof v!=="string"||!v.trim())return "";try{const u=new URL(v);return ["https:","http:"].includes(u.protocol)?u.href:"";}catch{return "";}}
function whatsappUrl(v){let n=String(v||"").replace(/\D/g,"");if(!n)return "";if(n.startsWith("0"))n="62"+n.slice(1);else if(!n.startsWith("62"))n="62"+n;return "https://wa.me/"+n;}
function empty(title,msg,icon="fa-folder-open"){return '<div class="empty-state"><i class="fa-solid '+icon+'"></i><h3>'+safe(title)+'</h3><p>'+safe(msg)+'</p></div>';}
function card(title,desc,meta,link,label,icon="fa-arrow-up-right-from-square"){return '<article class="record-card"><div class="record-top"><div class="record-title">'+safe(title)+'</div></div>'+(desc?'<div class="record-description">'+safe(desc)+'</div>':"")+(meta?'<div class="record-meta">'+meta+'</div>':"")+(link?'<a class="file-link" href="'+safe(link)+'" target="_blank" rel="noopener noreferrer"><i class="fa-solid '+icon+'"></i>'+safe(label)+'</a>':"")+'</article>';}
function meta(items){return items.filter(Boolean).map(x=>'<span>'+x+'</span>').join("");}
const STUDENT_DATA_CACHE_TTL=30*1000;
const STUDENT_DATA_CACHE_PREFIX="absensi.student.data.v1.";
// Hapus cache lama yang sempat menyimpan absensi, izin, atau data kontak anggota.
try{
 for(let i=sessionStorage.length-1;i>=0;i--){
  const key=sessionStorage.key(i)||"";
  if(key.startsWith(STUDENT_DATA_CACHE_PREFIX+"absensi:")||
     key.startsWith(STUDENT_DATA_CACHE_PREFIX+"izin:")||
     key.startsWith(STUDENT_DATA_CACHE_PREFIX+"anggota:")||
     key.includes(":absensi"))sessionStorage.removeItem(key);
 }
}catch(_){}
function normalisasiDataCache(value){
 if(value&&typeof value.toMillis==="function")return value.toMillis();
 if(value instanceof Date)return value.getTime();
 if(Array.isArray(value))return value.map(normalisasiDataCache);
 if(value&&typeof value==="object"){
  const result={};
  Object.entries(value).forEach(([key,item])=>{result[key]=normalisasiDataCache(item);});
  return result;
 }
 return value;
}
async function cachedStudentData(key,loader){
 const storageKey=STUDENT_DATA_CACHE_PREFIX+key;
 try{
  const saved=JSON.parse(sessionStorage.getItem(storageKey)||"null");
  if(saved&&Date.now()-Number(saved.savedAt)>=0&&Date.now()-Number(saved.savedAt)<=STUDENT_DATA_CACHE_TTL&&Array.isArray(saved.data))return saved.data;
 }catch(_){}
 const data=await loader();
 try{
  sessionStorage.setItem(storageKey,JSON.stringify({savedAt:Date.now(),data:normalisasiDataCache(data)}));
 }catch(error){console.warn("Cache data siswa tidak dapat disimpan:",error);}
 return data;
}
async function classDocs(name,idKelas,uid=""){
 const contentTypes=["materi","tugas","jadwalPelajaran","pengumpulanTugas","pengumuman"];
 const load=async()=>{
  const mainSnap=await getDocs(query(collection(db,name),where("idKelas","==",idKelas)));
  const rows=mainSnap.docs.map(d=>({id:d.id,...d.data(),namaKelasSumber:"Kelas utama"}));
  if(!uid||!contentTypes.includes(name))return rows;
  // Gabungkan konten dari semua Kelas Pembelajaran yang sudah disetujui.
  // Absensi dan nomor kelas utama tetap memakai koleksi lama.
  const membershipSnap=await getDocs(query(
   collection(db,"anggotaKelasPembelajaran"),
   where("siswaUid","==",uid)
  ));
  const memberships=membershipSnap.docs.map(d=>d.data())
   .filter(m=>m.statusKeanggotaan==="aktif"&&typeof m.idKelas==="string"&&m.idKelas);
  const classSnaps=await Promise.all(memberships.map(m=>
   getDoc(doc(db,"kelasPembelajaran",m.idKelas)).catch(()=>null)
  ));
  const activeClasses=classSnaps.filter(x=>x?.exists())
   .map(x=>({id:x.id,...x.data()}))
   .filter(x=>x.statusKelas==="aktif");
  const nestedRows=await Promise.all(activeClasses.map(async klass=>{
   if(name==="pengumpulanTugas"){
    const [taskSnap,submissionSnap]=await Promise.all([
     getDocs(query(collection(db,"kelasPembelajaran",klass.id,"tugas"),where("status","==","aktif"))),
     getDocs(query(collection(db,"kelasPembelajaran",klass.id,"pengumpulan"),where("idSiswa","==",uid)))
    ]);
    const taskNames=new Map(taskSnap.docs.map(d=>[d.id,d.data().judul||"Tugas"]));
    return submissionSnap.docs.map(d=>{
     const x=d.data();
     return {id:d.id,idKelas:klass.id,namaKelasSumber:klass.namaKelas||"Kelas Pembelajaran",
      judulFolder:taskNames.get(x.idTugas)||"Pengumpulan Tugas",deskripsiFolder:[x.catatan,x.catatanGuru].filter(Boolean).join(" · "),
      linkFolder:x.link||"",namaGuru:klass.namaPemilik||"Guru",dibuatPada:x.dikirimPada,
      statusPengumpulan:x.status||"terkirim",statusPenilaian:x.statusPenilaian||"",nilai:x.nilai??null,catatanGuru:x.catatanGuru||"",sumberKelasPembelajaran:true};
    });
   }
   // Nama koleksi jadwal di ruang pembelajaran adalah "jadwal";
   // halaman aktivitas Siswa memakai istilah tampilan "jadwalPelajaran".
   const nestedCollection=name==="jadwalPelajaran"?"jadwal":name;
   const snap=await getDocs(query(
    collection(db,"kelasPembelajaran",klass.id,nestedCollection),
    where("status","==","aktif")
   ));
   return snap.docs.map(d=>{
    const x=d.data(),base={id:d.id,idKelas:klass.id,
     namaKelasSumber:klass.namaKelas||"Kelas Pembelajaran",
     namaGuru:x.namaPembuat||klass.namaPemilik||"Guru",
     dibuatPada:x.dibuatPada,sumberKelasPembelajaran:true};
    if(name==="materi")return {...base,...x,judulMateri:x.judul||"Materi",deskripsi:x.deskripsi||"",
     fileMateri:x.link||x.fileMateri||"",jenisFile:x.jenisFile||"Materi"};
    if(name==="tugas")return {...base,...x,judulTugas:x.judul||"Tugas",deskripsiTugas:x.deskripsi||"",
     fileTugas:x.link||x.fileTugas||"",statusTugas:x.status||"aktif"};
    if(name==="jadwalPelajaran")return {...base,...x,namaKegiatan:x.judul||"Jadwal",
     Hari:x.Hari||"",jamMulai:x.jamMulai||"",jamSelesai:x.jamSelesai||"",
     ruangKelas:x.ruangKelas||klass.namaKelas||""};
    return {...base,...x,judulPengumuman:x.judul||"Pengumuman",
     isiPengumuman:x.deskripsi||"",linkDrivePengumuman:x.link||"",
     statusPengumuman:x.jenis||"Informasi"};
   });
  }));
  nestedRows.forEach(group=>rows.push(...group));
  return rows;
 };
 // Cache hanya konten pembelajaran. Kunci mencakup UID agar data antarakun tidak tercampur.
 if(!contentTypes.includes(name))return load();
 return cachedStudentData("kelas-pembelajaran-v2:"+idKelas+":"+name+":"+uid,load);
}
async function absensiMilikSaya(uid,idKelas){
 const fields=["uidSiswa","idSiswa","siswaUid","uid"];const hasil=new Map();
 const results=await Promise.allSettled(fields.map(field=>
  getDocs(query(collection(db,"absensi"),where("idKelas","==",idKelas),where(field,"==",uid)))
 ));
 const errors=[];
 results.forEach(result=>{
  if(result.status==="rejected"){errors.push(result.reason);return;}
  result.value.docs.forEach(d=>hasil.set(d.id,{id:d.id,...d.data()}));
 });
 if(!hasil.size&&errors.length===fields.length)throw errors[0];
 return [...hasil.values()].sort((a,b)=>timeValue(b.dibuatPada||b.tanggal||b.waktu)-timeValue(a.dibuatPada||a.tanggal||a.waktu));
}
function statusText(v){const s=String(v??"").trim().toLowerCase();if(["hadir","h","present","masuk"].includes(s))return "Hadir";if(["sakit","s"].includes(s))return "Sakit";if(["izin","i","ijin"].includes(s))return "Izin";if(["alpa","alpha","a","tidak hadir","tanpa keterangan"].includes(s))return "Alpa";return v?String(v).trim():"Belum diketahui";}
function statusClass(v){return ({Hadir:"status-hadir",Sakit:"status-sakit",Izin:"status-izin",Alpa:"status-alpa"})[v]||"status-unknown";}
function pickValue(obj,keys){for(const k of keys){if(obj[k]!==undefined&&obj[k]!==null&&String(obj[k]).trim()!=="")return obj[k];}return "";}
function renderAttendance(data,historyOnly,user,idKelas){
 const counts={Hadir:0,Sakit:0,Izin:0,Alpa:0};let unknown=0;
 data.forEach(x=>{const s=statusText(pickValue(x,["statusKehadiran","statusAbsensi","status","kehadiran"]));if(counts[s]!==undefined)counts[s]++;else unknown++;});
 const summary='<div class="summary-grid">'+Object.entries(counts).map(([k,v])=>'<div class="summary-card"><span>'+k+'</span><strong>'+v+'</strong></div>').join("")+'</div>';
 const records=data.map(x=>{
  const status=statusText(pickValue(x,["statusKehadiran","statusAbsensi","status","kehadiran"]));
  const tanggal=dateText(pickValue(x,["tanggalAbsensi","tanggal","dibuatPada","waktu","createdAt"]));
  const mapel=pickValue(x,["namaKegiatan","namaMataPelajaran","mapel","judul"])||"";
  const catatan=pickValue(x,["keterangan","catatan","alasan"])||"";
  return '<article class="record-card"><div class="record-top"><div class="record-title">'+safe(mapel||"Catatan Kehadiran")+'</div><span class="status-label attendance-status '+statusClass(status)+'">'+safe(status)+'</span></div><div class="record-meta"><span><i class="fa-regular fa-calendar"></i>'+safe(tanggal)+'</span>'+(catatan?'<span><i class="fa-regular fa-note-sticky"></i>'+safe(catatan)+'</span>':"")+'</div></article>';
 }).join("");
 const unknownNote=unknown?'<div class="notice">'+unknown+' catatan memiliki nilai status di luar Hadir, Sakit, Izin, atau Alpa. Catatan tetap ditampilkan, tetapi tidak dimasukkan ke empat rekap status.</div>':"";
 return summary+(records?'<div class="record-list">'+records+'</div>':empty("Belum Ada Catatan Absensi","Belum ditemukan catatan absensi untuk akun ini.","fa-calendar-xmark"))+unknownNote+(historyOnly?"":'<div id="leaveRequestArea"></div>');
}

async function sendLeaveRequest(event,user,idKelas,profile){
 event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
 const jenis=String(fd.get("jenisIzin")||""),tanggal=String(fd.get("tanggalIzin")||"");
 const deskripsi=String(fd.get("deskripsi")||"").trim(),link=String(fd.get("linkSurat")||"").trim();
 if(!jenis||!tanggal||!deskripsi){alert("Lengkapi jenis, tanggal, dan deskripsi izin.");return;}
 if(link){let u;try{u=new URL(link);}catch{alert("Tautan surat tidak valid.");return;}
  if(u.protocol!=="https:"||!["drive.google.com","docs.google.com"].includes(u.hostname)){alert("Tautan harus berasal dari Google Drive atau Google Docs.");return;}}
 const btn=form.querySelector("button[type=submit]");btn.disabled=true;btn.textContent="Mengirim...";
 try{
  await addDoc(collection(db,"permohonanIzin"),{
   uidSiswa:user.uid,idKelas,namaSiswa:profile.namaLengkap||user.displayName||"Siswa",
   nomorAbsen:Number(profile.nomorAbsen)||0,jenisIzin:jenis,tanggalIzin:tanggal,
   deskripsi,linkSurat:link,statusPermohonan:"menunggu",diajukanPada:serverTimestamp()
  });
  const audit=await catatAktivitas(db,user,{
   jenisAktivitas:"permohonan_izin_diajukan",
   aktivitas:"Mengajukan permohonan izin",
   namaPelaku:profile.namaLengkap||user.displayName||user.email||"Siswa",
   targetNama:profile.namaLengkap||"Siswa",
   targetUid:user.uid,
   idKelas,
   keterangan:"Jenis: "+jenis+"; tanggal: "+tanggal+"; alasan: "+deskripsi,
   statusBaru:"menunggu"
  });
  alert(audit.ok?"Permohonan berhasil dikirim dan dicatat di riwayat. Tunggu pemeriksaan guru.":"Permohonan terkirim, tetapi riwayat gagal dicatat: "+(audit.error?.code||audit.error?.message));
  await renderLeaveRequests(user,idKelas,profile);
 }catch(e){console.error(e);alert("Gagal mengirim: "+(e.code||e.message));}
 finally{btn.disabled=false;btn.textContent="Kirim Permohonan";}
}
async function renderLeaveRequests(user,idKelas,profile){
 const host=document.getElementById("leaveRequestArea");if(!host)return;
 const snap=await getDocs(query(collection(db,"permohonanIzin"),where("idKelas","==",idKelas),where("uidSiswa","==",user.uid)));
 const rows=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>String(b.tanggalIzin||"").localeCompare(String(a.tanggalIzin||"")));
 const now=new Date(),today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,"0"),String(now.getDate()).padStart(2,"0")].join("-");
 host.innerHTML='<section class="record-card" style="margin-top:18px"><h3>Ajukan Izin</h3><p class="record-description">Ajukan izin sakit atau keperluan lain. Surat sakit Google Drive bersifat opsional.</p>'+
 '<form id="leaveRequestForm" style="display:grid;gap:10px;margin-top:12px">'+
 '<label style="font-size:11px;font-weight:700">Jenis izin<select name="jenisIzin" required style="display:block;width:100%;padding:11px;border:1px solid #dce5f0;border-radius:9px;margin-top:5px"><option value="Sakit">Sakit</option><option value="Izin">Izin</option><option value="Keperluan Lain">Keperluan Lain</option></select></label>'+
 '<label style="font-size:11px;font-weight:700">Tanggal izin<input name="tanggalIzin" type="date" min="'+today+'" value="'+today+'" required style="display:block;width:100%;padding:11px;border:1px solid #dce5f0;border-radius:9px;margin-top:5px"></label>'+
 '<label style="font-size:11px;font-weight:700">Deskripsi / alasan<textarea name="deskripsi" required maxlength="1000" rows="3" placeholder="Jelaskan alasan izin..." style="display:block;width:100%;padding:11px;border:1px solid #dce5f0;border-radius:9px;margin-top:5px"></textarea></label>'+
 '<label style="font-size:11px;font-weight:700">Link surat Google Drive (opsional)<input name="linkSurat" type="url" placeholder="https://drive.google.com/..." style="display:block;width:100%;padding:11px;border:1px solid #dce5f0;border-radius:9px;margin-top:5px"></label>'+
 '<button type="submit" class="file-link" style="border:0;cursor:pointer;justify-content:center">Kirim Permohonan</button></form></section>'+
 '<section style="margin-top:18px"><h3>Riwayat Permohonan Izin</h3>'+
 (rows.length?'<div class="record-list">'+rows.map(x=>'<article class="record-card"><div class="record-top"><strong>'+safe(x.jenisIzin)+' · '+safe(dateText(x.tanggalIzin))+'</strong><span class="status-label">'+safe(x.statusPermohonan||"menunggu")+'</span></div><p class="record-description">'+safe(x.deskripsi)+'</p>'+
 (x.linkSurat?'<a class="file-link" href="'+safe(urlSafe(x.linkSurat))+'" target="_blank" rel="noopener noreferrer">Buka surat Drive</a>':"")+'</article>').join("")+'</div>':empty("Belum Ada Permohonan","Permohonan yang dikirim akan tampil di sini."))+'</section>';
 host.querySelector("#leaveRequestForm").addEventListener("submit",e=>sendLeaveRequest(e,user,idKelas,profile));
}
async function renderPage(user,profile,idKelas,namaKelas){
 const host=$("pageContent");host.innerHTML='<div class="loading-state"><i class="fa-solid fa-circle-notch fa-spin"></i> Memuat data dari Firestore...</div>';
 try{
  if(pageKey==="absensi"||pageKey==="riwayat"){
   const data=modePratinjauPengelola?await classDocs("absensi",idKelas):await absensiMilikSaya(user.uid,idKelas);
   host.innerHTML=renderAttendance(data,pageKey==="riwayat",user,idKelas);
   if(pageKey==="absensi"&&!modePratinjauPengelola)await renderLeaveRequests(user,idKelas,profile);
   if(modePratinjauPengelola){
    const note=document.createElement("div");
    note.className="notice";
    note.textContent="Mode pengujian Pengelola: menampilkan catatan kehadiran kelas yang dipilih. Data ini bukan absensi pribadi akun Pengelola.";
    host.prepend(note);
   }
   return;
  }
  if(pageKey==="jadwal"){
   const data=await classDocs("jadwalPelajaran",idKelas,user.uid);const order={senin:1,selasa:2,rabu:3,kamis:4,jumat:5,sabtu:6,minggu:7};data.sort((a,b)=>(order[String(a.Hari||"").toLowerCase()]||99)-(order[String(b.Hari||"").toLowerCase()]||99)||String(a.jamMulai||"").localeCompare(String(b.jamMulai||"")));
   host.innerHTML=data.length?'<div class="record-list">'+data.map(x=>card(x.namaKegiatan||x.namaMataPelajaran||"Jadwal kelas","",meta(['<i class="fa-regular fa-calendar"></i>'+safe(x.Hari||"Hari belum ditentukan"),'<i class="fa-regular fa-clock"></i>'+safe(x.jamMulai||"—")+'–'+safe(x.jamSelesai||"—"),'<i class="fa-solid fa-location-dot"></i>'+safe(x.ruangKelas||namaKelas)]),"","")).join("")+'</div>':empty("Jadwal Belum Tersedia","Belum ada jadwal untuk kelas ini.","fa-calendar-days");return;
  }
  if(pageKey==="materi"){
   const data=await classDocs("materi",idKelas,user.uid);data.sort((a,b)=>timeValue(b.dibuatPada)-timeValue(a.dibuatPada));
   host.innerHTML=data.length?'<div class="record-list">'+data.map(x=>{const url=urlSafe(x.fileMateri||x.linkMateri);return card(x.judulMateri||x.namaFile||"Materi",x.deskripsi||x.deskripsiMateri||"",meta([safe(x.namaKelasSumber||namaKelas),safe(x.namaGuru||"Guru"),safe(dateText(x.dibuatPada)),safe(x.jenisFile||"")]),url,"Buka Materi","fa-arrow-up-right-from-square");}).join("")+'</div>':empty("Belum Ada Materi","Guru belum membagikan materi untuk kelas ini.","fa-book-open");return;
  }
  if(pageKey==="tugas"){
   const data=await classDocs("tugas",idKelas,user.uid);data.sort((a,b)=>timeValue(b.dibuatPada)-timeValue(a.dibuatPada));
   host.innerHTML=data.length?'<div class="record-list">'+data.map(x=>{const file=urlSafe(x.fileTugas);const folder=urlSafe(x.linkFolderPengumpulan);return '<article class="record-card"><div class="record-top"><div class="record-title">'+safe(x.judulTugas||"Tugas tanpa judul")+'</div><span class="status-label">'+safe(x.statusTugas||"Tugas")+'</span></div><div class="record-description">'+safe(x.deskripsiTugas||"Tidak ada instruksi tambahan.")+'</div><div class="record-meta">'+meta(['<i class="fa-solid fa-school"></i>'+safe(x.namaKelasSumber||namaKelas),'<i class="fa-regular fa-calendar-plus"></i>Dibuat: '+safe(dateText(x.dibuatPada)),'<i class="fa-regular fa-clock"></i>Batas: '+safe(x.batasPengumpulan?dateText(x.batasPengumpulan):"—")])+'</div>'+(file?'<a class="file-link" href="'+safe(file)+'" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-file-arrow-down"></i>Buka File Tugas</a>':"")+(folder?'<a class="file-link" href="'+safe(folder)+'" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-google-drive"></i>Buka Folder Pengumpulan</a>':"")+'</article>';}).join("")+'</div>':empty("Belum Ada Tugas","Belum ada tugas yang diterbitkan untuk kelas ini.","fa-file-pen");return;
  }
  if(pageKey==="pengumpulan"){
   const data=await classDocs("pengumpulanTugas",idKelas,user.uid);data.sort((a,b)=>timeValue(b.dibuatPada)-timeValue(a.dibuatPada));
   host.innerHTML=data.length?'<div class="record-list">'+data.map(x=>card(x.judulFolder||"Folder Pengumpulan Tugas",x.deskripsiFolder||"",meta([safe(x.namaKelasSumber||namaKelas),safe(x.namaGuru||"Guru kelas"),safe(x.statusPengumpulan||""),x.statusPenilaian?safe(x.statusPenilaian):"",x.nilai!==null&&x.nilai!==undefined?"Nilai: "+safe(x.nilai):"",safe(dateText(x.dibuatPada))]),urlSafe(x.linkFolder),"Buka Folder Google Drive","fa-brands fa-google-drive")).join("")+'</div>':empty("Belum Ada Folder Pengumpulan","Guru belum membagikan folder pengumpulan tugas untuk kelas ini.","fa-folder-open");return;
  }
  if(pageKey==="pengumuman"){
   const data=await classDocs("pengumuman",idKelas,user.uid);
   const now=Date.now();
   if(timerPembaruanPengumuman)clearTimeout(timerPembaruanPengumuman);
   const batasBerikutnya=data.flatMap(x=>[x.waktuPublikasi,x.waktuHapus].map(timeValue)).filter(t=>t>now);
   if(batasBerikutnya.length){
    const next=Math.min(...batasBerikutnya);
    timerPembaruanPengumuman=setTimeout(()=>renderPage(user,profile,idKelas,namaKelas),Math.max(250,Math.min(next-now+150,2147483647)));
   }
   const tayang=data.filter(x=>{
    const mulai=x.waktuPublikasi?timeValue(x.waktuPublikasi):0;
    const akhir=x.waktuHapus?timeValue(x.waktuHapus):0;
    return (!x.waktuPublikasi||mulai<=now)&&(!x.waktuHapus||akhir>now);
   });
   tayang.sort((a,b)=>timeValue(b.dibuatPada)-timeValue(a.dibuatPada));
   host.innerHTML=tayang.length?'<div class="record-list">'+tayang.map(x=>{const judul=pickValue(x,["judulPengumuman","Judul_pengumuman","judul"])||"Pengumuman";const isi=pickValue(x,["isiPengumuman","isi","deskripsi"])||"";const link=urlSafe(pickValue(x,["linkDrivePengumuman","linkPengumuman","linkDrive"]));return card(judul,isi,meta([safe(x.namaKelasSumber||namaKelas),safe(x.namaGuru||x.dibuatOleh||"Guru"),safe(dateText(x.dibuatPada)),safe(x.statusPengumuman||"Informasi")]),link,"Buka Lampiran","fa-brands fa-google-drive");}).join("")+'</div>':empty("Belum Ada Pengumuman","Belum ada pengumuman yang sedang tayang untuk kelas ini.","fa-bullhorn");return;
  }
  if(pageKey==="anggota"){
   const memberSnap=await getDocs(query(collection(db,"profilAnggotaKelas"),where("idKelas","==",idKelas),where("statusKeanggotaan","==","aktif")));
   const active=memberSnap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>Number(a.nomorAbsen||0)-Number(b.nomorAbsen||0));
   const renderList=()=>{
    host.innerHTML=active.length?'<div class="record-list">'+active.map((x,i)=>{
     const photo=urlSafe(x.fotoProfil);
     return '<article class="record-card member-profile-card"><div style="display:flex;align-items:center;gap:13px;min-width:0">'+
      '<div style="width:48px;height:48px;flex:0 0 48px;border-radius:50%;overflow:hidden;background:#eaf1fb;display:grid;place-items:center;color:#3977d5">'+(photo?'<img src="'+safe(photo)+'" alt="Foto anggota" style="width:100%;height:100%;object-fit:cover" loading="lazy">':'<i class="fa-solid fa-user"></i>')+'</div>'+
      '<div style="min-width:0;flex:1"><div class="record-title">'+safe(x.namaLengkap||"Siswa")+(x.id===user.uid?" (Saya)":"")+'</div><div class="record-meta"><span>Nomor absen: '+safe(x.nomorAbsen??"—")+'</span><span>'+safe(x.namaKelas||namaKelas)+'</span></div></div>'+
      '<button type="button" class="file-link" data-member-index="'+i+'" style="margin:0;border:0;white-space:nowrap">Lihat Profil</button></div></article>';
    }).join("")+'</div>':empty("Belum Ada Anggota","Belum ada profil anggota aktif yang dapat ditampilkan.","fa-users");
    host.querySelectorAll("[data-member-index]").forEach(btn=>btn.addEventListener("click",async()=>{
     const x=active[Number(btn.dataset.memberIndex)];if(!x)return;
     const photo=urlSafe(x.fotoProfil);
     const milikSaya=Number(x.nomorAbsen)===Number(profile.nomorAbsen);
     const email=String(x.email||"").trim();
     const phone=String(x.nomorTelepon||"").trim();
     const memberStatus=String(x.statusKeanggotaan||"aktif").trim().toLowerCase();
     const memberStatusLabel=memberStatus==="nonaktif_permanen"?"Nonaktif permanen":memberStatus==="nonaktif_sementara"?"Nonaktif sementara":"Aktif";
     let panelKehadiran='<div class="notice">Ringkasan kehadiran anggota lain tidak ditampilkan untuk menjaga privasi. Siswa dapat melihat catatan kehadirannya sendiri melalui menu Absensi Saya dan Riwayat Kehadiran.</div>';
     if(milikSaya){
      const records=await absensiMilikSaya(user.uid,idKelas);
      const counts={Hadir:0,Sakit:0,Izin:0,Alpa:0};
      records.forEach(r=>{const st=statusText(pickValue(r,["statusKehadiran","statusAbsensi","status","kehadiran"]));if(counts[st]!==undefined)counts[st]++;});
      const latest=records[0];
      const latestStatus=latest?statusText(pickValue(latest,["statusKehadiran","statusAbsensi","status","kehadiran"])):"Belum ada catatan";
      panelKehadiran='<section class="record-card" style="margin-top:16px"><h3>Status Kehadiran Saya</h3><div class="summary-grid">'+Object.entries(counts).map(([k,v])=>'<div class="summary-card"><span>'+k+'</span><strong>'+v+'</strong></div>').join("")+'</div><p class="record-meta">Status terakhir: <strong>'+safe(latestStatus)+'</strong></p><div style="display:flex;gap:10px;flex-wrap:wrap"><a class="file-link" href="./absensi-saya.html">Buka Absensi Saya</a><a class="file-link" href="./riwayat-kehadiran.html">Buka Riwayat Kehadiran</a></div></section>';
     }
     host.innerHTML='<button type="button" id="backToMembers" class="file-link" style="margin:0 0 18px;border:0"><i class="fa-solid fa-arrow-left"></i> Kembali ke Anggota</button><div class="record-card">'+
      '<div style="text-align:center;padding:12px 0 22px"><div style="width:104px;height:104px;margin:0 auto 14px;border-radius:50%;overflow:hidden;background:#eaf1fb;color:#3977d5;display:grid;place-items:center;font-size:32px">'+(photo?'<img src="'+safe(photo)+'" alt="Foto profil" style="width:100%;height:100%;object-fit:cover">':'<i class="fa-solid fa-user"></i>')+'</div><h2 style="font-size:18px;margin-bottom:7px">'+safe(x.namaLengkap||"Siswa")+'</h2><span class="status-label">Anggota '+safe(memberStatusLabel)+'</span></div>'+
      '<div class="class-info-grid">'+
      '<div class="class-info"><span>Nama Lengkap</span><strong>'+safe(x.namaLengkap||"Belum tersedia")+'</strong></div>'+
      '<div class="class-info"><span>Gmail</span><strong>'+(email?'<a href="mailto:'+safe(email)+'">'+safe(email)+'</a>':"Belum diisi")+'</strong></div>'+
      '<div class="class-info"><span>Nomor Telepon</span><strong>'+(phone?'<a href="'+safe(whatsappUrl(phone))+'" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-whatsapp"></i> '+safe(phone)+' · Chat WhatsApp</a>':"Belum diisi")+'</strong></div>'+
      '<div class="class-info"><span>Nomor Absen</span><strong>'+safe(x.nomorAbsen??"—")+'</strong></div>'+
      '<div class="class-info"><span>Kelas</span><strong>'+safe(x.namaKelas||namaKelas)+'</strong></div>'+
      '<div class="class-info"><span>Status Keanggotaan</span><strong>'+safe(memberStatusLabel)+'</strong></div>'+
      '</div></div>'+panelKehadiran;
     $("backToMembers").addEventListener("click",renderList);
    }));
   };
   renderList();return;
  }
  host.innerHTML=empty("Halaman Tidak Dikenali","Menu ini belum memiliki halaman yang sesuai.");
 }catch(e){console.error("Gagal memuat halaman siswa:",e);host.innerHTML=empty("Gagal Memuat Data",e.code||e.message||"Periksa koneksi dan aturan akses Firestore.","fa-triangle-exclamation");}
}
function showError(title,msg){$("pageContent").innerHTML=empty(title,msg,"fa-triangle-exclamation");}
onAuthStateChanged(auth,async user=>{
 if(!user){showError("Belum Login","Silakan masuk menggunakan akun Google.");return;}
 try{
  const profile=await getProfilSesi(user,{maxAgeMs:2*60*1000});
  if(!profile)throw new Error("Profil akun tidak ditemukan.");
  if(String(profile.statusAkun??profile["Status akun "]??"").trim().toLowerCase()!=="aktif")throw new Error("Akun belum aktif.");
  const roles=Array.isArray(profile.peran)?profile.peran:[];
  let selectedRole="",previewMode="",previewUid="",previewClassId="";
  try{
   selectedRole=sessionStorage.getItem("absensi.activeRole.v1")||"";
   previewMode=sessionStorage.getItem("absensi.previewMode")||"";
   previewUid=sessionStorage.getItem("absensi.previewUserUid")||"";
   previewClassId=sessionStorage.getItem("absensi.previewClassId")||"";
  }catch(_){}
  modePratinjauPengelola=(roles.includes("developer_admin")||roles.includes("super_admin"))
   &&previewMode==="super_admin"&&previewUid===user.uid&&selectedRole==="siswa";
  let idKelas="",kelasData=null;
  if(modePratinjauPengelola){
   if(!previewClassId)throw new Error("Pilih ruang kelas terlebih dahulu dari Dashboard Siswa.");
   idKelas=previewClassId;
   const kelasSnap=await getDoc(doc(db,"sekolah","utama","kelas",idKelas));
   if(!kelasSnap.exists())throw new Error("Kelas pilihan tidak ditemukan di Firestore.");
   kelasData=kelasSnap.data();
  }else{
   if(!roles.includes("siswa"))throw new Error("Halaman ini hanya untuk Siswa. Pengelola dapat mengujinya melalui mode Siswa.");
   idKelas=profile.idKelas||"";
   if(!idKelas)throw new Error("Akun siswa belum memiliki kelas.");
   const [member,kelasSnap]=await Promise.all([
    getDoc(doc(db,"anggotaKelas",user.uid)),
    getDoc(doc(db,"sekolah","utama","kelas",idKelas))
   ]);
   if(!member.exists()||member.data().uid!==user.uid||member.data().idKelas!==idKelas||String(member.data().statusKeanggotaan||"").trim().toLowerCase()!=="aktif")throw new Error("Keanggotaan kelas belum aktif.");
   if(!kelasSnap.exists()||String(kelasSnap.data().statusKelas||"").trim().toLowerCase()!=="aktif")throw new Error("Kelas tidak ditemukan atau tidak aktif.");
   kelasData=kelasSnap.data();
  }
  const nama=profile.namaLengkap||profile["Nama lengkap "]||user.displayName||(modePratinjauPengelola?"Pengelola":"Siswa");
  const namaKelas=kelasData.namaKelas||profile.namaKelas||"Kelas Siswa";
  $("pageTitle").textContent=pageConfig[pageKey]?.title||"Aktivitas Siswa";
  $("pageSubtitle").textContent=modePratinjauPengelola?"Mode pengujian Pengelola · "+namaKelas:(pageConfig[pageKey]?.subtitle||"Data kelas aktif.");
  document.title=$("pageTitle").textContent+" | Absensi Sekolah";
  $("studentIdentity").textContent=(modePratinjauPengelola?"Mode Siswa Pengelola · ":"")+nama+" · "+namaKelas;
  await renderPage(user,profile,idKelas,namaKelas);
 }catch(e){console.error(e);showError("Akses Tidak Tersedia",e.message||e.code||"Tidak dapat memeriksa akun.");}
});
