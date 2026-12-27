import { auth, db } from "./firebase.js";
import { initRecordMenus } from "./record-menu.js";
import { catatAktivitasGuru } from "./guru-activity-log.js?v=20261223-subject-audit";
import { getProfilSesi, hapusSesiAkun } from "./session-akun.js?v=20261225-session-shared-v3";
import { onAuthStateChanged, updateProfile } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import { collection, doc, getDoc, getDocs, query, where, setDoc, addDoc, deleteDoc, updateDoc, serverTimestamp, Timestamp, writeBatch } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const $ = id => document.getElementById(id);
initRecordMenus();
const page = document.body.dataset.guruPage || "absensi";
const titles = {
  absensi: ["Absensi Kelas", "Rekap status kehadiran dari catatan Firestore."],
  dataAbsensi: ["Data Absensi", "Pemantauan dan rekap catatan kehadiran kelas dari Firestore."],
  jadwal: ["Jadwal Pelajaran", "Jadwal yang tersimpan untuk kelas yang diampu."],
  riwayat: ["Riwayat Kehadiran", "Riwayat catatan kehadiran siswa dari Firestore."],
  profil: ["Profil Saya", "Informasi profil akun Guru yang tersimpan di sistem."],
  tugas: ["Pengelolaan Tugas", "Daftar tugas yang diterbitkan untuk kelas yang diampu."],
  materi: ["Materi Pembelajaran", "Materi yang tersimpan untuk kelas yang diampu."],
  pengumuman: ["Pengumuman Kelas", "Informasi yang diterbitkan untuk kelas yang diampu."],
  pengumpulan: ["Folder Pengumpulan", "Folder pengumpulan tugas yang tersimpan untuk kelas."],
  anggota: ["Anggota Kelas", "Daftar siswa aktif pada kelas yang diampu."]
};
const state = { user:null, profile:null, roles:[], classes:[], classId:"", subjects:[], subjectId:"" };
const manager = () => state.roles.some(r => ["developer_admin","super_admin","admin"].includes(r));
const pengelolaUtama = () => state.roles.some(r => ["developer_admin","super_admin"].includes(r));
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const asDate = v => {
  if (v?.toDate) return v.toDate();
  if (v instanceof Date) return v;
  if (typeof v === "string" || typeof v === "number") { const d = new Date(v); if (!Number.isNaN(d.getTime())) return d; }
  return null;
};
const dateText = v => { const d=asDate(v); return d ? new Intl.DateTimeFormat("id-ID",{dateStyle:"medium",timeStyle:"short"}).format(d) : "—"; };
const validHttps = v => { try { return new URL(String(v||"")).protocol === "https:"; } catch { return false; } };
function whatsappUrl(value){let n=String(value||"").replace(/\D/g,"");if(!n)return "";if(n.startsWith("0"))n="62"+n.slice(1);else if(!n.startsWith("62"))n="62"+n;return "https://wa.me/"+n;}
const statusText = v => {
  const s=String(v ?? "").trim().toLowerCase();
  if (["hadir","h","present","masuk"].includes(s)) return "Hadir";
  if (["sakit","s","sick"].includes(s)) return "Sakit";
  if (["izin","i","ijin","permission"].includes(s)) return "Izin";
  if (["alpa","alpha","a","absent","tidak hadir","tanpa keterangan"].includes(s)) return "Alpa";
  return v ? String(v) : "Belum diketahui";
};
function message(t, error=false){ $("message").textContent=t; $("message").className="message"+(error?" error":""); }
function renderEmpty(t){ $("content").innerHTML='<div class="empty">'+esc(t)+'</div>'; }
const GURU_CLASS_CACHE_PREFIX="absensi.guru.classData.v1.";
const GURU_CLASS_CACHE_TTL=30*1000;
// Hapus cache lama yang pernah menyimpan data absensi dan kontak anggota.
try{
 for(let i=sessionStorage.length-1;i>=0;i--){
  const key=sessionStorage.key(i)||"";
  if(key.startsWith(GURU_CLASS_CACHE_PREFIX)&&(key.includes(":members:")||key.endsWith(":rows:absensi")))sessionStorage.removeItem(key);
 }
}catch(_){}
function normalisasiGuruCache(value){
 if(value&&typeof value.toMillis==="function")return value.toMillis();
 if(value instanceof Date)return value.getTime();
 if(Array.isArray(value))return value.map(normalisasiGuruCache);
 if(value&&typeof value==="object"){
  const result={};
  Object.entries(value).forEach(([key,item])=>{result[key]=normalisasiGuruCache(item);});
  return result;
 }
 return value;
}
function hapusCacheKelasGuru(){
 const uid=state.user?.uid;
 if(!uid)return;
 const prefixes=[
  GURU_CLASS_CACHE_PREFIX+uid+(state.classId?":"+state.classId+":":":"),
  "absensi.roomGuru.content.v1."+uid+(state.classId?":"+state.classId+":":":"),
  "absensi.dashboardGuruCounts.v1."+uid+".",
  "absensi.dashboardGuruActivity.v1."+uid+"."
 ];
 try{
  for(let i=sessionStorage.length-1;i>=0;i--){
   const key=sessionStorage.key(i);
   if(key&&prefixes.some(prefix=>key.startsWith(prefix)))sessionStorage.removeItem(key);
  }
 }catch(_){}
}
async function cachedGuruClassData(name,loader){
 const key=GURU_CLASS_CACHE_PREFIX+state.user.uid+":"+state.classId+":"+name;
 try{
  const saved=JSON.parse(sessionStorage.getItem(key)||"null");
  if(saved&&Date.now()-Number(saved.savedAt)>=0&&Date.now()-Number(saved.savedAt)<=GURU_CLASS_CACHE_TTL&&Array.isArray(saved.data))return saved.data;
 }catch(_){}
 const data=await loader();
 try{sessionStorage.setItem(key,JSON.stringify({savedAt:Date.now(),data:normalisasiGuruCache(data)}));}
 catch(error){console.warn("Cache data kelas Guru tidak dapat disimpan:",error);}
 return data;
}
async function getClassRows(name){
  if(!state.classId) return [];
  const load=async()=>{
    const snap=await getDocs(query(collection(db,name),where("idKelas","==",state.classId)));
    return snap.docs.map(d=>({id:d.id,...d.data()})).filter(row => name !== "absensi" || (!row.canceledAt && !row.dibatalkanPada));
  };
  // Cache hanya konten pembelajaran. Data absensi tidak disimpan di storage browser.
  if(!["materi","tugas","jadwalPelajaran","pengumpulanTugas","pengumuman"].includes(name))return load();
  return cachedGuruClassData("rows:"+name,load);
}
function activeClass(){return state.classes.find(c=>c.id===state.classId);}
const pageUsesSubject=["materi","tugas","pengumpulan","jadwal","pengumuman"].includes(page);
async function loadSubjectsForCurrentClass(){
 if(!pageUsesSubject)return;
 const c=activeClass();
 const ids=Array.isArray(c?.mataPelajaranIds)?c.mataPelajaranIds:(c?.idMataPelajaran?[c.idMataPelajaran]:[]);
 const snapshots=ids.length?await Promise.all(ids.map(id=>getDoc(doc(db,"sekolah","utama","mataPelajaran",id)).catch(()=>null))):[];
 state.subjects=snapshots.filter(s=>s?.exists()).map(s=>({id:s.id,...s.data()}))
  .filter(s=>s.statusMataPelajaran==="aktif"&&(manager()||s.guruUid===state.user.uid||s.dibuatOleh===state.user.uid));
 let select=$("subjectSelect");
 if(!select){
  const picker=$("classPicker");
  if(!picker)return;
  const label=document.createElement("label");label.htmlFor="subjectSelect";label.textContent="Mata pelajaran";
  select=document.createElement("select");select.id="subjectSelect";
  picker.append(label,select);
 }
 const preferred=state.subjectId;
 select.innerHTML=state.subjects.length?state.subjects.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.namaMataPelajaran||"Mata Pelajaran")+'</option>').join(""):'<option value="">Belum ada mata pelajaran aktif</option>';
 state.subjectId=state.subjects.some(s=>s.id===preferred)?preferred:(state.subjects[0]?.id||"");
 select.value=state.subjectId;select.disabled=!state.subjects.length;
 if(!select.dataset.bound){
  select.addEventListener("change",async()=>{state.subjectId=select.value;await render();});
  select.dataset.bound="true";
 }
}
async function logGuruActivity(jenisAktivitas, aktivitas, targetNama="", keterangan="", statusBaru="", targetUid=""){
 const c=activeClass();
 // Batalkan cache segera setelah operasi utama berhasil, tidak bergantung pada hasil penulisan riwayat.
 hapusCacheKelasGuru();
 const result=await catatAktivitasGuru(db,state.user,state.profile,{
  jenisAktivitas,aktivitas,targetNama,targetUid,idKelas:state.classId,
  namaKelas:c?.namaKelas||state.classId,keterangan,statusBaru
 });
 if(!result.ok)console.warn("Riwayat aktivitas Guru tidak tercatat:",result.error);
}

async function getClassMembers(includeInactive=false){
  if(!state.classId) return [];
  const [profileSnap,memberSnap]=await Promise.all([
    getDocs(query(collection(db,"profilAnggotaKelas"),where("idKelas","==",state.classId))),
    getDocs(query(collection(db,"anggotaKelas"),where("idKelas","==",state.classId)))
  ]);
  const profileByNumber=new Map(profileSnap.docs.map(d=>[String(d.data().nomorAbsen??""),{profileId:d.id,...d.data()}]));
  let result=memberSnap.docs.map(d=>{
    const raw=d.data();
    const member={memberId:d.id,uid:raw.uid||raw.idSiswa||d.id,...raw};
    const profile=profileByNumber.get(String(member.nomorAbsen??""))||{};
    return {...profile,...member,id:profile.profileId||d.id,profileId:profile.profileId||"",uid:member.uid,
      namaLengkap:profile.namaLengkap||member.namaLengkap||member.namaSiswa||"Siswa",
      fotoProfil:profile.fotoProfil||member.fotoProfil||"",
      statusKeanggotaan:member.statusKeanggotaan||profile.statusKeanggotaan||"aktif"};
  });
  if(!result.length) result=profileSnap.docs.map(d=>({id:d.id,profileId:d.id,uid:d.data().uid||d.data().idSiswa||"",...d.data()}));
  return result.filter(m=>includeInactive||String(m.statusKeanggotaan||"aktif").trim().toLowerCase()==="aktif")
    .sort((a,b)=>Number(a.nomorAbsen||0)-Number(b.nomorAbsen||0));
}
function attendanceValue(r){
  return statusText(r.statusKehadiran??r.statusAbsensi??r.status??r.kehadiran);
}
function localDateKey(){
 const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
}
function attendanceId(uid,date=localDateKey()){return state.classId+"_"+date+"_"+uid;}
async function saveAttendance(member,status,reason=""){
 if(!member.uid)throw new Error("UID siswa tidak ditemukan. Periksa pemetaan anggota kelas.");
 if(!["Hadir","Alpa","Sakit","Izin"].includes(status))throw new Error("Status absensi tidak valid.");
 if(["Sakit","Izin"].includes(status)&&!String(reason).trim())throw new Error("Alasan wajib diisi untuk status Sakit atau Izin.");
 const date=localDateKey();
 const existing=state.attendanceRows?.find(r=>String(r.tanggal||"")===date&&String(r.uidSiswa||r.idSiswa||r.siswaUid||r.uid||"")===String(member.uid));
 const previousStatus=existing?.statusKehadiran||"";
 const data={idKelas:state.classId,uidSiswa:member.uid,namaSiswa:member.namaLengkap||member.namaSiswa||"Siswa",nomorAbsen:Number(member.nomorAbsen)||0,tanggal:date,statusKehadiran:status,diambilOleh:state.user.uid,namaGuru:state.profile?.namaLengkap||state.user.email||"Guru",...(reason.trim()?{alasan:reason.trim()}: {})};
 if(existing){
  const existingRef=doc(db,"absensi",existing.id);
  await setDoc(existingRef,{statusKehadiran:status,alasan:reason.trim(),diperbaruiPada:serverTimestamp()},{merge:true});
 }else{
  const newRef=doc(db,"absensi",attendanceId(member.uid));
  await setDoc(newRef,{...data,dibuatPada:serverTimestamp()});
 }
 await logGuruActivity("absensi_dicatat","Mencatat absensi siswa",data.namaSiswa,date+" · "+status,status,member.uid);
 message("Absensi "+data.namaSiswa+" berhasil disimpan: "+status+".");
 await render();
}
async function changeMemberStatus(member,status){
 if(!member.uid||!member.memberId)throw new Error("Pemetaan anggota kelas tidak lengkap.");
 if(!["nonaktif_sementara","nonaktif_permanen","aktif"].includes(status))throw new Error("Status anggota tidak valid.");
 if(status==="aktif"&&member.statusKeanggotaan==="nonaktif_permanen")throw new Error("Nonaktif permanen hanya dapat dipulihkan Pengelola.");
 const batch=writeBatch(db);
 batch.update(doc(db,"anggotaKelas",member.memberId),{statusKeanggotaan:status});
 if(member.profileId)batch.update(doc(db,"profilAnggotaKelas",member.profileId),{statusKeanggotaan:status});
 await batch.commit();
 await logGuruActivity("status_anggota_diubah","Mengubah status keanggotaan siswa",member.namaLengkap||member.namaSiswa||"Siswa", "Status anggota kelas diperbarui.",status,member.uid);
 message("Status keanggotaan siswa berhasil diperbarui.");
 await render();
}

