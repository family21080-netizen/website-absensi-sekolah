/**
 * Integrasi Google Drive - Website Absensi Sekolah
 * Unggah bertahap menggunakan Drive Resumable Upload.
 * Deploy sebagai Web App, Execute as Me.
 */

const CONFIG = Object.freeze({
  PROJECT_ID: "website-absensi-2ec99",
  API_KEY: "AIzaSyAihfDaXPkFg55muOccKVWn4lv6WxUuIiQ",
  ROOT_FOLDER_ID: "18k_1hQi2HU8F70A9PDCm2we2VIZU_LuZ",
  MAX_BYTES: 50 * 1024 * 1024,
  MAX_CHUNK_BYTES: 512 * 1024,
  ALLOWED_MIME: [
    "application/pdf","application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "image/jpeg","image/png"
  ]
});

function doGet() {
  return ContentService.createTextOutput("Integrasi Drive Website Absensi Sekolah aktif.")
    .setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  var requestId = "";
  var result;
  try {
    var raw = e && e.parameter && e.parameter.payload
      ? e.parameter.payload
      : (e && e.postData && e.postData.contents ? e.postData.contents : "");
    if (!raw) throw new Error("Payload unggahan tidak ditemukan.");
    var request = JSON.parse(raw);
    requestId = String(request.requestId || "");
    if (request.action === "start") result = startChunkedUpload_(request);
    else if (request.action === "chunk") result = uploadChunk_(request);
    else result = uploadMateriLegacy_(request);
  } catch (error) {
    result = { ok: false, message: safeMessage_(error) };
  }
  var message = JSON.stringify({
    source: "absensi-drive-upload", requestId: requestId, result: result
  }).replace(/</g, "\\u003c");
  return HtmlService.createHtmlOutput(
    '<!doctype html><html><body><script>' +
    'window.parent.postMessage(' + message + ',"*");' +
    '</script></body></html>'
  );
}

function startChunkedUpload_(request) {
  var fileSize = Number(request.fileSize || 0);
  var token = String(request.idToken || "");
  var uid = String(request.uid || "");
  var classId = String(request.idKelas || "");
  var title = String(request.judulMateri || "").trim();
  var description = String(request.deskripsi || "").trim();
  var fileName = sanitizeFileName_(request.fileName || "materi");
  var mimeType = String(request.mimeType || "");
  if (!token || !uid || !classId || !title || !fileSize) throw new Error("Data unggahan belum lengkap.");
  if (fileSize < 1 || fileSize > CONFIG.MAX_BYTES) throw new Error("Ukuran berkas harus 1 byte sampai 50 MB.");
  if (title.length > 120 || description.length > 1500) throw new Error("Judul atau deskripsi terlalu panjang.");
  if (CONFIG.ALLOWED_MIME.indexOf(mimeType) === -1) throw new Error("Format berkas tidak diizinkan.");

  var identity = verifyFirebaseToken_(token, uid);
  var profile = getFirestoreDocument_("sekolah/utama/pengguna/" + encodeURIComponent(uid), token);
  if (!profile) throw new Error("Profil akun tidak ditemukan.");
  var roles = Array.isArray(profile.peran) ? profile.peran : [];
  var status = String(profile.statusAkun || profile["Status akun "] || "").trim().toLowerCase();
  if (status !== "aktif") throw new Error("Akun belum aktif.");
  var isManager = roles.some(function(role) {
    return ["developer_admin","super_admin","admin"].indexOf(role) !== -1;
  });
  var isTeacher = roles.indexOf("guru") !== -1;
  if (!isManager && !isTeacher) throw new Error("Akun tidak memiliki izin mengunggah materi.");

  var classData = getFirestoreDocument_("sekolah/utama/kelas/" + encodeURIComponent(classId), token);
  if (!classData) throw new Error("Data kelas tidak ditemukan.");
  if (String(classData.statusKelas || "").trim().toLowerCase() !== "aktif") throw new Error("Kelas sedang tidak aktif.");
  if (!isManager && classData.guruPengampu !== uid && classData.dibuatOleh !== uid) {
    throw new Error("Guru tidak ditugaskan pada kelas ini.");
  }

  var root = DriveApp.getFolderById(CONFIG.ROOT_FOLDER_ID);
  var classFolder = getOrCreateClassFolder_(root, classId, classData.namaKelas);
  var sessionUrl = createDriveResumableSession_(fileName, mimeType, fileSize, classFolder.getId());
  var sessionId = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
  var state = {
    sessionUrl: sessionUrl, fileSize: fileSize, uid: uid, classId: classId,
    title: title, description: description, fileName: fileName, mimeType: mimeType,
    folderId: classFolder.getId(), folderName: classFolder.getName(),
    userEmail: identity.email, teacherName: String(profile.namaLengkap || profile["Nama lengkap "] || identity.displayName || "Guru"),
    token: token
  };
  PropertiesService.getScriptProperties().setProperty("UPLOAD_" + sessionId, JSON.stringify(state));
  return { ok: true, sessionId: sessionId };
}

