import { auth, db } from "./firebase.js";
import { getProfilSesi } from "./session-akun.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import { collection, getDocs, query, where } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const $ = id => document.getElementById(id);
const page = document.body.dataset.guruPage || "absensi";
const titles = {
  absensi: ["Absensi Kelas", "Rekap status kehadiran dari catatan Firestore."],
  jadwal: ["Jadwal Pelajaran", "Jadwal yang tersimpan untuk kelas yang diampu."],
  riwayat: ["Riwayat Kehadiran", "Riwayat catatan kehadiran siswa dari Firestore."],
  profil: ["Profil Saya", "Informasi profil akun Guru yang tersimpan di sistem."],
  tugas: ["Pengelolaan Tugas", "Daftar tugas yang diterbitkan untuk kelas yang diampu."],
  materi: ["Materi Pembelajaran", "Materi yang tersimpan untuk kelas yang diampu."],
  pengumuman: ["Pengumuman Kelas", "Informasi yang diterbitkan untuk kelas yang diampu."],
  pengumpulan: ["Folder Pengumpulan", "Folder pengumpulan tugas yang tersimpan untuk kelas."],
  anggota: ["Anggota Kelas", "Daftar siswa aktif pada kelas yang diampu."]
};
const state = { user:null, profile:null, roles:[], classes:[], classId:"" };
const manager = () => state.roles.some(r => ["developer_admin","super_admin","admin"].includes(r));
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const asDate = v => {
  if (v?.toDate) return v.toDate();
  if (v instanceof Date) return v;
  if (typeof v === "string" || typeof v === "number") { const d = new Date(v); if (!Number.isNaN(d.getTime())) return d; }
  return null;
};
const dateText = v => { const d=asDate(v); return d ? new Intl.DateTimeFormat("id-ID",{dateStyle:"medium",timeStyle:"short"}).format(d) : "—"; };
const validHttps = v => { try { return new URL(String(v||"")).protocol === "https:"; } catch { return false; } };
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
async function getClassRows(name){
  if(!state.classId) return [];
  const snap=await getDocs(query(collection(db,name),where("idKelas","==",state.classId)));
  return snap.docs.map(d=>({id:d.id,...d.data()})).filter(row => name !== "absensi" || (!row.canceledAt && !row.dibatalkanPada));
}
function activeClass(){return state.classes.find(c=>c.id===state.classId);}
async function getClassMembers(){
  if(!state.classId) return [];
  const profileSnap=await getDocs(query(collection(db,"profilAnggotaKelas"),where("idKelas","==",state.classId)));
  let members=profileSnap.docs.map(d=>({id:d.id,uid:d.data().uid||d.data().idSiswa||d.id,...d.data()}))
    .filter(m=>String(m.statusKeanggotaan||"aktif").trim().toLowerCase()==="aktif");
  if(!members.length){
    const memberSnap=await getDocs(query(collection(db,"anggotaKelas"),where("idKelas","==",state.classId)));
    members=memberSnap.docs.map(d=>({id:d.id,uid:d.data().uid||d.data().idSiswa||d.id,...d.data()}))
      .filter(m=>String(m.statusKeanggotaan||"").trim().toLowerCase()==="aktif");
  }
  return members;
}
function attendanceValue(r){
  return statusText(r.statusKehadiran??r.statusAbsensi??r.status??r.kehadiran);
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
async function render(){
  const c=activeClass();
  if(page==="profil"){renderProfile();return;}
  if(!c){renderEmpty("Belum ada kelas yang ditugaskan kepada akun ini.");return;}
  $("className").textContent=c.namaKelas||c.id;
  try{
    if(page==="anggota"){
      const members=await getClassMembers();
      const html=members.sort((a,b)=>Number(a.nomorAbsen||0)-Number(b.nomorAbsen||0)).map(m=>'<article class="item"><strong>'+esc(m.namaLengkap||m.namaSiswa||"Siswa")+'</strong><p>Nomor absen: '+esc(m.nomorAbsen??"—")+'</p><small>Status keanggotaan: '+esc(m.statusKeanggotaan||"aktif")+'</small></article>').join("");
      $("content").innerHTML=html||'<div class="empty">Belum ada anggota aktif di kelas ini.</div>';
    } else if(page==="materi"){
      const rows=await getClassRows("materi");
      const html=rows.sort((a,b)=>(asDate(b.dibuatPada)?.getTime()||0)-(asDate(a.dibuatPada)?.getTime()||0)).map(r=>'<article class="item"><strong>'+esc(r.judulMateri||r.namaFile||"Materi")+'</strong><p>'+esc(r.deskripsi||"")+'</p><small>'+esc(r.jenisFile||"Berkas")+' · '+esc(dateText(r.dibuatPada))+'</small>'+(validHttps(r.fileMateri)?'<p><a href="'+esc(r.fileMateri)+'" target="_blank" rel="noopener noreferrer">Buka materi</a></p>':"")+'</article>').join("");
      $("content").innerHTML=html||'<div class="empty">Belum ada materi untuk kelas ini.</div>';
    } else if(page==="pengumuman"){
      const rows=await getClassRows("pengumuman");
      const html=rows.sort((a,b)=>(asDate(b.dibuatPada)?.getTime()||0)-(asDate(a.dibuatPada)?.getTime()||0)).map(r=>'<article class="item"><strong>'+esc(r.Judul_pengumuman||r.judulPengumuman||"Pengumuman")+'</strong><p>'+esc(r.isiPengumuman||"")+'</p><small>'+esc(r.statusPengumuman||"Informasi")+' · '+esc(dateText(r.dibuatPada))+'</small>'+(validHttps(r.linkDrivePengumuman)?'<p><a href="'+esc(r.linkDrivePengumuman)+'" target="_blank" rel="noopener noreferrer">Buka lampiran</a></p>':"")+'</article>').join("");
      $("content").innerHTML=html||'<div class="empty">Belum ada pengumuman untuk kelas ini.</div>';
    } else if(page==="pengumpulan"){
      const rows=await getClassRows("pengumpulanTugas");
      const html=rows.sort((a,b)=>(asDate(b.dibuatPada)?.getTime()||0)-(asDate(a.dibuatPada)?.getTime()||0)).map(r=>'<article class="item"><strong>'+esc(r.judulFolder||r.namaFolder||"Folder Pengumpulan")+'</strong><p>'+esc(r.deskripsiFolder||"")+'</p><small>'+esc(dateText(r.dibuatPada))+'</small>'+(validHttps(r.linkFolder)?'<p><a href="'+esc(r.linkFolder)+'" target="_blank" rel="noopener noreferrer">Buka folder Drive</a></p>':"")+'</article>').join("");
      $("content").innerHTML=html||'<div class="empty">Belum ada folder pengumpulan untuk kelas ini.</div>';
    } else if(page==="tugas"){
      const rows=await getClassRows("tugas");
      rows.sort((a,b)=>(asDate(b.dibuatPada)?.getTime()||0)-(asDate(a.dibuatPada)?.getTime()||0));
      const html=rows.map(r=>'<article class="item"><strong>'+esc(r.judulTugas||"Tugas")+'</strong><p>'+esc(r.deskripsiTugas||"")+'</p><small>Batas: '+esc(dateText(r.batasPengumpulan))+' · Status: '+esc(r.statusTugas||"aktif")+'</small>'+(validHttps(r.fileTugas)?'<p><a href="'+esc(r.fileTugas)+'" target="_blank" rel="noopener noreferrer">Buka lampiran tugas</a></p>':"")+(validHttps(r.linkFolderPengumpulan)?'<p><a href="'+esc(r.linkFolderPengumpulan)+'" target="_blank" rel="noopener noreferrer">Buka folder pengumpulan</a></p>':"")+'</article>').join("");
      $("content").innerHTML=html||'<div class="empty">Belum ada tugas untuk kelas ini.</div>';
    } else if(page==="jadwal"){
      const rows=await getClassRows("jadwalPelajaran");
      const order={senin:1,selasa:2,rabu:3,kamis:4,jumat:5,sabtu:6,minggu:7};
      rows.sort((a,b)=>(order[String(a.Hari||a.hari||"").toLowerCase()]||99)-(order[String(b.Hari||b.hari||"").toLowerCase()]||99)||String(a.jamMulai||"").localeCompare(String(b.jamMulai||"")));
      const html=rows.map(r=>'<article class="item"><strong>'+esc(r.namaMataPelajaran||r.mataPelajaran||"Mata pelajaran")+'</strong><p>'+esc(r.Hari||r.hari||"Hari belum ditentukan")+' · '+esc(r.jamMulai||"—")+'–'+esc(r.jamSelesai||"—")+'</p><small>'+esc(r.ruangKelas||c.namaKelas||"")+'</small></article>').join("");
      $("content").innerHTML=html||'<div class="empty">Belum ada jadwal untuk kelas ini.</div>';
    } else {
      const [rows,members]=await Promise.all([getClassRows("absensi"),getClassMembers()]);
      if(page==="absensi")renderAbsensi(rows,members); else renderRiwayat(rows,members);
    }
    message("Data berhasil dimuat dari Firestore.");
  }catch(e){console.error(e);message("Gagal membaca data: "+(e.code||e.message),true);renderEmpty("Periksa izin Firestore untuk koleksi yang digunakan dan pastikan kelas sudah ditugaskan.");}
}
function renderProfile(){
  const p=state.profile||{},u=state.user;
  const fields=[
    ["Nama lengkap",p.namaLengkap||p["Nama lengkap "]||u.displayName||"—"],
    ["Email",u.email||"—"],["UID akun",u.uid||"—"],
    ["Peran",(Array.isArray(p.peran)?p.peran:[]).join(", ")||"—"],
    ["Status akun",p.statusAkun||p["Status akun "]||"—"],
    ["Kelas",state.classes.map(c=>c.namaKelas||c.id).join(", ")||"Belum ditugaskan"]
  ];
  $("content").innerHTML='<div class="profile-grid">'+fields.map(([k,v])=>'<div class="profile-field"><span>'+esc(k)+'</span><strong>'+esc(v)+'</strong></div>').join("")+'</div><p class="hint">Halaman ini bersifat baca-saja. Perubahan identitas dan peran akun tetap dilakukan melalui proses pengelolaan akun yang sudah tersedia.</p>';
}
async function init(user){
  state.user=user;
  state.profile=await getProfilSesi(user);
  if(!state.profile) throw new Error("Profil pengguna tidak ditemukan.");
  state.roles=Array.isArray(state.profile.peran)?state.profile.peran:[];
  if(String(state.profile.statusAkun??state.profile["Status akun "]??"").trim().toLowerCase()!=="aktif") throw new Error("Akun belum aktif.");
  if(!state.roles.some(r=>["guru","admin","super_admin","developer_admin"].includes(r))) throw new Error("Akun tidak memiliki akses halaman Guru.");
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
  state.classes=[...map.values()].filter(c=>String(c.statusKelas||"").trim().toLowerCase()!=="nonaktif");
  $("account").textContent=state.profile.namaLengkap||state.profile["Nama lengkap "]||user.email||"Guru";
  $("classSelect").innerHTML=state.classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.namaKelas||c.id)+'</option>').join("")||'<option value="">Tidak ada kelas</option>';
  $("classSelect").disabled=!state.classes.length;
  $("classPicker").hidden=page==="profil";
  if(page==="profil"){renderProfile();return;}
  if(!state.classes.length){renderEmpty("Belum ada kelas yang ditugaskan.");return;}
  state.classId=state.classes[0].id;
  $("classSelect").addEventListener("change",async()=>{state.classId=$("classSelect").value;await render();});
  await render();
}
const [title,subtitle]=titles[page]||titles.absensi;
$("title").textContent=title;$("subtitle").textContent=subtitle;document.title=title+" | Absensi Sekolah";
$("menuButton").addEventListener("click",()=>{$("sidebar").classList.toggle("open");$("overlay").classList.toggle("show");});
$("overlay").addEventListener("click",()=>{$("sidebar").classList.remove("open");$("overlay").classList.remove("show");});
document.querySelectorAll("#sidebar a").forEach(a=>a.addEventListener("click",()=>{$("sidebar").classList.remove("open");$("overlay").classList.remove("show");}));
$("refresh").addEventListener("click",()=>render());
onAuthStateChanged(auth,async user=>{
  if(!user){message("Silakan login terlebih dahulu.",true);renderEmpty("Akun belum login.");return;}
  try{await init(user);}catch(e){console.error(e);message("Akses tidak dapat dimuat: "+(e.code||e.message),true);renderEmpty(e.message);}
});