async function reviewLeaveRequest(req,status){
 if(!["disetujui","ditolak"].includes(status))throw new Error("Status keputusan tidak valid.");
 if(!req.idKelas||req.idKelas!==state.classId)throw new Error("Permohonan bukan milik kelas yang sedang dipilih.");
 const batch=writeBatch(db);
 batch.update(doc(db,"permohonanIzin",req.id),{
  statusPermohonan:status,ditinjauOleh:state.user.uid,ditinjauPada:serverTimestamp()
 });
 if(status==="disetujui"){
  if(!req.uidSiswa)throw new Error("UID siswa pada permohonan tidak ditemukan.");
  const tanggal=String(req.tanggalIzin||"");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(tanggal))throw new Error("Tanggal izin tidak valid.");
  const nomorAbsen=Number(req.nomorAbsen);
  if(!Number.isInteger(nomorAbsen))throw new Error("Nomor absen siswa tidak valid.");
  const attendanceId=req.idKelas+"_"+tanggal+"_"+req.uidSiswa;
  const attendanceRows=Array.isArray(state.attendanceRows)?state.attendanceRows:[];
  // Cari catatan dari hasil query kelas yang sudah diizinkan Rules.
  // Jangan getDoc langsung ke ID yang mungkin belum ada: Rules membaca resource.data.
  const oldAttendance=attendanceRows.find(row=>
   row.id===attendanceId
   || (String(row.idKelas||"")===req.idKelas
    && String(row.uidSiswa||"")===String(req.uidSiswa)
    && String(row.tanggal||"")===tanggal)
  );
  const attendanceRef=doc(db,"absensi",oldAttendance?.id||attendanceId);
  const statusKehadiran=req.jenisIzin==="Sakit"?"Sakit":"Izin";
  const alasan=String(req.deskripsi||"").trim();
  if(!alasan)throw new Error("Alasan permohonan kosong.");
  if(oldAttendance){
   // Catatan yang ada hanya mengubah field yang diizinkan Rules.
   batch.update(attendanceRef,{
    statusKehadiran,alasan,diperbaruiPada:serverTimestamp()
   });
  }else{
   batch.set(attendanceRef,{
    idKelas:req.idKelas,uidSiswa:req.uidSiswa,namaSiswa:req.namaSiswa||"Siswa",
    nomorAbsen,tanggal,statusKehadiran,alasan,
    diambilOleh:state.user.uid,
    namaGuru:state.profile?.namaLengkap||state.user.email||"Guru",
    dibuatPada:serverTimestamp()
   });
  }
 }
 await batch.commit();
 await logGuruActivity("permohonan_izin_ditinjau",status==="disetujui"?"Menyetujui permohonan izin":"Menolak permohonan izin",req.namaSiswa||"Siswa",req.tanggalIzin||"",status,req.uidSiswa||"");
 message(status==="disetujui"?"Permohonan disetujui dan dicatat pada absensi.":"Permohonan izin ditolak.");
 await render();
}
function renderLeaveRequests(requests){
 const pending=requests.filter(x=>x.statusPermohonan==="menunggu");
 return '<section><h3>Permohonan Izin Siswa</h3><p class="hint">Permohonan yang disetujui dicatat pada tanggal izin.</p>'+
 (pending.length?pending.map(x=>'<article class="item"><strong>'+esc(x.namaSiswa||"Siswa")+' · '+esc(x.jenisIzin||"Izin")+'</strong><p>'+esc(x.deskripsi||"")+'</p><small>'+esc(x.tanggalIzin||"—")+'</small>'+
 (validHttps(x.linkSurat)?'<p><a href="'+esc(x.linkSurat)+'" target="_blank" rel="noopener noreferrer">Buka surat Google Drive</a></p>':"")+
 '<div style="display:flex;gap:8px;margin-top:10px"><button class="btn" data-review-izin="disetujui" data-id="'+esc(x.id)+'">Setujui</button><button class="btn" style="background:#a94444" data-review-izin="ditolak" data-id="'+esc(x.id)+'">Tolak</button></div></article>').join(""):'<div class="empty">Tidak ada permohonan yang menunggu.</div>')+'</section>';
}
function renderTakeAttendance(members,rows,requests=[]){
 const today=localDateKey();
 const todaysRows=rows.filter(r=>String(r.tanggal||"")===today);
 state.attendanceRows=todaysRows;
 const active=members.filter(m=>String(m.statusKeanggotaan||"aktif").toLowerCase()==="aktif");
 const inactive=members.filter(m=>!active.includes(m));
 const byUid=new Map(todaysRows.map(r=>[String(r.uidSiswa||r.idSiswa||r.siswaUid||r.uid||""),r]));
 const counts={"Hadir":0,"Alpa":0,"Sakit":0,"Izin":0,"Belum":0};
 const cards=members.map(m=>{
  const record=byUid.get(String(m.uid)),status=record?.statusKehadiran||"Belum";
  if(counts[status]!==undefined)counts[status]++;
  const enabled=String(m.statusKeanggotaan||"aktif").toLowerCase()==="aktif";
  const buttons=enabled?["Hadir","Alpa","Sakit","Izin"].map(s=>'<button class="attendance-action '+(status===s?'selected':'')+'" type="button" data-attendance="'+s+'" data-uid="'+esc(m.uid)+'" aria-label="'+s+'" title="'+s+'">'+(s==="Hadir"?'✓':s==="Alpa"?'×':s==="Sakit"?'S':'I')+'</button>').join(""):'';
  const menu=enabled?'<button type="button" data-member-status="nonaktif_sementara" data-uid="'+esc(m.uid)+'">Nonaktifkan sementara</button><button type="button" data-member-status="nonaktif_permanen" data-uid="'+esc(m.uid)+'" class="danger">Nonaktifkan permanen</button>':(m.statusKeanggotaan==="nonaktif_sementara"?'<button type="button" data-member-status="aktif" data-uid="'+esc(m.uid)+'">Aktifkan kembali</button>':'<span>Hubungi Pengelola untuk pemulihan</span>');
  return '<article class="attendance-row"><div class="attendance-identity"><strong>'+esc(m.namaLengkap||m.namaSiswa||"Siswa")+'</strong><small>No. absen '+esc(m.nomorAbsen??"—")+' · '+esc(enabled?status:m.statusKeanggotaan)+'</small>'+(record?.alasan?'<small>Alasan: '+esc(record.alasan)+'</small>':'')+'</div><div class="attendance-actions">'+buttons+'</div><details class="attendance-menu"><summary aria-label="Aksi siswa">⋮</summary><div>'+menu+'</div></details></article>';
 }).join("");
 $("content").innerHTML=renderLeaveRequests(requests)+'<div class="attendance-heading"><div><h2>Absensi Siswa Hari Ini</h2><p>'+esc(localDateKey())+' · '+active.length+' siswa aktif</p></div><span class="attendance-class">'+esc(activeClass()?.namaKelas||"Kelas")+'</span></div><div class="attendance-summary">'+Object.entries(counts).map(([k,v])=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>').join("")+'</div><p class="hint">Centang untuk Hadir, silang untuk Alpa. Tombol S dan I untuk Sakit dan Izin.</p><div class="attendance-list">'+(cards||'<div class="empty">Belum ada anggota kelas.</div>')+'</div>';
 $("content").onclick=async e=>{
  const mark=e.target.closest("[data-attendance]"),action=e.target.closest("[data-member-status]"),review=e.target.closest("[data-review-izin]");
  try{
   if(mark){const m=members.find(x=>String(x.uid)===mark.dataset.uid);if(m){const st=mark.dataset.attendance;let reason="";if(st==="Sakit"||st==="Izin"){reason=prompt("Masukkan alasan "+st.toLowerCase()+" untuk "+(m.namaLengkap||"siswa")+":")||"";if(!reason.trim())return;}await saveAttendance(m,st,reason);}}
   if(review){const req=requests.find(x=>x.id===review.dataset.id);if(req)await reviewLeaveRequest(req,review.dataset.reviewIzin);return;}
   if(action){action.closest("details.attendance-menu")?.removeAttribute("open");const m=members.find(x=>String(x.uid)===action.dataset.uid);if(!m)return;const s=action.dataset.memberStatus;if(s!=="aktif"&&!confirm(s==="nonaktif_permanen"?"Nonaktifkan siswa secara permanen?":"Nonaktifkan siswa sementara?"))return;if(s==="aktif"&&!confirm("Aktifkan kembali siswa ini?"))return;await changeMemberStatus(m,s);}
  }catch(err){console.error(err);message("Gagal menyimpan: "+(err.code||err.message),true);}
 };
}
function renderAbsensi(rows,members){
  const counts={"Hadir":0,"Sakit":0,"Izin":0,"Alpa":0};
  const byUid=new Map(), byNumber=new Map();
  members.forEach(m=>{
    const item={nama:m.namaLengkap||m.namaSiswa||"Siswa",nomor:m.nomorAbsen??"—",Hadir:0,Sakit:0,Izin:0,Alpa:0};
    [m.uid,m.idSiswa,m.id].filter(Boolean).forEach(v=>byUid.set(String(v),item));
    if(m.nomorAbsen!==undefined&&m.nomorAbsen!==null)byNumber.set(String(m.nomorAbsen),item);
  });
  rows.forEach(r=>{
    const st=attendanceValue(r);
    if(counts[st]!==undefined)counts[st]++;
    const uid=r.uidSiswa??r.idSiswa??r.siswaUid??r.uid??r.studentUid??r.studentId;
    const no=r.nomorAbsen??r.noAbsen;
    const item=(uid!==undefined?byUid.get(String(uid)):null)||(no!==undefined?byNumber.get(String(no)):null);
    if(item&&counts[st]!==undefined)item[st]++;
  });
  const cards=Object.entries(counts).map(([k,v])=>'<div class="stat"><span>'+k+'</span><strong>'+v+'</strong></div>').join("");
  const ordered=[...new Set(byUid.values())].sort((a,b)=>Number(a.nomor||0)-Number(b.nomor||0));
  const body=ordered.map(m=>'<tr><td>'+esc(m.nomor)+'</td><td>'+esc(m.nama)+'</td><td>'+m.Hadir+'</td><td>'+m.Sakit+'</td><td>'+m.Izin+'</td><td>'+m.Alpa+'</td></tr>').join("");
  const rowsHtml=rows.map(r=>{
    const uid=r.uidSiswa??r.idSiswa??r.siswaUid??r.uid??r.studentUid??r.studentId;
    const no=r.nomorAbsen??r.noAbsen;
    const member=(uid!==undefined?byUid.get(String(uid)):null)||(no!==undefined?byNumber.get(String(no)):null);
    const name=r.namaSiswa??r.studentName??r.namaLengkap??member?.nama??"Siswa";
    return '<tr><td>'+esc(name)+'</td><td>'+esc(dateText(r.tanggal??r.date??r.dibuatPada))+'</td><td>'+esc(attendanceValue(r))+'</td></tr>';
  }).join("");
  $("content").innerHTML='<div class="stats">'+cards+'</div><h3>Rekap per siswa</h3><div class="table-wrap"><table><thead><tr><th>No.</th><th>Nama Siswa</th><th>Hadir</th><th>Sakit</th><th>Izin</th><th>Alpa</th></tr></thead><tbody>'+(body||'<tr><td colspan="6">Data anggota belum tersedia atau belum dapat dipasangkan.</td></tr>')+'</tbody></table></div><h3>Catatan terbaru</h3><div class="table-wrap"><table><thead><tr><th>Nama Siswa</th><th>Tanggal</th><th>Status</th></tr></thead><tbody>'+(rowsHtml||'<tr><td colspan="3">Belum ada catatan absensi.</td></tr>')+'</tbody></table></div><p class="hint">Jumlah dihitung dari '+rows.length+' dokumen absensi Firestore. Halaman ini hanya membaca data; hak tulis absensi tetap mengikuti Firestore Rules.</p>';
}
function renderDataAbsensi(rows,members){
 const today=localDateKey();
 const from=new Date();from.setDate(1);
 const toInput=(d)=>{const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,"0"),day=String(d.getDate()).padStart(2,"0");return y+"-"+m+"-"+day;};
 const startDefault=toInput(from),endDefault=today;
 const statusOf=r=>attendanceValue(r);
 const memberByUid=new Map(),memberByNumber=new Map();
 members.forEach(m=>{
  const item={name:m.namaLengkap||m.namaSiswa||"Siswa",number:m.nomorAbsen??"—"};
  [m.uid,m.idSiswa,m.id].filter(Boolean).forEach(v=>memberByUid.set(String(v),item));
  if(m.nomorAbsen!==undefined&&m.nomorAbsen!==null)memberByNumber.set(String(m.nomorAbsen),item);
 });
 const source=rows.filter(r=>!r.canceledAt&&!r.dibatalkanPada);
 $("content").innerHTML=
  '<div class="stats" id="attendanceSummary"><div class="stat"><span>Total Catatan</span><strong>0</strong></div><div class="stat"><span>Hadir</span><strong>0</strong></div><div class="stat"><span>Sakit</span><strong>0</strong></div><div class="stat"><span>Izin</span><strong>0</strong></div><div class="stat"><span>Alpa</span><strong>0</strong></div></div>'+
  '<div class="toolbar" style="display:flex;gap:9px;flex-wrap:wrap;align-items:center;margin:14px 0;padding:12px;background:#fff;border:1px solid var(--border);border-radius:11px">'+
  '<label class="hint">Dari <input id="dataAbsStart" type="date" value="'+startDefault+'"></label>'+
  '<label class="hint">Sampai <input id="dataAbsEnd" type="date" value="'+endDefault+'"></label>'+
  '<select id="dataAbsStatus" aria-label="Filter status"><option value="semua">Semua status</option><option>Hadir</option><option>Sakit</option><option>Izin</option><option>Alpa</option></select>'+
  '<input id="dataAbsSearch" type="search" placeholder="Cari nama siswa atau nomor absen" aria-label="Cari siswa" style="flex:1;min-width:150px">'+
  '<button class="btn" type="button" id="dataAbsRefresh">Muat ulang</button></div>'+
  '<div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>No. Absen</th><th>Nama Siswa</th><th>Status</th><th>Keterangan</th><th>Dicatat Oleh</th></tr></thead><tbody id="dataAbsRows"><tr><td colspan="6">Memuat data...</td></tr></tbody></table></div>'+
  '<p class="hint" id="dataAbsMeta" style="margin-top:10px">Sumber: dokumen absensi kelas pada Firestore. Halaman ini hanya baca.</p>';
 const render=()=>{
  const start=$("dataAbsStart").value,end=$("dataAbsEnd").value,status=$("dataAbsStatus").value,q=$("dataAbsSearch").value.trim().toLocaleLowerCase("id");
  const body=$("dataAbsRows");
  if(start&&end&&start>end){body.innerHTML='<tr><td colspan="6">Tanggal mulai tidak boleh melewati tanggal akhir.</td></tr>';return;}
  const filtered=source.filter(r=>{
   const date=String(r.tanggal||"");
   const uid=r.uidSiswa??r.idSiswa??r.siswaUid??r.uid??r.studentUid??r.studentId;
   const no=r.nomorAbsen??r.noAbsen;
   const member=(uid!==undefined?memberByUid.get(String(uid)):null)||(no!==undefined?memberByNumber.get(String(no)):null);
   const name=r.namaSiswa??r.studentName??r.namaLengkap??member?.name??"Siswa";
   return (!start||date>=start)&&(!end||date<=end)&&(status==="semua"||statusOf(r)===status)&&(!q||(String(name).toLocaleLowerCase("id").includes(q)||String(no??member?.number??"").includes(q)));
  }).sort((a,b)=>String(b.tanggal||"").localeCompare(String(a.tanggal||""))||String(a.namaSiswa||"").localeCompare(String(b.namaSiswa||""),"id"));
  const counts={Hadir:0,Sakit:0,Izin:0,Alpa:0};
  filtered.forEach(r=>{const st=statusOf(r);if(counts[st]!==undefined)counts[st]++;});
  $("attendanceSummary").innerHTML='<div class="stat"><span>Total Catatan</span><strong>'+filtered.length+'</strong></div>'+Object.entries(counts).map(([k,v])=>'<div class="stat"><span>'+k+'</span><strong>'+v+'</strong></div>').join("");
  body.innerHTML=filtered.length?filtered.map(r=>{
   const uid=r.uidSiswa??r.idSiswa??r.siswaUid??r.uid??r.studentUid??r.studentId;
   const no=r.nomorAbsen??r.noAbsen;
   const member=(uid!==undefined?memberByUid.get(String(uid)):null)||(no!==undefined?memberByNumber.get(String(no)):null);
   return '<tr><td>'+esc(r.tanggal||"—")+'</td><td>'+esc(no??member?.number??"—")+'</td><td>'+esc(r.namaSiswa??r.studentName??r.namaLengkap??member?.name??"Siswa")+'</td><td>'+esc(statusOf(r))+'</td><td>'+esc(r.alasan??r.keterangan??r.catatan??"—")+'</td><td>'+esc(r.namaGuru??r.diambilOleh??"—")+'</td></tr>';
  }).join(""):'<tr><td colspan="6" style="text-align:center">Tidak ada catatan absensi yang cocok dengan filter.</td></tr>';
  $("dataAbsMeta").textContent="Menampilkan "+filtered.length+" dari "+source.length+" dokumen absensi kelas. Data hanya dibaca dari Firestore.";
 };
 ["dataAbsStart","dataAbsEnd","dataAbsStatus","dataAbsSearch"].forEach(id=>$(id).addEventListener(id==="dataAbsSearch"?"input":"change",render));
 $("dataAbsRefresh").addEventListener("click",async()=>{
  $("dataAbsRows").innerHTML='<tr><td colspan="6">Memuat ulang...</td></tr>';
  try{const fresh=await getClassRows("absensi");source.splice(0,source.length,...fresh.filter(r=>!r.canceledAt&&!r.dibatalkanPada));render();message("Data absensi berhasil dimuat ulang.");}
  catch(e){$("dataAbsRows").innerHTML='<tr><td colspan="6">Gagal memuat: '+esc(e.code||e.message)+'</td></tr>';message("Gagal memuat ulang data absensi.",true);}
 });
 render();
}
function renderRiwayat(rows,members){
  const byUid=new Map(),byNumber=new Map();
  members.forEach(m=>{
    const item={nama:m.namaLengkap||m.namaSiswa||"Siswa"};
    [m.uid,m.idSiswa,m.id].filter(Boolean).forEach(v=>byUid.set(String(v),item));
    if(m.nomorAbsen!==undefined&&m.nomorAbsen!==null)byNumber.set(String(m.nomorAbsen),item);
  });
  rows.sort((a,b)=>(asDate(b.tanggal??b.date??b.dibuatPada)?.getTime()||0)-(asDate(a.tanggal??a.date??a.dibuatPada)?.getTime()||0));
  const body=rows.map(r=>{
    const uid=r.uidSiswa??r.idSiswa??r.siswaUid??r.uid??r.studentUid??r.studentId;
    const no=r.nomorAbsen??r.noAbsen;
    const member=(uid!==undefined?byUid.get(String(uid)):null)||(no!==undefined?byNumber.get(String(no)):null);
    return '<tr><td>'+esc(r.namaSiswa??r.studentName??r.namaLengkap??member?.nama??"Siswa")+'</td><td>'+esc(dateText(r.tanggal??r.date??r.dibuatPada))+'</td><td>'+esc(attendanceValue(r))+'</td><td>'+esc(r.alasan??r.keterangan??r.catatan??"—")+'</td></tr>';
  }).join("");
  $("content").innerHTML='<div class="table-wrap"><table><thead><tr><th>Siswa</th><th>Tanggal</th><th>Status</th><th>Keterangan</th></tr></thead><tbody>'+(body||'<tr><td colspan="4">Belum ada riwayat kehadiran.</td></tr>')+'</tbody></table></div><p class="hint">Sumber: '+rows.length+' dokumen Firestore pada koleksi absensi.</p>';
}