function createDriveResumableSession_(fileName, mimeType, fileSize, folderId) {
  var url = "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true";
  var response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json; charset=UTF-8",
    headers: {
      Authorization: "Bearer " + ScriptApp.getOAuthToken(),
      "X-Upload-Content-Type": mimeType,
      "X-Upload-Content-Length": String(fileSize)
    },
    payload: JSON.stringify({ name: fileName, mimeType: mimeType, parents: [folderId] }),
    muteHttpExceptions: true
  });
  var code = response.getResponseCode();
  var headers = response.getAllHeaders();
  var location = headers.Location || headers.location;
  if ((code !== 200 && code !== 201) || !location) {
    throw new Error("Google Drive tidak dapat memulai sesi unggahan (" + code + "). Periksa izin Drive API.");
  }
  return String(location);
}

function uploadChunk_(request) {
  var sessionId = String(request.sessionId || "");
  if (!/^[a-f0-9]{64}$/i.test(sessionId)) throw new Error("Sesi unggahan tidak valid.");
  var key = "UPLOAD_" + sessionId;
  var props = PropertiesService.getScriptProperties();
  var rawState = props.getProperty(key);
  if (!rawState) throw new Error("Sesi unggahan tidak ditemukan atau sudah kedaluwarsa.");
  var state = JSON.parse(rawState);
  var start = Number(request.startByte);
  var end = Number(request.endByte);
  var total = Number(request.totalBytes);
  if (total !== state.fileSize || !Number.isInteger(start) || !Number.isInteger(end) ||
      start < 0 || end < start || end >= total || (end - start + 1) > CONFIG.MAX_CHUNK_BYTES) {
    throw new Error("Rentang bagian berkas tidak valid.");
  }
  var bytes;
  try { bytes = Utilities.base64Decode(String(request.chunkBase64 || "")); }
  catch (e) { throw new Error("Bagian berkas tidak dapat didekode."); }
  if (bytes.length !== end - start + 1) throw new Error("Ukuran bagian berkas tidak cocok.");

  var response = UrlFetchApp.fetch(state.sessionUrl, {
    method: "put",
    contentType: "application/octet-stream",
    headers: {
      Authorization: "Bearer " + ScriptApp.getOAuthToken(),
      "Content-Range": "bytes " + start + "-" + end + "/" + total
    },
    payload: bytes,
    muteHttpExceptions: true
  });
  var code = response.getResponseCode();
  if (code === 308) return { ok: true, complete: false, nextByte: end + 1 };
  if (code !== 200 && code !== 201) {
    throw new Error("Google Drive menolak bagian unggahan (" + code + "): " +
      safeMessage_(response.getContentText()));
  }

  var driveData = JSON.parse(response.getContentText() || "{}");
  if (!driveData.id) throw new Error("Google Drive tidak mengembalikan ID berkas.");
  try {
    var file = DriveApp.getFileById(driveData.id);
    file.setDescription("Materi: " + state.title + "\nKelas: " + state.folderName +
      "\nDiunggah oleh UID: " + state.uid);
    var recipients = {};
    recipients[state.userEmail.toLowerCase()] = true;
    getActiveClassMemberEmails_(state.classId, state.token).forEach(function(email) {
      recipients[email.toLowerCase()] = true;
    });
    Object.keys(recipients).forEach(function(email) { file.addViewer(email); });

    var metadata = {
      idKelas: state.classId, judulMateri: state.title, deskripsi: state.description,
      namaGuru: state.teacherName, statusMateri: "aktif",
      jenisFile: (state.fileName.split(".").pop() || "FILE").toUpperCase(),
      fileMateri: file.getUrl(), namaFile: state.fileName,
      pathStorage: "google-drive/" + state.classId + "/" + driveData.id,
      ukuranFile: state.fileSize, diunggahOleh: state.uid,
      dibuatPada: new Date().toISOString(), driveFileId: driveData.id,
      driveFolderId: state.folderId, penyimpanan: "google_drive"
    };
    var documentId = Utilities.getUuid().replace(/-/g, "");
    createFirestoreMateri_(documentId, metadata, state.token);
    props.deleteProperty(key);
    return {
      ok: true, complete: true, documentId: documentId,
      fileId: driveData.id, fileName: state.fileName, fileUrl: file.getUrl()
    };
  } catch (error) {
    try { DriveApp.getFileById(driveData.id).setTrashed(true); } catch (ignored) {}
    props.deleteProperty(key);
    throw new Error("Berkas selesai diunggah tetapi penyimpanan metadata gagal: " + safeMessage_(error));
  }
}

// Backward compatibility for an older page version still sending one Base64 payload.
function uploadMateriLegacy_(request) {
  throw new Error("Versi halaman sudah lama. Muat ulang halaman Kelola Materi untuk memakai unggah bertahap.");
}

function verifyFirebaseToken_(idToken, expectedUid) {
  var url = "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(CONFIG.API_KEY);
  var response = UrlFetchApp.fetch(url, {
    method: "post", contentType: "application/json",
    payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true
  });
  var code = response.getResponseCode();
  var data = JSON.parse(response.getContentText() || "{}");
  if (code !== 200 || !data.users || !data.users.length) throw new Error("Sesi login Firebase tidak valid atau sudah kedaluwarsa.");
  var user = data.users[0];
  if (user.localId !== expectedUid) throw new Error("Identitas akun tidak cocok.");
  if (!user.email) throw new Error("Akun Google tidak memiliki email.");
  return { uid: user.localId, email: user.email, displayName: user.displayName || "" };
}

function getFirestoreDocument_(documentPath, idToken) {
  var url = "https://firestore.googleapis.com/v1/projects/" + CONFIG.PROJECT_ID +
    "/databases/(default)/documents/" + documentPath;
  var response = UrlFetchApp.fetch(url, {
    method: "get", headers: { Authorization: "Bearer " + idToken }, muteHttpExceptions: true
  });
  var code = response.getResponseCode();
  if (code === 404) return null;
  if (code !== 200) throw new Error("Tidak dapat membaca data Firestore (" + code + "). Periksa Firestore Rules.");
  return decodeFirestoreFields_(JSON.parse(response.getContentText()).fields || {});
}