function localInputDate(date=new Date()){
 const d=new Date(date.getTime()-date.getTimezoneOffset()*60000);
 return d.toISOString().slice(0,16);
}
async function renderStandaloneFeature(){
 const c=activeClass();
 if(pageUsesSubject&&!state.subjectId){renderEmpty("Pilih mata pelajaran aktif pada pemilih kelas sebelum membuat atau mengelola konten.");return;}
 if(!c){renderEmpty("Belum ada kelas yang ditugaskan kepada akun ini.");return;}
 const configs={
  materi:{title:"Materi Pembelajaran",desc:"Tambah dan kelola materi kelas. File tetap diunggah melalui Google Drive.",collection:"materi",
   form:'<div class="field"><label>Judul materi</label><input id="fTitle" required maxlength="160"></div><div class="field"><label>Deskripsi</label><textarea id="fDesc"></textarea></div><div class="field"><label>Google Drive</label><a class="btn" href="https://drive.google.com/drive/my-drive" target="_blank" rel="noopener noreferrer">Buka Google Drive</a><label>Link file Google Drive / Docs</label><input id="fLink" type="url" required placeholder="https://drive.google.com/..."></div><div class="field"><label>Jenis file</label><select id="fType"><option>Dokumen</option><option>PDF</option><option>Video</option><option>Presentasi</option><option>Lainnya</option></select></div>',
   save:async v=>addDoc(collection(db,"materi"),{idKelas:state.classId,idMataPelajaran:state.subjectId,judulMateri:v.title,deskripsi:v.desc,statusMateri:"aktif",namaFile:v.title,jenisFile:v.type,mimeType:"",ukuranFile:0,fileMateri:v.link,driveFileId:"",driveFolderId:"",thumbnailMateri:"",diunggahOleh:state.user.uid,pengunggahUid:state.user.uid,pengunggahEmail:state.user.email||"",namaGuru:state.profile.namaLengkap||state.user.displayName||"Guru",dibuatPada:serverTimestamp()})},
  tugas:{title:"Pengelolaan Tugas",desc:"Buat tugas, atur tenggat, dan bagikan file atau folder pengumpulan.",collection:"tugas",
   form:'<div class="field"><label>Judul tugas</label><input id="fTitle" required maxlength="160"></div><div class="field"><label>Instruksi tugas</label><textarea id="fDesc" required></textarea></div><div class="field"><label>Batas pengumpulan</label><input id="fDeadline" type="datetime-local" required></div><div class="field"><label>Google Drive</label><a class="btn" href="https://drive.google.com/drive/my-drive" target="_blank" rel="noopener noreferrer">Buka Google Drive</a><label>Link file tugas (opsional)</label><input id="fLink" type="url" placeholder="https://drive.google.com/..."></div><div class="field"><label>Nama folder pengumpulan (opsional)</label><input id="fFolderTitle" maxlength="160"></div><div class="field"><label>Deskripsi folder (opsional)</label><textarea id="fFolderDesc"></textarea></div><div class="field"><label>Link folder Google Drive (opsional)</label><input id="fFolderLink" type="url" placeholder="https://drive.google.com/..."></div>',
   save:async v=>addDoc(collection(db,"tugas"),{idKelas:state.classId,idMataPelajaran:state.subjectId,judulTugas:v.title,deskripsiTugas:v.desc,batasPengumpulan:new Date(v.deadline),fileTugas:v.link,judulPengumpulan:v.folderTitle||v.title,deskripsiPengumpulan:v.folderDesc,linkFolderPengumpulan:v.folderLink,statusTugas:"aktif",dibuatOleh:state.user.uid,namaGuru:state.profile.namaLengkap||state.user.displayName||"Guru",dibuatPada:serverTimestamp()})},
  pengumpulan:{title:"Folder Pengumpulan Tugas",desc:"Simpan tautan folder Google Drive agar dapat dibuka siswa kelas.",collection:"pengumpulanTugas",
   form:'<div class="field"><label>Nama folder</label><input id="fTitle" required maxlength="160"></div><div class="field"><label>Keterangan</label><textarea id="fDesc"></textarea></div><div class="field"><label>Google Drive</label><a class="btn" href="https://drive.google.com/drive/my-drive" target="_blank" rel="noopener noreferrer">Buka Google Drive</a><label>Link folder Google Drive</label><input id="fLink" type="url" required placeholder="https://drive.google.com/..."></div>',
   save:async v=>addDoc(collection(db,"pengumpulanTugas"),{idKelas:state.classId,idMataPelajaran:state.subjectId,namaKelas:c.namaKelas||"",judulFolder:v.title,deskripsiFolder:v.desc,linkFolder:v.link,dibuatOleh:state.user.uid,namaGuru:state.profile.namaLengkap||state.user.displayName||"Guru",dibuatPada:serverTimestamp()})},
  jadwal:{title:"Jadwal Pelajaran",desc:"Tambah jadwal pelajaran untuk kelas yang diampu.",collection:"jadwalPelajaran",
   form:'<div class="field"><label>Hari</label><select id="fDay" required><option value="">Pilih hari</option><option>Senin</option><option>Selasa</option><option>Rabu</option><option>Kamis</option><option>Jumat</option><option>Sabtu</option></select></div><div class="field"><label>Mata pelajaran</label><input id="fTitle" required></div><div class="field"><label>Jam mulai</label><input id="fStart" type="time" required></div><div class="field"><label>Jam selesai</label><input id="fEnd" type="time" required></div><div class="field"><label>Ruang kelas</label><input id="fRoom" value="'+esc(c.namaKelas||"")+'"></div>',
   save:async v=>addDoc(collection(db,"jadwalPelajaran"),{idKelas:state.classId,idMataPelajaran:state.subjectId,Hari:v.day,namaMataPelajaran:v.title,jamMulai:v.start,jamSelesai:v.end,ruangKelas:v.room||c.namaKelas,statusJadwal:"aktif",dibuatOleh:state.user.uid,dibuatPada:serverTimestamp()})},
  pengumuman:{title:"Pengumuman Kelas",desc:"Buat pengumuman dengan jadwal tayang, waktu kedaluwarsa, dan lampiran Drive opsional.",collection:"pengumuman",
   form:'<div class="field"><label>Judul pengumuman</label><input id="fTitle" required maxlength="160"></div><div class="field"><label>Isi pengumuman</label><textarea id="fDesc" required></textarea></div><div class="field"><label>Jenis</label><select id="fType"><option>Informasi</option><option>Penting</option><option>Pengingat</option></select></div><div class="field"><label>Mulai ditampilkan</label><input id="fStart" type="datetime-local" value="'+localInputDate()+'" required></div><div class="field"><label>Sembunyikan setelah (opsional)</label><input id="fEnd" type="datetime-local"></div><div class="field"><label>Google Drive</label><a class="btn" href="https://drive.google.com/drive/my-drive" target="_blank" rel="noopener noreferrer">Buka Google Drive</a><label>Link file Drive (opsional)</label><input id="fLink" type="url" placeholder="https://drive.google.com/..."></div>',
   save:async v=>{const start=new Date(v.start),end=v.end?new Date(v.end):null;if(end&&end<=start)throw new Error("Waktu kedaluwarsa harus setelah waktu tayang.");return addDoc(collection(db,"pengumuman"),{idKelas:state.classId,idMataPelajaran:state.subjectId,Judul_pengumuman:v.title,judulPengumuman:v.title,isiPengumuman:v.desc,linkDrivePengumuman:v.link,statusPengumuman:v.type,sasaranPengumuman:"Kelas",waktuPublikasi:Timestamp.fromDate(start),waktuHapus:end?Timestamp.fromDate(end):null,dibuatOleh:state.profile.namaLengkap||state.user.uid,dibuatOlehUid:state.user.uid,dibuatPada:serverTimestamp()})}}
 };
    if(page==="anggota"){
  $("content").innerHTML='<div class="section-intro"><h3>Anggota Kelas</h3><p>Daftar anggota aktif kelas '+esc(c.namaKelas||c.id)+'. Pilih nama untuk melihat profil dan kontak yang dibagikan.</p></div><div class="toolbar"><div class="search-wrap"><i class="fa-solid fa-magnifying-glass"></i><input id="memberSearch" type="search" placeholder="Cari nama atau nomor absen..." aria-label="Cari anggota kelas"></div><span id="memberCount" class="hint"></span></div><div id="memberResults" class="record-list">Memuat anggota...</div>';
  try{
   const members=(await getClassMembers()).filter(m=>String(m.statusKeanggotaan||"aktif").trim().toLowerCase()==="aktif");
   const host=$("memberResults");
   const statusLabel=v=>{const s=String(v||"aktif").trim().toLowerCase();return s==="nonaktif_permanen"?"Nonaktif permanen":s==="nonaktif_sementara"?"Nonaktif sementara":"Aktif";};
   const safeLink=(v,kind)=>{const value=String(v||"").trim();if(!value)return "";return kind==="email"?'<a href="mailto:'+esc(value)+'">'+esc(value)+'</a>':'<a href="'+esc(whatsappUrl(value))+'" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-whatsapp"></i> '+esc(value)+' · Chat WhatsApp</a>';};
   const draw=()=>{
    const q=$("memberSearch").value.trim().toLocaleLowerCase("id");
    const found=members.filter(m=>(String(m.namaLengkap||"")+" "+String(m.nomorAbsen??"")).toLocaleLowerCase("id").includes(q));
    $("memberCount").textContent=found.length+" dari "+members.length+" anggota";
    host.innerHTML=found.length?found.map((m,i)=>'<article class="item member-profile-row"><div class="member-profile-avatar">'+(validHttps(m.fotoProfil)?'<img src="'+esc(m.fotoProfil)+'" alt="" loading="lazy">':'<i class="fa-solid fa-user"></i>')+'</div><div class="item-content"><strong>'+esc(m.namaLengkap||"Siswa")+'</strong><p>Nomor absen '+esc(m.nomorAbsen??"—")+' · '+esc(m.namaKelas||c.namaKelas||c.id)+'</p><small class="member-profile-status">'+esc(statusLabel(m.statusKeanggotaan))+'</small></div><button class="btn member-view-button" type="button" data-member-view="'+i+'">Lihat Profil</button></article>').join(""):'<div class="empty">Tidak ada anggota yang cocok.</div>';
    host.querySelectorAll("[data-member-view]").forEach(button=>button.addEventListener("click",()=>{
     const m=found[Number(button.dataset.memberView)];if(!m)return;
     const email=String(m.email||"").trim(),phone=String(m.nomorTelepon||"").trim();
     host.innerHTML='<button type="button" class="btn outline" id="backMemberList"><i class="fa-solid fa-arrow-left"></i> Kembali ke Anggota</button><article class="member-profile-detail"><div class="member-profile-heading"><div class="member-profile-photo">'+(validHttps(m.fotoProfil)?'<img src="'+esc(m.fotoProfil)+'" alt="Foto profil">':'<i class="fa-solid fa-user"></i>')+'</div><h3>'+esc(m.namaLengkap||"Siswa")+'</h3><span class="member-profile-status">'+esc(statusLabel(m.statusKeanggotaan))+'</span></div><div class="member-profile-fields"><div class="member-profile-field"><span>Nama Lengkap</span><strong>'+esc(m.namaLengkap||"Belum tersedia")+'</strong></div><div class="member-profile-field"><span>Gmail</span><strong>'+(email?safeLink(email,"email"):"Belum diisi")+'</strong></div><div class="member-profile-field"><span>Nomor Telepon</span><strong>'+(phone?safeLink(phone,"phone"):"Belum diisi")+'</strong></div><div class="member-profile-field"><span>Nomor Absen</span><strong>'+esc(m.nomorAbsen??"—")+'</strong></div><div class="member-profile-field"><span>Kelas</span><strong>'+esc(m.namaKelas||c.namaKelas||c.id)+'</strong></div><div class="member-profile-field"><span>Status Keanggotaan</span><strong>'+esc(statusLabel(m.statusKeanggotaan))+'</strong></div></div></article>';
     $("backMemberList").addEventListener("click",draw);
    }));
   };
   draw();$("memberSearch").addEventListener("input",draw);message("Data anggota dan profil berhasil dimuat.");
  }catch(e){$("memberResults").innerHTML='<div class="empty">Gagal memuat anggota: '+esc(e.code||e.message)+'</div>';message("Gagal memuat anggota kelas.",true);}
  return;
 }

 const cfg=configs[page];if(!cfg){renderEmpty("Halaman tidak tersedia.");return;}
 $("content").innerHTML='<div class="section-intro"><h3>'+cfg.title+'</h3><p>'+cfg.desc+' Kelas: <strong>'+esc(c.namaKelas||c.id)+'</strong></p></div><form id="featureForm" class="form-grid">'+cfg.form+'<div class="field full"><button class="btn" id="featureSave" type="submit">Simpan</button></div></form><div class="section-intro" style="margin-top:24px"><h3>Data tersimpan</h3></div><div id="featureRows" class="record-list">Memuat data dari Firestore...</div>';
 const list=async()=>{const rows=await getClassRows(cfg.collection);rows.sort((a,b)=>(asDate(b.dibuatPada)?.getTime()||0)-(asDate(a.dibuatPada)?.getTime()||0));$("featureRows").innerHTML=rows.length?rows.map(r=>{
  const title=r.judulMateri||r.judulTugas||r.judulFolder||r.namaMataPelajaran||r.Judul_pengumuman||r.judulPengumuman||"Data";
  const desc=r.deskripsi||r.deskripsiTugas||r.deskripsiFolder||r.isiPengumuman||"";
  const link=r.fileMateri||r.fileTugas||r.linkFolder||r.linkFolderPengumpulan||r.linkDrivePengumuman||"";
  const meta=page==="jadwal"?(r.Hari||"")+" · "+(r.jamMulai||"")+"–"+(r.jamSelesai||""):page==="tugas"?"Batas: "+dateText(r.batasPengumpulan):page==="pengumuman"?(r.statusPengumuman||"Informasi")+" · "+(r.waktuPublikasi?"Tayang: "+dateText(r.waktuPublikasi):"")+(r.waktuHapus?" · Sembunyi: "+dateText(r.waktuHapus):""):dateText(r.dibuatPada);
  // Rules membatasi Guru menghapus materi hanya miliknya sendiri.
  const canDelete=page!=="materi"||manager()||r.diunggahOleh===state.user.uid||r.pengunggahUid===state.user.uid;
  return '<article class="item"><div class="item-content"><strong>'+esc(title)+'</strong><p>'+esc(desc)+'</p><small>'+esc(meta)+'</small>'+(validHttps(link)?'<p><a href="'+esc(link)+'" target="_blank" rel="noopener noreferrer">Buka tautan</a></p>':"")+'</div><details class="record-menu"><summary aria-label="Menu tindakan"><i class="fa-solid fa-ellipsis-vertical"></i></summary><div>'+(validHttps(link)?'<button type="button" data-row-action="open" data-link="'+esc(link)+'">Buka tautan</button><button type="button" data-row-action="copy" data-link="'+esc(link)+'">Salin tautan</button>':"")+(canDelete?'<button type="button" class="danger" data-row-action="delete" data-id="'+esc(r.id)+'">'+(page==="jadwal"?"Hapus jadwal":"Hapus dari daftar")+'</button>':"")+'</div></details></article>';
 }).join(""):'<div class="empty">Belum ada data untuk kelas ini.</div>';};
 try{await list();message("Data berhasil dimuat dari Firestore.");}catch(e){$("featureRows").textContent="Gagal memuat: "+(e.code||e.message);message("Gagal membaca Firestore.",true);}
 $("featureForm").addEventListener("submit",async e=>{e.preventDefault();const b=$("featureSave");b.disabled=true;const v={};for(const id of ["Title","Desc","Link","Type","Day","Start","End","Room","Deadline","FolderTitle","FolderDesc","FolderLink"]) {const el=$("f"+id);if(el)v[id.charAt(0).toLowerCase()+id.slice(1)]=el.value.trim();}
  if(v.link&&!validHttps(v.link)){message("Tautan harus menggunakan HTTPS.",true);b.disabled=false;return;}
  if(v.folderLink&&!validHttps(v.folderLink)){message("Link folder harus HTTPS.",true);b.disabled=false;return;}
  if(page==="jadwal"&&v.end<=v.start){message("Jam selesai harus setelah jam mulai.",true);b.disabled=false;return;}
  try{
   await cfg.save(v);
   const activityNames={materi:["materi_dibuat","Membuat materi"],tugas:["tugas_dibuat","Membuat tugas"],pengumpulan:["folder_pengumpulan_dibuat","Membuat folder pengumpulan"],jadwal:["jadwal_dibuat","Membuat jadwal pelajaran"],pengumuman:["pengumuman_dibuat","Membuat pengumuman"]};
   const [activityType,activityLabel]=activityNames[page]||["data_dibuat","Membuat data kelas"];
   await logGuruActivity(activityType,activityLabel,v.title||v.folderTitle||"—",v.desc||"");
   message("Data berhasil disimpan.");
   $("featureForm").reset();if(page==="pengumuman")$("fStart").value=localInputDate();await list();}
  catch(err){console.error(err);message("Gagal menyimpan: "+(err.code||err.message),true);}finally{b.disabled=false;}
 });
 $("featureRows").onclick=async e=>{
  const b=e.target.closest("[data-row-action]");if(!b)return;
  const menu=b.closest("details.record-menu");if(menu)menu.open=false;
  const url=b.dataset.link||"";
  if(b.dataset.rowAction==="open"){if(validHttps(url))window.open(url,"_blank","noopener,noreferrer");return;}
  if(b.dataset.rowAction==="copy"){try{await navigator.clipboard.writeText(url);message("Tautan berhasil disalin.");}catch{message("Gagal menyalin tautan. Salin melalui tautan yang dibuka.",true);}return;}
  if(b.dataset.rowAction==="delete"){
   if(!b.dataset.id||!confirm(page==="jadwal"?"Hapus jadwal pelajaran ini dari Firestore?":"Hapus catatan dan tautannya dari Firestore? File asli di Google Drive tidak akan dihapus."))return;
   b.disabled=true;
   try{const ref=doc(db,cfg.collection,b.dataset.id),snap=await getDoc(ref);if(!snap.exists()||snap.data().idKelas!==state.classId)throw new Error("Data tidak ditemukan pada kelas yang dipilih.");await deleteDoc(ref);
   await logGuruActivity("data_dihapus","Menghapus "+(page==="jadwal"?"jadwal pelajaran":page==="materi"?"materi":page==="tugas"?"tugas":page==="pengumpulan"?"folder pengumpulan":"pengumuman"),snap.data().judulMateri||snap.data().judulTugas||snap.data().judulFolder||snap.data().Judul_pengumuman||snap.data().judulPengumuman||"Data kelas");
   message(page==="jadwal"?"Jadwal berhasil dihapus dari Firestore.":"Catatan berhasil dihapus dari Firestore. File Google Drive tetap ada.");
   await list();}
   catch(err){message("Gagal menghapus: "+(err.code||err.message),true);b.disabled=false;}
  }
 };
}

async function render(){
 const c=activeClass();
 if(page==="profil"){await renderProfile();return;}
 if(!c){renderEmpty("Belum ada kelas yang ditugaskan kepada akun ini.");return;}
 $("className").textContent=c.namaKelas||c.id;
 if(["anggota","materi","pengumuman","pengumpulan","tugas","jadwal"].includes(page)){
  await renderStandaloneFeature();
  return;
 }
 try{
  const [rows,members,requests]=await Promise.all([
   getClassRows("absensi"),
   getClassMembers(page==="absensi"),
   page==="absensi"?getDocs(query(collection(db,"permohonanIzin"),where("idKelas","==",state.classId))).then(x=>x.docs.map(d=>({id:d.id,...d.data()}))):Promise.resolve([])
  ]);
  if(page==="absensi"){renderTakeAttendance(members,rows,requests);state.attendanceRows=rows;}
  else if(page==="dataAbsensi") renderDataAbsensi(rows,members);
  else renderRiwayat(rows,members);
  message("Data berhasil dimuat dari Firestore.");
 }catch(e){
  console.error(e);message("Gagal membaca data: "+(e.code||e.message),true);
  renderEmpty("Periksa izin Firestore untuk koleksi yang digunakan dan pastikan kelas sudah ditugaskan.");
 }
}
async function renderProfile(){
  const p=state.profile||{},u=state.user;
  let mataPelajaran=[];
  try{
    const snap=await getDocs(query(
      collection(db,"sekolah","utama","mataPelajaran"),
      where("guruUid","==",u.uid)
    ));
    mataPelajaran=snap.docs.map(d=>({id:d.id,...d.data()}))
      .sort((a,b)=>(a.dibuatPada?.toMillis?.()||0)-(b.dibuatPada?.toMillis?.()||0));
  }catch(error){
    console.error("Gagal memuat mataPelajaran pada profil Guru:",error);
  }
  const ownedClasses=state.classes.filter(c=>c.guruPengampu===u.uid||c.dibuatOleh===u.uid);
  const fields=[
    ["Email",u.email||"—"],["UID akun",u.uid||"—"],
    ["Peran",(Array.isArray(p.peran)?p.peran:[]).join(", ")||"—"],
    ["Status akun",p.statusAkun||p["Status akun "]||"—"],
    ["Jumlah mata pelajaran",String(mataPelajaran.length)],
    ["Jumlah ruang kelas",String(ownedClasses.length)]
  ];
  const mataPelajaranHtml=mataPelajaran.length?mataPelajaran.map(j=>{
    const linked=ownedClasses.filter(c=>(Array.isArray(c.mataPelajaranIds)&&c.mataPelajaranIds.includes(j.id))||c.idMataPelajaran===j.id).sort((a,b)=>(a.dibuatPada?.toMillis?.()||0)-(b.dibuatPada?.toMillis?.()||0));
    const dibuat=j.dibuatPada?.toDate?j.dibuatPada.toDate().toLocaleDateString("id-ID"):"Waktu belum tersedia";
    const visible=j.tampilUntukSiswa!==false;
    return '<article class="item subject-profile-item" data-subject-id="'+esc(j.id)+'" style="position:relative;margin-bottom:10px"><div class="item-content"><strong>'+esc(j.namaMataPelajaran||"Tanpa nama")+'</strong><p>'+esc(j.deskripsi||"Tidak ada deskripsi")+'</p><small>Dibuat: '+esc(dibuat)+'</small><div style="margin-top:7px"><span data-subject-visibility style="font-size:10px;color:'+(visible?'#16865b':'#687386')+'">'+(visible?'Ditampilkan ke siswa':'Disembunyikan dari siswa')+'</span></div><div style="margin-top:9px;font-size:11px;color:var(--muted)"><strong>Digunakan pada kelas:</strong>'+(linked.length?'<div style="display:grid;gap:4px;margin-top:5px">'+linked.map((c,i)=>'<div>'+(i+1)+'. '+esc(c.namaKelas||c.id)+'</div>').join("")+'</div>':'<div>Belum digunakan di kelas</div>')+'</div></div><div class="subject-menu"><button type="button" class="subject-menu-toggle" data-subject-menu-toggle aria-label="Tindakan mata pelajaran" title="Tindakan mata pelajaran"><i class="fa-solid fa-ellipsis-vertical"></i></button></div></article>';
  }).join(""):'<div class="empty">Belum ada mata pelajaran. Tambahkan melalui formulir di bawah.</div>';
  const legacy=ownedClasses.filter(c=>!(Array.isArray(c.mataPelajaranIds)&&c.mataPelajaranIds.length)&&!c.idMataPelajaran);
  $("content").innerHTML=
    '<section class="profile-edit-card"><div class="profile-edit-heading"><strong>Edit Informasi Profil</strong><p>Ubah nama, nomor telepon, dan alamat. Data peran, status, email, serta kelas tetap dilindungi.</p></div>'+
    '<form id="teacherProfileForm" class="profile-edit-form">'+
    '<label style="display:grid;gap:6px;font-size:11px;font-weight:700">Nama lengkap<input id="teacherEditName" required maxlength="100" autocomplete="name" value="'+esc(p.namaLengkap||p["Nama lengkap "]||u.displayName||"")+'" style="width:100%;padding:11px;border:1px solid var(--border);border-radius:8px;font:inherit;color:var(--text)"></label>'+
    '<label style="display:grid;gap:6px;font-size:11px;font-weight:700">Nomor telepon<input id="teacherEditPhone" type="tel" maxlength="25" autocomplete="tel" value="'+esc(p.nomorTelepon||"")+'" placeholder="Opsional" style="width:100%;padding:11px;border:1px solid var(--border);border-radius:8px;font:inherit;color:var(--text)"></label>'+
    '<label style="display:grid;gap:6px;font-size:11px;font-weight:700">Alamat<textarea id="teacherEditAddress" rows="3" maxlength="250" autocomplete="street-address" placeholder="Opsional" style="width:100%;padding:11px;border:1px solid var(--border);border-radius:8px;font:inherit;color:var(--text)">'+esc(p.alamat||"")+'</textarea></label>'+
    '<label style="display:grid;gap:6px;font-size:11px;font-weight:700">NIP / NUPTK (opsional)<input id="teacherEditNip" maxlength="40" value="'+esc(p.nipNuptk||"")+'" placeholder="Masukkan jika ada" style="width:100%;padding:11px;border:1px solid var(--border);border-radius:8px;font:inherit;color:var(--text)"></label>'+
    '<label style="display:grid;gap:6px;font-size:11px;font-weight:700">Pendidikan terakhir<input id="teacherEditEducation" maxlength="100" value="'+esc(p.pendidikanTerakhir||"")+'" placeholder="Contoh: S1 Pendidikan" style="width:100%;padding:11px;border:1px solid var(--border);border-radius:8px;font:inherit;color:var(--text)"></label>'+
    '<label style="display:grid;gap:6px;font-size:11px;font-weight:700">Bidang keahlian<input id="teacherEditExpertise" maxlength="150" value="'+esc(p.bidangKeahlian||"")+'" placeholder="Contoh: Jaringan komputer" style="width:100%;padding:11px;border:1px solid var(--border);border-radius:8px;font:inherit;color:var(--text)"></label>'+
    '<label style="display:grid;gap:6px;font-size:11px;font-weight:700">Deskripsi singkat<textarea id="teacherEditBio" rows="3" maxlength="400" placeholder="Perkenalan singkat untuk siswa">'+esc(p.deskripsiGuru||"")+'</textarea></label>'+
    '<div class="profile-public-sharing"><strong>Informasi yang dapat dilihat siswa</strong><p>Setiap informasi hanya dibagikan jika Guru mengaktifkan pilihannya. Alamat dan UID akun tetap privat.</p>'+
    '<label><input type="checkbox" id="teacherSharePhone" '+(p.tampilkanNomorTelepon===true?'checked':'')+'> Tampilkan nomor telepon sebagai tombol WhatsApp</label>'+
    '<label><input type="checkbox" id="teacherShareEmail" '+(p.tampilkanEmail===true?'checked':'')+'> Tampilkan alamat Email</label>'+
    '<label><input type="checkbox" id="teacherShareIdentity" '+(p.tampilkanIdentitas===true?'checked':'')+'> Tampilkan NIP / NUPTK</label>'+
    '<label><input type="checkbox" id="teacherShareEducation" '+(p.tampilkanPendidikan===true?'checked':'')+'> Tampilkan pendidikan terakhir</label>'+
    '<label><input type="checkbox" id="teacherShareExpertise" '+(p.tampilkanKeahlian===true?'checked':'')+'> Tampilkan bidang keahlian</label>'+
    '<label><input type="checkbox" id="teacherShareBio" '+(p.tampilkanDeskripsi===true?'checked':'')+'> Tampilkan deskripsi singkat</label></div>'+
    '<div class="profile-edit-actions"><button class="btn" id="teacherProfileSave" type="submit" style="display:none"><i class="fa-solid fa-floppy-disk"></i> Simpan Perubahan</button><span id="teacherProfileStatus" class="hint" role="status"></span></div></form></section>'+
    '<div class="profile-grid">'+fields.map(([k,v])=>'<div class="profile-field"><span>'+esc(k)+'</span><strong>'+esc(v)+'</strong></div>').join("")+'</div>'+
    '<section class="profile-edit-card" style="margin-top:16px"><div class="profile-edit-heading"><strong>Mata Pelajaran</strong><p>Kelola mata pelajaran milik akun Guru. Keterangan ditampilkan di atas formulir dan setiap kolom menggunakan lebar penuh. Mata Pelajaran yang masih digunakan ruang kelas tidak dapat dihapus.</p><a class="btn" href="./kelola-mata-pelajaran.html" style="display:inline-flex;align-items:center;gap:7px;margin-top:8px;text-decoration:none"><i class="fa-solid fa-layer-group"></i> Buka Kelola Mata Pelajaran</a></div><div id="teacherMataPelajaranList" style="width:100%;min-width:0;margin-top:12px">'+mataPelajaranHtml+'</div>'+ 
    '<section class="subject-form-accordion" style="margin-top:18px"><button type="button" class="subject-form-accordion-toggle" id="teacherSubjectFormToggle" aria-expanded="false" aria-controls="teacherSubjectFormPanel"><span class="subject-form-accordion-copy"><strong id="teacherMataPelajaranFormTitle">Tambah Mata Pelajaran</strong><small id="teacherSubjectFormHint">Buka formulir untuk menambahkan mata pelajaran baru.</small></span><span class="subject-form-accordion-icon"><i class="fa-solid fa-chevron-down"></i></span></button><div id="teacherSubjectFormPanel" class="subject-form-accordion-panel" hidden><form id="teacherMataPelajaranForm" class="profile-edit-form"><label>Nama mata pelajaran<input id="teacherMataPelajaranName" required minlength="2" maxlength="80" placeholder="Contoh: Matematika"></label><label>Deskripsi (opsional)<textarea id="teacherMataPelajaranDescription" rows="3" maxlength="500" placeholder="Keterangan singkat mata pelajaran"></textarea></label><div class="mataPelajaran-edit-actions" style="display:flex!important;align-items:center;gap:10px;flex-wrap:wrap;width:100%"><button class="btn" id="teacherMataPelajaranSave" type="submit" style="display:inline-flex"><i class="fa-solid fa-plus"></i> Tambah Mata Pelajaran</button><button class="btn" id="teacherMataPelajaranCancel" type="button" style="display:none;background:#eaf0f8;color:#294363">Batal</button><span id="teacherMataPelajaranStatus" class="hint" role="status"></span></div></form></div></section>'+
    (legacy.length?'<p class="hint">Kelas belum memiliki mata pelajaran: '+esc(legacy.map(c=>c.namaKelas||c.id).join(", "))+'. Hubungkan melalui Manajemen Kelas.</p>':'')+'</section>';
  const subjectSection=$("teacherMataPelajaranList")?.closest(".profile-edit-card");
  const profileGrid=$("content").querySelector(".profile-grid");
  if(subjectSection&&profileGrid)profileGrid.before(subjectSection);
  const subjectList=$("teacherMataPelajaranList");
  // Panel tindakan dibuat mengikuti pola modal pada halaman Kelola Mata Pelajaran.
  subjectList.insertAdjacentHTML("beforeend",'<div class="profile-subject-action-overlay" id="profileSubjectActionOverlay" role="dialog" aria-modal="true" aria-labelledby="profileSubjectActionTitle"><section class="profile-subject-action-panel"><header><strong id="profileSubjectActionTitle">Tindakan Mata Pelajaran</strong><button type="button" id="closeProfileSubjectAction" aria-label="Tutup"><i class="fa-solid fa-xmark"></i></button></header><p id="profileSubjectActionDetail"></p><div class="profile-subject-action-buttons"><button type="button" id="profileEditSubjectAction"><i class="fa-solid fa-pen"></i> Edit mata pelajaran</button><button type="button" id="profileHideSubjectAction"><i class="fa-solid fa-eye-slash"></i> Sembunyikan dari siswa</button><button type="button" class="danger" id="profileDeleteSubjectAction"><i class="fa-solid fa-trash"></i> Hapus mata pelajaran</button></div></section></div>');
  let activeProfileSubjectId="";
  const profileSubjectOverlay=$("profileSubjectActionOverlay");
  document.body.appendChild(profileSubjectOverlay);
  const lockProfileSubjectBackground=()=>{
    document.documentElement.classList.add("profile-subject-modal-open");
    document.body.classList.add("profile-subject-modal-open");
  };
  const closeProfileSubjectAction=()=>{
    profileSubjectOverlay.classList.remove("open");
    activeProfileSubjectId="";
    document.documentElement.classList.remove("profile-subject-modal-open");
    document.body.classList.remove("profile-subject-modal-open");
  };
  profileSubjectOverlay.addEventListener("pointerup",event=>{
    const target=event.target instanceof Element?event.target:null;
    if(target && target.closest("#closeProfileSubjectAction")){event.preventDefault();event.stopPropagation();closeProfileSubjectAction();}
  },true);
  profileSubjectOverlay.addEventListener("click",event=>{
    const target=event.target instanceof Element?event.target:null;
    if(target && target.closest("#closeProfileSubjectAction")){event.preventDefault();event.stopPropagation();closeProfileSubjectAction();return;}
    if(event.target===profileSubjectOverlay)closeProfileSubjectAction();
  },true);
  document.addEventListener("keydown",event=>{if(event.key==="Escape"&&profileSubjectOverlay.classList.contains("open"))closeProfileSubjectAction();});
    const closeSubjectMenus=(except=null)=>{
    document.querySelectorAll("#teacherMataPelajaranList .subject-menu-panel:not([hidden])").forEach(panel=>{
      const menu=panel.closest(".subject-menu");
      if(menu===except)return;
      panel.hidden=true;
      menu.querySelector("[data-subject-menu-toggle]")?.setAttribute("aria-expanded","false");
    });
  };
  subjectList.addEventListener("click",event=>{
    const toggle=event.target.closest("[data-subject-menu-toggle]");
    if(!toggle)return;
    event.preventDefault();
    event.stopPropagation();
    const card=toggle.closest("[data-subject-id]");
    const item=mataPelajaran.find(x=>x.id===card?.dataset.subjectId);
    if(!item)return;
    activeProfileSubjectId=item.id;
    $("profileSubjectActionDetail").textContent=(item.namaMataPelajaran||"Mata Pelajaran")+" · "+ownedClasses.filter(c=>(Array.isArray(c.mataPelajaranIds)&&c.mataPelajaranIds.includes(item.id))||c.idMataPelajaran===item.id).length+" kelas";
    $("profileEditSubjectAction").setAttribute("data-edit-mata-pelajaran",item.id);
    $("profileHideSubjectAction").setAttribute("data-hide-mata-pelajaran",item.id);
    $("profileHideSubjectAction").innerHTML=item.tampilUntukSiswa===false?'<i class="fa-solid fa-eye"></i> Tampilkan ke siswa':'<i class="fa-solid fa-eye-slash"></i> Sembunyikan dari siswa';
    $("profileDeleteSubjectAction").setAttribute("data-delete-mata-pelajaran",item.id);
    profileSubjectOverlay.classList.add("open");
    lockProfileSubjectBackground();
    $("closeProfileSubjectAction").focus();
  });
  if(document.documentElement.dataset.teacherSubjectMenuEvents!=="ready"){
    document.documentElement.dataset.teacherSubjectMenuEvents="ready";
    document.addEventListener("click",event=>{
      if(!event.target.closest("#teacherMataPelajaranList .subject-menu"))closeSubjectMenus();
    });
    document.addEventListener("keydown",event=>{
      if(event.key!=="Escape")return;
      const opened=document.querySelector("#teacherMataPelajaranList .subject-menu-panel:not([hidden])");
      if(!opened)return;
      const toggle=opened.closest(".subject-menu")?.querySelector("[data-subject-menu-toggle]");
      closeSubjectMenus();
      toggle?.focus();
    });
  }
  const form=$("teacherProfileForm");
  form.dataset.originalName=$("teacherEditName").value.trim();
  form.dataset.originalPhone=$("teacherEditPhone").value.trim();
  form.dataset.originalAddress=$("teacherEditAddress").value.trim();
  form.dataset.originalSharePhone=String($("teacherSharePhone").checked);
  form.dataset.originalShareEmail=String($("teacherShareEmail").checked);
  form.dataset.originalShareIdentity=String($("teacherShareIdentity").checked);
  form.dataset.originalShareEducation=String($("teacherShareEducation").checked);
  form.dataset.originalShareExpertise=String($("teacherShareExpertise").checked);
  form.dataset.originalShareBio=String($("teacherShareBio").checked);
  form.dataset.originalNip=$("teacherEditNip").value.trim();
  form.dataset.originalEducation=$("teacherEditEducation").value.trim();
  form.dataset.originalExpertise=$("teacherEditExpertise").value.trim();
  form.dataset.originalBio=$("teacherEditBio").value.trim();
  form.addEventListener("input",updateTeacherProfileSaveVisibility);
  form.addEventListener("change",updateTeacherProfileSaveVisibility);
  updateTeacherProfileSaveVisibility();
  form.addEventListener("submit",saveTeacherProfile);

  let editingMataPelajaranId = "";
  const mataPelajaranForm = $("teacherMataPelajaranForm");
  const subjectFormToggle=$("teacherSubjectFormToggle");
  const subjectFormPanel=$("teacherSubjectFormPanel");
  const setSubjectFormOpen=(open)=>{
    subjectFormPanel.hidden=!open;
    subjectFormToggle.setAttribute("aria-expanded",String(open));
    subjectFormToggle.classList.toggle("is-open",open);
    $("teacherSubjectFormHint").textContent=open?"Formulir mata pelajaran. Isi data lalu simpan atau batalkan.":"Buka formulir untuk menambahkan mata pelajaran baru.";
  };
  subjectFormToggle.addEventListener("click",()=>setSubjectFormOpen(subjectFormPanel.hidden));
  const resetMataPelajaranForm = () => {
    editingMataPelajaranId = "";
    mataPelajaranForm.reset();
    $("teacherMataPelajaranFormTitle").textContent = "Tambah Mata Pelajaran";
    $("teacherMataPelajaranSave").innerHTML = '<i class="fa-solid fa-plus"></i> Tambah Mata Pelajaran';
    $("teacherMataPelajaranCancel").style.display = "none";
    $("teacherMataPelajaranStatus").textContent = "";
    setSubjectFormOpen(false);
  };
  $("teacherMataPelajaranCancel").addEventListener("click",resetMataPelajaranForm);
  // Setiap tombol tindakan dihubungkan langsung ke operasi Firestore.
  // Listener berada pada tombol modal agar tidak bergantung pada delegasi event global.
  $("profileEditSubjectAction").addEventListener("click",()=>{
    const item=mataPelajaran.find(x=>x.id===activeProfileSubjectId);
    if(!item){
      $("teacherMataPelajaranStatus").textContent="Data mata pelajaran tidak ditemukan. Muat ulang Profil Saya.";
      closeProfileSubjectAction();
      return;
    }
    closeProfileSubjectAction();
    editingMataPelajaranId=item.id;
    $("teacherMataPelajaranName").value=item.namaMataPelajaran||"";
    $("teacherMataPelajaranDescription").value=item.deskripsi||"";
    $("teacherMataPelajaranFormTitle").textContent="Edit Mata Pelajaran";
    $("teacherMataPelajaranSave").innerHTML='<i class="fa-solid fa-floppy-disk"></i> Simpan Perubahan';
    $("teacherMataPelajaranCancel").style.display="inline-flex";
    $("teacherMataPelajaranStatus").textContent="Mengubah: "+(item.namaMataPelajaran||"");
    setSubjectFormOpen(true);
    mataPelajaranForm.scrollIntoView({behavior:"smooth",block:"center"});
  });

  $("profileHideSubjectAction").addEventListener("click",async()=>{
    const actionButton=$("profileHideSubjectAction");
    const subjectId=actionButton.dataset.hideMataPelajaran||activeProfileSubjectId;
    const item=mataPelajaran.find(x=>x.id===subjectId);
    if(!item){
      $("teacherMataPelajaranStatus").textContent="Data mata pelajaran tidak ditemukan. Muat ulang Profil Saya.";
      return;
    }
    if(actionButton.disabled)return;

    const sebelumnyaTampil=item.tampilUntukSiswa!==false;
    const tampilkan=!sebelumnyaTampil;
    actionButton.disabled=true;
    $("teacherMataPelajaranStatus").textContent="Menyimpan perubahan visibilitas dan riwayat...";

    try{
      // Samakan mekanisme dengan Kelola Mata Pelajaran:
      // perubahan dokumen dan audit harus berhasil dalam satu batch.
      const batch=writeBatch(db);
      batch.update(
        doc(db,"sekolah","utama","mataPelajaran",item.id),
        {tampilUntukSiswa:tampilkan,diperbaruiPada:serverTimestamp()}
      );

      const auditRef=doc(collection(db,"riwayatAktivitasGuru"));
      batch.set(auditRef,{
        idAudit:auditRef.id,
        jenisAktivitas:sebelumnyaTampil?"mata_pelajaran_disembunyikan":"mata_pelajaran_ditampilkan",
        aktivitas:sebelumnyaTampil?"Menyembunyikan mata pelajaran dari siswa":"Menampilkan mata pelajaran kepada siswa",
        pelakuUid:u.uid,
        namaPelaku:p?.namaLengkap||u.displayName||u.email||"Guru",
        targetNama:item.namaMataPelajaran||"Mata Pelajaran",
        targetUid:item.id,
        idKelas:"",
        namaKelas:"",
        keterangan:sebelumnyaTampil
          ?"Mata pelajaran disembunyikan dari tampilan siswa."
          :"Mata pelajaran ditampilkan kembali kepada siswa.",
        statusBaru:tampilkan?"Ditampilkan":"Tersembunyi",
        dibuatPada:serverTimestamp(),
        hapusPada:Timestamp.fromMillis(Date.now()+30*24*60*60*1000)
      });

      await batch.commit();

      item.tampilUntukSiswa=tampilkan;
      actionButton.dataset.hideMataPelajaran=item.id;
      actionButton.innerHTML=tampilkan
        ?'<i class="fa-solid fa-eye-slash"></i> Sembunyikan dari siswa'
        :'<i class="fa-solid fa-eye"></i> Tampilkan ke siswa';

      const card=Array.from(subjectList.querySelectorAll("[data-subject-id]"))
        .find(node=>node.dataset.subjectId===item.id);
      const visibility=card?.querySelector("[data-subject-visibility]");
      if(visibility){
        visibility.textContent=tampilkan?"Ditampilkan ke siswa":"Disembunyikan dari siswa";
        visibility.style.color=tampilkan?"#16865b":"#687386";
      }

      $("teacherMataPelajaranStatus").textContent=tampilkan
        ?"Mata pelajaran berhasil ditampilkan kepada siswa dan dicatat di riwayat."
        :"Mata pelajaran berhasil disembunyikan dari siswa dan dicatat di riwayat.";
    }catch(error){
      console.error("Gagal mengubah visibilitas mata pelajaran:",error);
      $("teacherMataPelajaranStatus").textContent=
        "Perubahan tidak disimpan: "+(error.code||error.message||"Kesalahan tidak diketahui");
    }finally{
      actionButton.disabled=false;
    }
  });

  $("profileDeleteSubjectAction").addEventListener("click",async()=>{
    const item=mataPelajaran.find(x=>x.id===activeProfileSubjectId);
    if(!item){
      $("teacherMataPelajaranStatus").textContent="Data mata pelajaran tidak ditemukan. Muat ulang Profil Saya.";
      closeProfileSubjectAction();
      return;
    }
    const linked=ownedClasses.filter(cl=>
      (Array.isArray(cl.mataPelajaranIds)&&cl.mataPelajaranIds.includes(item.id))
      ||cl.idMataPelajaran===item.id
    );
    if(linked.length){
      closeProfileSubjectAction();
      $("teacherMataPelajaranStatus").textContent="Tidak dapat menghapus: mata pelajaran masih digunakan "+linked.length+" kelas. Lepaskan dari kelas terlebih dahulu.";
      return;
    }
    if(!confirm('Hapus mata pelajaran "'+(item.namaMataPelajaran||"")+'" dari Firestore?'))return;
    const actionButton=$("profileDeleteSubjectAction");
    actionButton.disabled=true;
    try{
      const audit=await catatAktivitasGuru(db,u,p,{
        jenisAktivitas:"mata_pelajaran_dihapus",
        aktivitas:"Menghapus mata pelajaran",
        targetNama:item.namaMataPelajaran||"Mata Pelajaran",
        targetUid:item.id,
        idKelas:"",
        namaKelas:"",
        keterangan:"Mata pelajaran dihapus dari akun Guru setelah dipastikan tidak digunakan kelas.",
        statusBaru:"Dihapus"
      });
      if(!audit.ok)throw audit.error||new Error("Riwayat gagal dicatat; penghapusan dibatalkan.");
      await deleteDoc(doc(db,"sekolah","utama","mataPelajaran",item.id));
      closeProfileSubjectAction();
      $("teacherMataPelajaranStatus").textContent="Mata pelajaran berhasil dihapus dari Firestore.";
      await renderProfile();
    }catch(error){
      console.error("Gagal menghapus mata pelajaran dari Firestore:",error);
      $("teacherMataPelajaranStatus").textContent="Gagal menghapus dari Firestore: "+(error.code||error.message||"Kesalahan tidak diketahui");
      closeProfileSubjectAction();
    }finally{
      actionButton.disabled=false;
    }
  });

  mataPelajaranForm.addEventListener("submit",async event=>{
    event.preventDefault();
    const save=$("teacherMataPelajaranSave"),status=$("teacherMataPelajaranStatus");
    const namaMataPelajaran=$("teacherMataPelajaranName").value.trim();
    const deskripsi=$("teacherMataPelajaranDescription").value.trim();
    if(namaMataPelajaran.length<2||namaMataPelajaran.length>80){status.textContent="Nama mata pelajaran harus 2–80 karakter.";return;}
    if(deskripsi.length>500){status.textContent="Deskripsi maksimal 500 karakter.";return;}
    const normalizeSubjectName=value=>String(value||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("id").replace(/[^\p{L}\p{N}]/gu,"");
    const duplicate=mataPelajaran.some(x=>x.id!==editingMataPelajaranId&&normalizeSubjectName(x.namaMataPelajaran)===normalizeSubjectName(namaMataPelajaran));
    if(duplicate){status.textContent="Mata pelajaran dengan nama tersebut sudah ada.";return;}
    save.disabled=true;status.textContent="Menyimpan...";
    try{
      if(editingMataPelajaranId){
        const item=mataPelajaran.find(x=>x.id===editingMataPelajaranId);
        if(!item)throw new Error("Mata Pelajaran yang diedit tidak ditemukan.");
        const linked=ownedClasses.filter(c=>(Array.isArray(c.mataPelajaranIds)&&c.mataPelajaranIds.includes(editingMataPelajaranId))||c.idMataPelajaran===editingMataPelajaranId);
        const batch=writeBatch(db);
        batch.update(doc(db,"sekolah","utama","mataPelajaran",editingMataPelajaranId),{namaMataPelajaran,deskripsi,diperbaruiPada:serverTimestamp()});
        linked.forEach(c=>{const ids=Array.isArray(c.mataPelajaranIds)?c.mataPelajaranIds:[c.idMataPelajaran].filter(Boolean);const names=Array.isArray(c.namaMataPelajaranList)?c.namaMataPelajaranList.slice():[c.namaMataPelajaran||""];const index=ids.indexOf(editingMataPelajaranId);if(index>=0)names[index]=namaMataPelajaran;batch.update(doc(db,"sekolah","utama","kelas",c.id),{namaMataPelajaranList:names,namaMataPelajaran:ids[0]===editingMataPelajaranId?namaMataPelajaran:c.namaMataPelajaran,diperbaruiPada:serverTimestamp()});});
        await batch.commit();
        const audit=await catatAktivitasGuru(db,u,p,{jenisAktivitas:"mata_pelajaran_diubah",aktivitas:"Mengubah mata pelajaran",targetNama:namaMataPelajaran,targetUid:editingMataPelajaranId,idKelas:"",namaKelas:"",keterangan:"Nama dan deskripsi mata pelajaran diperbarui serta disinkronkan ke kelas terkait.",statusBaru:"Diperbarui"});
        message(audit.ok?"Mata pelajaran dan nama pada kelas terkait berhasil diperbarui serta dicatat di riwayat.":"Mata pelajaran diperbarui, tetapi riwayat gagal dicatat: "+(audit.error?.code||audit.error?.message));
      }else{
        const created=await addDoc(collection(db,"sekolah","utama","mataPelajaran"),{
          namaMataPelajaran,deskripsi,guruUid:u.uid,dibuatOleh:u.uid,statusMataPelajaran:"aktif",tampilUntukSiswa:true,
          dibuatPada:serverTimestamp(),diperbaruiPada:serverTimestamp()
        });
        const audit=await catatAktivitasGuru(db,u,p,{jenisAktivitas:"mata_pelajaran_dibuat",aktivitas:"Membuat mata pelajaran",targetNama:namaMataPelajaran,targetUid:created.id,idKelas:"",namaKelas:"",keterangan:"Mata pelajaran baru dibuat.",statusBaru:"Aktif"});
        message(audit.ok?"Mata pelajaran baru berhasil ditambahkan dan dicatat di riwayat.":"Mata pelajaran dibuat, tetapi riwayat gagal dicatat: "+(audit.error?.code||audit.error?.message));
      }
      resetMataPelajaranForm();
      await renderProfile();
    }catch(error){
      console.error("Gagal menyimpan mata pelajaran dari Profil Saya:",error);
      status.textContent=error.code||error.message||"Gagal menyimpan mataPelajaran.";
    }finally{save.disabled=false;}
  });
}
function updateTeacherProfileSaveVisibility(){
  const form=$("teacherProfileForm");
  if(!form)return;
  const changed=$("teacherEditName").value.trim()!==form.dataset.originalName
    ||$("teacherEditPhone").value.trim()!==form.dataset.originalPhone
    ||$("teacherEditAddress").value.trim()!==form.dataset.originalAddress
    ||String($("teacherSharePhone").checked)!==form.dataset.originalSharePhone
    ||String($("teacherShareEmail").checked)!==form.dataset.originalShareEmail
    ||String($("teacherShareIdentity").checked)!==form.dataset.originalShareIdentity
    ||String($("teacherShareEducation").checked)!==form.dataset.originalShareEducation
    ||String($("teacherShareExpertise").checked)!==form.dataset.originalShareExpertise
    ||String($("teacherShareBio").checked)!==form.dataset.originalShareBio
    ||$("teacherEditNip").value.trim()!==form.dataset.originalNip
    ||$("teacherEditEducation").value.trim()!==form.dataset.originalEducation
    ||$("teacherEditExpertise").value.trim()!==form.dataset.originalExpertise
    ||$("teacherEditBio").value.trim()!==form.dataset.originalBio;
  const button=$("teacherProfileSave");
  if(button)button.style.display=changed?"inline-flex":"none";
}
async function saveTeacherProfile(event){
  event.preventDefault();
  const button=$("teacherProfileSave"),status=$("teacherProfileStatus");
  const namaLengkap=$("teacherEditName").value.trim();
  const nomorTelepon=$("teacherEditPhone").value.trim();
  const alamat=$("teacherEditAddress").value.trim();
  const nipNuptk=$("teacherEditNip").value.trim();
  const pendidikanTerakhir=$("teacherEditEducation").value.trim();
  const bidangKeahlian=$("teacherEditExpertise").value.trim();
  const deskripsiGuru=$("teacherEditBio").value.trim();
  const tampilkanNomorTelepon=$("teacherSharePhone").checked&&!!nomorTelepon;
  const tampilkanEmail=$("teacherShareEmail").checked&&!!String(state.profile.email||state.user.email||"").trim();
  const tampilkanIdentitas=$("teacherShareIdentity").checked&&!!nipNuptk;
  const tampilkanPendidikan=$("teacherShareEducation").checked&&!!pendidikanTerakhir;
  const tampilkanKeahlian=$("teacherShareExpertise").checked&&!!bidangKeahlian;
  const tampilkanDeskripsi=$("teacherShareBio").checked&&!!deskripsiGuru;
  if(namaLengkap.length<2){status.textContent="Nama lengkap minimal 2 karakter.";return;}
  if(nomorTelepon&&!/^[0-9+()\\-\\s]{7,25}$/.test(nomorTelepon)){status.textContent="Format nomor telepon belum benar.";return;}
  button.disabled=true;status.textContent="Menyimpan...";
  try{
    await updateDoc(doc(db,"sekolah","utama","pengguna",state.user.uid),{
      namaLengkap,nomorTelepon,alamat,nipNuptk,pendidikanTerakhir,bidangKeahlian,deskripsiGuru,
      tampilkanNomorTelepon,tampilkanEmail,tampilkanIdentitas,tampilkanPendidikan,tampilkanKeahlian,tampilkanDeskripsi,
      diperbaruiPada:serverTimestamp()
    });
    hapusSesiAkun();
    try{await updateProfile(state.user,{displayName:namaLengkap});}
    catch(authError){console.warn("Sinkronisasi nama Firebase Auth gagal:",authError);}
    state.profile={...state.profile,namaLengkap,nomorTelepon,alamat,nipNuptk,pendidikanTerakhir,bidangKeahlian,deskripsiGuru,
      tampilkanNomorTelepon,tampilkanEmail,tampilkanIdentitas,tampilkanPendidikan,tampilkanKeahlian,tampilkanDeskripsi};
    try{await setDoc(doc(db,"profilGuruPublik",state.user.uid),{
      namaLengkap,fotoProfil:state.profile.fotoProfil||state.user.photoURL||"",
      nomorTelepon:tampilkanNomorTelepon?nomorTelepon:"",
      email:tampilkanEmail?String(state.profile.email||state.user.email||"").trim():"",
      tampilkanNomorTelepon,tampilkanEmail,
      nipNuptk:tampilkanIdentitas?nipNuptk:"",
      pendidikanTerakhir:tampilkanPendidikan?pendidikanTerakhir:"",
      bidangKeahlian:tampilkanKeahlian?bidangKeahlian:"",
      deskripsiGuru:tampilkanDeskripsi?deskripsiGuru:"",
      tampilkanIdentitas,tampilkanPendidikan,tampilkanKeahlian,tampilkanDeskripsi,
      peran:"Guru",diperbaruiPada:serverTimestamp()
    },{merge:true});}catch(publicProfileError){console.warn("Profil publik Guru belum tersinkron:",publicProfileError);}
    status.textContent="Profil berhasil diperbarui.";
    message("Informasi profil berhasil disimpan.");
    renderProfile();
    $("teacherProfileStatus").textContent="Profil berhasil diperbarui.";
  }catch(error){
    console.error("Gagal menyimpan profil guru:",error);
    status.textContent=error.code==="permission-denied"
      ?"Ditolak Firestore Rules. Pastikan Rules terbaru sudah dipublikasikan."
      :(error.message||"Gagal menyimpan profil.");
  }finally{
    button.disabled=false;
  }
}
async function init(user){
  state.user=user;
  state.profile=await getProfilSesi(user,{maxAgeMs:2*60*1000});
  if(!state.profile) throw new Error("Profil pengguna tidak ditemukan.");
  const publicProfileSyncKey="absensi.teacher.publicProfileSync.v1."+user.uid;
  let shouldSyncPublicProfile=true;
  try{
    const lastSync=Number(sessionStorage.getItem(publicProfileSyncKey)||0);
    shouldSyncPublicProfile=!(lastSync>0&&Date.now()-lastSync>=0&&Date.now()-lastSync<10*60*1000);
  }catch(_){}
  // Navigasi antarhalaman tidak perlu menulis profil publik yang sama berulang kali.
  // Penyimpanan profil Guru tetap menyinkronkan dokumen ini setiap kali ada perubahan.
  if(shouldSyncPublicProfile){
    try{
      await setDoc(doc(db,"profilGuruPublik",user.uid),{
        namaLengkap:state.profile.namaLengkap||state.profile["Nama lengkap "]||user.displayName||"Guru",
        fotoProfil:state.profile.fotoProfil||user.photoURL||"",
        nomorTelepon:state.profile.tampilkanNomorTelepon===true?String(state.profile.nomorTelepon||""):"",
        email:state.profile.tampilkanEmail===true?String(state.profile.email||user.email||""):"",
        tampilkanNomorTelepon:state.profile.tampilkanNomorTelepon===true,
        tampilkanEmail:state.profile.tampilkanEmail===true,
        nipNuptk:state.profile.tampilkanIdentitas===true?String(state.profile.nipNuptk||""):"",
        pendidikanTerakhir:state.profile.tampilkanPendidikan===true?String(state.profile.pendidikanTerakhir||""):"",
        bidangKeahlian:state.profile.tampilkanKeahlian===true?String(state.profile.bidangKeahlian||""):"",
        deskripsiGuru:state.profile.tampilkanDeskripsi===true?String(state.profile.deskripsiGuru||""):"",
        tampilkanIdentitas:state.profile.tampilkanIdentitas===true,
        tampilkanPendidikan:state.profile.tampilkanPendidikan===true,
        tampilkanKeahlian:state.profile.tampilkanKeahlian===true,
        tampilkanDeskripsi:state.profile.tampilkanDeskripsi===true,
        peran:"Guru",
        diperbaruiPada:serverTimestamp()
      },{merge:true});
      try{sessionStorage.setItem(publicProfileSyncKey,String(Date.now()));}catch(_){}
    }catch(publicProfileError){console.warn("Sinkronisasi profil publik Guru belum berhasil:",publicProfileError);}
  }
  const storedRoles=Array.isArray(state.profile.peran)?state.profile.peran:[];
  if(String(state.profile.statusAkun??state.profile["Status akun "]??"").trim().toLowerCase()!=="aktif") throw new Error("Akun belum aktif.");
  let selectedRole="";try{selectedRole=sessionStorage.getItem("absensi.activeRole.v1")||"";}catch(_){}
  const previewMode=(()=>{try{return sessionStorage.getItem("absensi.previewMode")||"";}catch(_){return "";}})();
  const previewUid=(()=>{try{return sessionStorage.getItem("absensi.previewUserUid")||"";}catch(_){return "";}})();
  const managerGuruPreview=storedRoles.some(r=>["developer_admin","super_admin"].includes(r))&&previewMode==="super_admin"&&previewUid===user.uid&&selectedRole==="guru";
  const activeRole=storedRoles.includes(selectedRole)?selectedRole:(managerGuruPreview?"guru":(storedRoles.length===1?storedRoles[0]:""));
  const memberManagerAccess=page==="anggota"&&["admin","super_admin","developer_admin"].includes(activeRole);
  if(activeRole!=="guru"&&!memberManagerAccess){
    if(activeRole==="admin")location.replace("./dashboard-admin.html");
    else if(activeRole==="super_admin"||activeRole==="developer_admin")location.replace("./dashboard-pengelola.html");
    else if(activeRole==="siswa")location.replace("./dashboard-siswa.html");
    else throw new Error("Pilih mode Guru melalui Tukar Peran terlebih dahulu.");
    return;
  }
  if(!storedRoles.includes("guru")&&!managerGuruPreview&&!memberManagerAccess)throw new Error("Akun ini tidak memiliki peran yang sesuai untuk halaman ini.");
  state.roles=memberManagerAccess?storedRoles:(managerGuruPreview?storedRoles:["guru"]);
  if(memberManagerAccess){
    const targetDashboard=activeRole==="admin"?"./dashboard-admin.html":"./dashboard-pengelola.html";
    const sidebar=document.querySelector(".sidebar");
    if(sidebar)sidebar.innerHTML='<div class="brand"><i class="fa-solid fa-school"></i>Absensi Sekolah</div><div class="nav-label">MENU ADMINISTRASI</div><nav class="nav"><a href="'+targetDashboard+'" class="nav-link"><i class="fa-solid fa-house"></i><span>Kembali ke Dashboard</span></a><a href="./anggota-guru.html" class="nav-link active"><i class="fa-solid fa-address-book"></i><span>Anggota Kelas</span></a></nav>';
    document.body.classList.add("member-manager-view");
  }
  state.profile={...state.profile,peran:state.roles};
  const ref=collection(db,"sekolah","utama","kelas");
  let docs=[];
  if(manager()){
    const snap=await getDocs(ref); docs=snap.docs.map(d=>({id:d.id,...d.data()}));
  }else{
    const [a,b]=await Promise.all([
      getDocs(query(ref,where("guruPengampu","==",user.uid))),
      getDocs(query(ref,where("dibuatOleh","==",user.uid)))
    ]);
    docs=[...a.docs,...b.docs].map(d=>({id:d.id,...d.data()}));
  }
  const map=new Map(docs.map(c=>[c.id,c]));
  state.classes=[...map.values()].filter(c=>pengelolaUtama()||String(c.statusKelas||"").trim().toLowerCase()!=="nonaktif");
  $("account").textContent=state.profile.namaLengkap||state.profile["Nama lengkap "]||user.email||"Guru";
  $("classSelect").innerHTML=state.classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.namaKelas||c.id)+'</option>').join("")||'<option value="">Tidak ada kelas</option>';
  $("classSelect").disabled=!state.classes.length;
  $("classPicker").hidden=page==="profil";
  if(page==="profil"){renderProfile();return;}
  if(!state.classes.length){renderEmpty("Belum ada kelas yang ditugaskan.");return;}
  const requestedClass=new URLSearchParams(window.location.search).get("kelas");
   state.classId=state.classes.some(x=>x.id===requestedClass)?requestedClass:state.classes[0].id;
   $("classSelect").value=state.classId;
  await loadSubjectsForCurrentClass();
  $("classSelect").addEventListener("change",async()=>{state.classId=$("classSelect").value;await loadSubjectsForCurrentClass();await render();});
  await render();
}
const [title,subtitle]=titles[page]||titles.absensi;
$("title").textContent=title;$("subtitle").textContent=subtitle;document.title=title+" | Absensi Sekolah";
// Navigasi ditangani satu kali oleh js/sidebar-theme.js.
$("refresh").addEventListener("click",()=>render());
onAuthStateChanged(auth,async user=>{
  if(!user){message("Silakan login terlebih dahulu.",true);renderEmpty("Akun belum login.");return;}
  try{await init(user);}catch(e){console.error(e);message("Akses tidak dapat dimuat: "+(e.code||e.message),true);renderEmpty(e.message);}
});