function getActiveClassMemberEmails_(classId, idToken) {
  var url = "https://firestore.googleapis.com/v1/projects/" + CONFIG.PROJECT_ID +
    "/databases/(default)/documents:runQuery";
  var body = { structuredQuery: {
    from: [{ collectionId: "anggotaKelas" }],
    where: { compositeFilter: { op: "AND", filters: [
      { fieldFilter: { field: { fieldPath: "idKelas" }, op: "EQUAL", value: { stringValue: classId } } },
      { fieldFilter: { field: { fieldPath: "statusKeanggotaan" }, op: "EQUAL", value: { stringValue: "aktif" } } }
    ]}}
  }};
  var response = UrlFetchApp.fetch(url, {
    method: "post", contentType: "application/json",
    headers: { Authorization: "Bearer " + idToken },
    payload: JSON.stringify(body), muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) throw new Error("Tidak dapat memverifikasi daftar anggota kelas (" + response.getResponseCode() + ").");
  var rows = JSON.parse(response.getContentText() || "[]");
  var emails = [];
  rows.forEach(function(row) {
    if (!row.document || !row.document.fields) return;
    var member = decodeFirestoreFields_(row.document.fields);
    var email = String(member.email || "").trim();
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) emails.push(email);
  });
  return emails.filter(function(email,index,all) { return all.indexOf(email) === index; });
}

function createFirestoreMateri_(documentId, data, idToken) {
  var url = "https://firestore.googleapis.com/v1/projects/" + CONFIG.PROJECT_ID +
    "/databases/(default)/documents/materi?documentId=" + encodeURIComponent(documentId);
  var fields = {};
  Object.keys(data).forEach(function(key) {
    var value = data[key];
    fields[key] = typeof value === "number"
      ? { integerValue: String(value) } : { stringValue: String(value) };
  });
  fields.dibuatPada = { timestampValue: data.dibuatPada };
  var response = UrlFetchApp.fetch(url, {
    method: "post", contentType: "application/json",
    headers: { Authorization: "Bearer " + idToken },
    payload: JSON.stringify({ fields: fields }), muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) {
    throw new Error("Metadata Firestore gagal disimpan (" + response.getResponseCode() + "). Periksa izin create pada koleksi materi.");
  }
}

function getOrCreateClassFolder_(root, classId, className) {
  var properties = PropertiesService.getScriptProperties();
  var key = "CLASS_FOLDER_" + classId;
  var savedId = properties.getProperty(key);
  if (savedId) {
    try {
      var savedFolder = DriveApp.getFolderById(savedId);
      var parents = savedFolder.getParents();
      while (parents.hasNext()) if (parents.next().getId() === root.getId()) return savedFolder;
    } catch (error) {}
    properties.deleteProperty(key);
  }
  var folder = root.createFolder(sanitizeFolderName_(className || classId));
  properties.setProperty(key, folder.getId());
  return folder;
}

function decodeFirestoreFields_(fields) {
  var result = {};
  Object.keys(fields || {}).forEach(function(key) { result[key] = decodeFirestoreValue_(fields[key]); });
  return result;
}
function decodeFirestoreValue_(value) {
  if (!value) return null;
  if (Object.prototype.hasOwnProperty.call(value,"stringValue")) return value.stringValue;
  if (Object.prototype.hasOwnProperty.call(value,"booleanValue")) return value.booleanValue;
  if (Object.prototype.hasOwnProperty.call(value,"integerValue")) return Number(value.integerValue);
  if (Object.prototype.hasOwnProperty.call(value,"doubleValue")) return Number(value.doubleValue);
  if (Object.prototype.hasOwnProperty.call(value,"timestampValue")) return value.timestampValue;
  if (Object.prototype.hasOwnProperty.call(value,"nullValue")) return null;
  if (value.arrayValue) return (value.arrayValue.values || []).map(decodeFirestoreValue_);
  if (value.mapValue) return decodeFirestoreFields_(value.mapValue.fields || {});
  return null;
}
function sanitizeFileName_(name) {
  var clean = String(name || "materi").replace(/[\\/:*?"<>|\u0000-\u001f]/g,"_").trim().slice(0,140);
  return clean || "materi";
}
function sanitizeFolderName_(name) {
  var clean = String(name || "Kelas").replace(/[\\/:*?"<>|\u0000-\u001f]/g,"_").trim().slice(0,80);
  return clean || "Kelas";
}
function safeMessage_(error) {
  return String(error && error.message ? error.message : error).replace(/[\r\n]+/g," ").slice(0,500);
}
