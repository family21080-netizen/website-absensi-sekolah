/**
 * Integrasi Google Drive - Website Absensi Sekolah
 * Apps Script hanya memverifikasi akses dan membuat sesi unggah.
 * Isi berkas dikirim langsung dari browser ke Google Drive Resumable Upload.
 * Deploy sebagai Web App, Execute as Me.
 */

const CONFIG = Object.freeze({
  PROJECT_ID: "website-absensi-2ec99",
  API_KEY: "AIzaSyAihfDaXPkFg55muOccKVWn4lv6WxUuIiQ",
  ROOT_FOLDER_ID: "18k_1hQi2HU8F70A9PDCm2we2VIZU_LuZ",
  MAX_BYTES: 5 * 1024 * 1024 * 1024 * 1024,
  ALLOWED_MIME: [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "image/jpeg",
    "image/png"
  ]
});

function doGet() {
  return ContentService.createTextOutput(
    "Integrasi Drive Website Absensi Sekolah aktif."
  ).setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  var requestId = "";
  var result;
  try {
    var raw = e && e.parameter && e.parameter.payload
      ? e.parameter.payload
      : (e && e.postData && e.postData.contents ? e.postData.contents : "");
    if (!raw) throw new Error("Payload permintaan tidak ditemukan.");
    var request = JSON.parse(raw);
    requestId = String(request.requestId || "");
    if (request.action === "folder") result = getClassFolderForTeacher_(request);
    else if (request.action === "start") result = startUploadSession_(request);
    else if (request.action === "finish") result = finishUpload_(request);
    else throw new Error("Aksi unggahan tidak dikenal.");
  } catch (error) {
    result = { ok: false, message: safeMessage_(error) };
  }

  var message = JSON.stringify({
    source: "absensi-drive-upload",
    requestId: requestId,
    result: result
  }).replace(/</g, "\\u003c");

  return HtmlService.createHtmlOutput(
    '<!doctype html><html><body><script>' +
    'window.top.postMessage(' + message + ',"*");' +
    '</script></body></html>'
  ).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}


function getClassFolderForTeacher_(request) {
  var token = String(request.idToken || "");
  var uid = String(request.uid || "");
  var classId = String(request.idKelas || "");
  if (!token || !uid || !classId) throw new Error("Data kelas belum lengkap.");

  var identity = verifyFirebaseToken_(token, uid);
  var profile = getFirestoreDocument_("sekolah/utama/pengguna/" + encodeURIComponent(uid), token);
  if (!profile) throw new Error("Profil akun tidak ditemukan.");
  var roles = Array.isArray(profile.peran) ? profile.peran : [];
  var status = String(profile.statusAkun || profile["Status akun "] || "").trim().toLowerCase();
  var isManager = roles.some(function(role) {
    return ["developer_admin", "super_admin", "admin"].indexOf(role) !== -1;
  });
  if (status !== "aktif" || (!isManager && roles.indexOf("guru") === -1)) {
    throw new Error("Akun tidak memiliki izin mengelola folder materi.");
  }

  var classData = getFirestoreDocument_("sekolah/utama/kelas/" + encodeURIComponent(classId), token);
  if (!classData || String(classData.statusKelas || "").trim().toLowerCase() !== "aktif") {
    throw new Error("Kelas tidak aktif atau tidak ditemukan.");
  }
  if (!isManager && classData.guruPengampu !== uid && classData.dibuatOleh !== uid) {
    throw new Error("Guru tidak ditugaskan pada kelas ini.");
  }

  var root = DriveApp.getFolderById(CONFIG.ROOT_FOLDER_ID);
  var folder = getOrCreateClassFolder_(root, classId, classData.namaKelas);
  var memberEmails = getActiveClassMemberEmails_(classId, token);
  var requesterEmail = String(identity.email || "").trim().toLowerCase();
  var teacherProfile = classData.guruPengampu
    ? getFirestoreDocument_("sekolah/utama/pengguna/" + encodeURIComponent(classData.guruPengampu), token)
    : null;
  var teacherEmail = String(teacherProfile && teacherProfile.email || "").trim().toLowerCase();
  var desired = [requesterEmail, teacherEmail].concat(memberEmails);
  ensureClassFolderAccess_(folder, classId, desired, [requesterEmail, teacherEmail]);

  var props = PropertiesService.getScriptProperties();
  if (requesterEmail) props.setProperty("CLASS_REQUESTER_EMAIL_" + classId, requesterEmail);
  return {
    ok: true,
    folderId: folder.getId(),
    folderName: folder.getName(),
    folderUrl: "https://drive.google.com/drive/folders/" + folder.getId()
  };
}

function startUploadSession_(request) {
  var token = String(request.idToken || "");
  var uid = String(request.uid || "");
  var classId = String(request.idKelas || "");
  var title = String(request.judulMateri || "").trim();
  var description = String(request.deskripsi || "").trim();
  var fileName = sanitizeFileName_(request.fileName || "materi");
  var mimeType = String(request.mimeType || "");
  var fileSize = Number(request.fileSize || 0);

  if (!token || !uid || !classId || !title || !fileSize) {
    throw new Error("Data unggahan belum lengkap.");
  }
  if (fileSize < 1 || fileSize > CONFIG.MAX_BYTES) {
    throw new Error("Ukuran berkas harus 1 byte sampai 5 TB, dan kapasitas Google Drive harus mencukupi.");
  }
  if (title.length > 120 || description.length > 1500) {
    throw new Error("Judul atau deskripsi terlalu panjang.");
  }
  if (CONFIG.ALLOWED_MIME.indexOf(mimeType) === -1) {
    throw new Error("Format berkas tidak diizinkan.");
  }

  var identity = verifyFirebaseToken_(token, uid);
  var profile = getFirestoreDocument_(
    "sekolah/utama/pengguna/" + encodeURIComponent(uid), token
  );
  if (!profile) throw new Error("Profil akun tidak ditemukan.");

  var roles = Array.isArray(profile.peran) ? profile.peran : [];
  var status = String(profile.statusAkun || profile["Status akun "] || "")
    .trim().toLowerCase();
  if (status !== "aktif") throw new Error("Akun belum aktif.");

  var isManager = roles.some(function(role) {
    return ["developer_admin", "super_admin", "admin"].indexOf(role) !== -1;
  });
  var isTeacher = roles.indexOf("guru") !== -1;
  if (!isManager && !isTeacher) {
    throw new Error("Akun tidak memiliki izin mengunggah materi.");
  }

  var classData = getFirestoreDocument_(
    "sekolah/utama/kelas/" + encodeURIComponent(classId), token
  );
  if (!classData) throw new Error("Data kelas tidak ditemukan.");
  if (String(classData.statusKelas || "").trim().toLowerCase() !== "aktif") {
    throw new Error("Kelas sedang tidak aktif.");
  }
  if (!isManager &&
      classData.guruPengampu !== uid &&
      classData.dibuatOleh !== uid) {
    throw new Error("Guru tidak ditugaskan pada kelas ini.");
  }

  var root = DriveApp.getFolderById(CONFIG.ROOT_FOLDER_ID);
  var classFolder = getOrCreateClassFolder_(root, classId, classData.namaKelas);

  // Izin diberikan pada folder kelas, bukan diulang pada setiap file.
  var memberEmails = getActiveClassMemberEmails_(classId, token);
  ensureClassFolderAccess_(classFolder, classId, [identity.email].concat(memberEmails));

  var sessionUrl = createDriveResumableSession_(
    fileName, mimeType, fileSize, classFolder.getId()
  );

  var sessionId = Utilities.getUuid().replace(/-/g, "") +
    Utilities.getUuid().replace(/-/g, "");
  var state = {
    fileSize: fileSize,
    uid: uid,
    classId: classId,
    title: title,
    description: description,
    fileName: fileName,
    mimeType: mimeType,
    folderId: classFolder.getId(),
    folderName: classFolder.getName(),
    userEmail: identity.email,
    teacherName: String(
      profile.namaLengkap || profile["Nama lengkap "] ||
      identity.displayName || "Guru"
    )
  };
  PropertiesService.getScriptProperties().setProperty(
    "UPLOAD_" + sessionId, JSON.stringify(state)
  );

  return {
    ok: true,
    sessionId: sessionId,
    sessionUrl: sessionUrl
  };
}

function createDriveResumableSession_(fileName, mimeType, fileSize, folderId) {
  var url = "https://www.googleapis.com/upload/drive/v3/files" +
    "?uploadType=resumable&supportsAllDrives=true&fields=id,name,mimeType,size,webViewLink";
  var response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json; charset=UTF-8",
    headers: {
      Authorization: "Bearer " + ScriptApp.getOAuthToken(),
      "X-Upload-Content-Type": mimeType,
      "X-Upload-Content-Length": String(fileSize)
    },
    payload: JSON.stringify({
      name: fileName,
      mimeType: mimeType,
      parents: [folderId]
    }),
    muteHttpExceptions: true
  });
  var code = response.getResponseCode();
  var headers = response.getAllHeaders();
  var location = headers.Location || headers.location;
  if ((code !== 200 && code !== 201) || !location) {
    throw new Error(
      "Google Drive gagal membuat sesi unggah (" + code + "). " +
      safeMessage_(response.getContentText())
    );
  }
  return String(location);
}

function finishUpload_(request) {
  var sessionId = String(request.sessionId || "");
  var uid = String(request.uid || "");
  var token = String(request.idToken || "");
  var driveFileId = String(request.driveFileId || "");
  var fileSize = Number(request.fileSize || 0);
  if (!/^[a-f0-9]{64}$/i.test(sessionId) || !uid || !token || !driveFileId) {
    throw new Error("Data penyelesaian unggahan tidak valid.");
  }

  var properties = PropertiesService.getScriptProperties();
  var key = "UPLOAD_" + sessionId;
  var rawState = properties.getProperty(key);
  if (!rawState) throw new Error("Sesi unggahan tidak ditemukan atau sudah kedaluwarsa.");
  var state = JSON.parse(rawState);
  if (state.uid !== uid || state.fileSize !== fileSize) {
    throw new Error("Sesi unggahan tidak cocok dengan akun atau ukuran berkas.");
  }

  var identity = verifyFirebaseToken_(token, uid);
  var profile = getFirestoreDocument_(
    "sekolah/utama/pengguna/" + encodeURIComponent(uid), token
  );
  if (!profile) throw new Error("Profil akun tidak ditemukan.");
  var roles = Array.isArray(profile.peran) ? profile.peran : [];
  var status = String(profile.statusAkun || profile["Status akun "] || "")
    .trim().toLowerCase();
  var isManager = roles.some(function(role) {
    return ["developer_admin", "super_admin", "admin"].indexOf(role) !== -1;
  });
  if (status !== "aktif" || (!isManager && roles.indexOf("guru") === -1)) {
    throw new Error("Akun tidak lagi memiliki izin mengelola materi.");
  }

  var classData = getFirestoreDocument_(
    "sekolah/utama/kelas/" + encodeURIComponent(state.classId), token
  );
  if (!classData || String(classData.statusKelas || "").trim().toLowerCase() !== "aktif") {
    throw new Error("Kelas tidak aktif atau tidak ditemukan.");
  }
  if (!isManager && classData.guruPengampu !== uid && classData.dibuatOleh !== uid) {
    throw new Error("Akses guru ke kelas sudah tidak berlaku.");
  }

  var file = DriveApp.getFileById(driveFileId);
  if (file.getSize() !== state.fileSize) {
    throw new Error("Ukuran berkas di Google Drive belum sesuai.");
  }
  var parents = file.getParents();
  var isInExpectedFolder = false;
  while (parents.hasNext()) {
    if (parents.next().getId() === state.folderId) {
      isInExpectedFolder = true;
      break;
    }
  }
  if (!isInExpectedFolder) {
    throw new Error("Berkas tidak ditemukan di folder kelas yang benar.");
  }

  try {
    file.setDescription(
      "Materi: " + state.title +
      "\nKelas: " + state.folderName +
      "\nDiunggah oleh UID: " + uid
    );

    // File berada di dalam folder kelas dan mewarisi izin folder tersebut.

    var metadata = {
      idKelas: state.classId,
      judulMateri: state.title,
      deskripsi: state.description,
      namaGuru: state.teacherName,
      statusMateri: "aktif",
      jenisFile: (state.fileName.split(".").pop() || "FILE").toUpperCase(),
      fileMateri: file.getUrl(),
      namaFile: state.fileName,
      pathStorage: "google-drive/" + state.classId + "/" + driveFileId,
      ukuranFile: state.fileSize,
      diunggahOleh: uid,
      dibuatPada: new Date().toISOString(),
      driveFileId: driveFileId,
      driveFolderId: state.folderId,
      penyimpanan: "google_drive"
    };

    var documentId = Utilities.getUuid().replace(/-/g, "");
    createFirestoreMateri_(documentId, metadata, token);
    properties.deleteProperty(key);

    return {
      ok: true,
      documentId: documentId,
      fileId: driveFileId,
      fileName: state.fileName,
      fileUrl: file.getUrl()
    };
  } catch (error) {
    // Jangan menghapus file Drive jika penulisan metadata gagal.
    // File dipertahankan agar sinkronisasi latar belakang dapat memulihkannya.
    console.error("File Drive dipertahankan; metadata gagal: " + safeMessage_(error));
    throw new Error(
      "Berkas sudah diunggah tetapi penyimpanan metadata gagal. File tetap aman di Drive. " +
      safeMessage_(error)
    );
  }
}

function verifyFirebaseToken_(idToken, expectedUid) {
  var url = "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" +
    encodeURIComponent(CONFIG.API_KEY);
  var response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({ idToken: idToken }),
    muteHttpExceptions: true
  });
  var code = response.getResponseCode();
  var data = JSON.parse(response.getContentText() || "{}");
  if (code !== 200 || !data.users || !data.users.length) {
    throw new Error("Sesi login Firebase tidak valid atau sudah kedaluwarsa.");
  }
  var user = data.users[0];
  if (user.localId !== expectedUid) throw new Error("Identitas akun tidak cocok.");
  if (!user.email) throw new Error("Akun Google tidak memiliki email.");
  return {
    uid: user.localId,
    email: user.email,
    displayName: user.displayName || ""
  };
}

function getFirestoreDocument_(documentPath, idToken) {
  var url = "https://firestore.googleapis.com/v1/projects/" +
    CONFIG.PROJECT_ID + "/databases/(default)/documents/" + documentPath;
  var response = UrlFetchApp.fetch(url, {
    method: "get",
    headers: { Authorization: "Bearer " + idToken },
    muteHttpExceptions: true
  });
  var code = response.getResponseCode();
  if (code === 404) return null;
  if (code !== 200) {
    throw new Error(
      "Tidak dapat membaca data Firestore (" + code +
      "). Periksa Firestore Rules."
    );
  }
  return decodeFirestoreFields_(JSON.parse(response.getContentText()).fields || {});
}

function getActiveClassMemberEmails_(classId, idToken) {
  var url = "https://firestore.googleapis.com/v1/projects/" +
    CONFIG.PROJECT_ID + "/databases/(default)/documents:runQuery";
  var body = {
    structuredQuery: {
      from: [{ collectionId: "anggotaKelas" }],
      where: {
        compositeFilter: {
          op: "AND",
          filters: [
            {
              fieldFilter: {
                field: { fieldPath: "idKelas" },
                op: "EQUAL",
                value: { stringValue: classId }
              }
            },
            {
              fieldFilter: {
                field: { fieldPath: "statusKeanggotaan" },
                op: "EQUAL",
                value: { stringValue: "aktif" }
              }
            }
          ]
        }
      }
    }
  };
  var response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + idToken },
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) {
    throw new Error(
      "Tidak dapat memverifikasi daftar anggota kelas (" +
      response.getResponseCode() + ")."
    );
  }
  var rows = JSON.parse(response.getContentText() || "[]");
  var emails = [];
  rows.forEach(function(row) {
    if (!row.document || !row.document.fields) return;
    var member = decodeFirestoreFields_(row.document.fields);
    var email = String(member.email || "").trim();
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      emails.push(email);
    }
  });
  return emails.filter(function(email, index, all) {
    return all.indexOf(email) === index;
  });
}

function createFirestoreMateri_(documentId, data, idToken) {
  var url = "https://firestore.googleapis.com/v1/projects/" +
    CONFIG.PROJECT_ID + "/databases/(default)/documents/materi?documentId=" +
    encodeURIComponent(documentId);
  var fields = {};
  Object.keys(data).forEach(function(key) {
    var value = data[key];
    fields[key] = typeof value === "number"
      ? { integerValue: String(value) }
      : { stringValue: String(value) };
  });
  fields.dibuatPada = { timestampValue: data.dibuatPada };

  var response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + idToken },
    payload: JSON.stringify({ fields: fields }),
    muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) {
    throw new Error(
      "Metadata Firestore gagal disimpan (" +
      response.getResponseCode() +
      "). Periksa izin create pada koleksi materi."
    );
  }
}

function getOrCreateClassFolder_(root, classId, className) {
  var properties = PropertiesService.getScriptProperties();
  var key = "CLASS_FOLDER_" + classId;
  var marker = "ABSENSI_CLASS_ID:" + classId;
  var folderName = sanitizeFolderName_(className || classId);
  var savedId = properties.getProperty(key);

  if (savedId) {
    try {
      var savedFolder = DriveApp.getFolderById(savedId);
      var parents = savedFolder.getParents();
      while (parents.hasNext()) {
        if (parents.next().getId() === root.getId()) return savedFolder;
      }
    } catch (error) {
      // Cache tidak valid; lanjutkan pencarian berdasarkan penanda/nama.
    }
    properties.deleteProperty(key);
  }

  // Cari folder kelas yang sudah ada agar tidak membuat folder duplikat.
  var folders = root.getFolders();
  var legacyMatches = [];
  while (folders.hasNext()) {
    var candidate = folders.next();
    var description = String(candidate.getDescription() || "");
    if (description.indexOf(marker) !== -1) {
      properties.setProperty(key, candidate.getId());
      return candidate;
    }
    if (candidate.getName() === folderName) legacyMatches.push(candidate);
  }

  // Adopsi folder lama berdasarkan nama jika hanya ada satu yang cocok.
  if (legacyMatches.length === 1) {
    var existing = legacyMatches[0];
    existing.setDescription(
      (String(existing.getDescription() || "") + "\n" + marker).trim()
    );
    properties.setProperty(key, existing.getId());
    return existing;
  }

  // Nama sama untuk kelas berbeda dibuat dengan akhiran ID agar tidak tertukar.
  var uniqueName = legacyMatches.length
    ? folderName + " (" + String(classId).slice(0, 8) + ")"
    : folderName;
  var folder = root.createFolder(uniqueName);
  folder.setDescription("Folder materi kelas " + folderName + "\n" + marker);
  properties.setProperty(key, folder.getId());
  return folder;
}

function ensureClassFolderAccess_(folder, classId, emails, editorEmails) {
  var properties = PropertiesService.getScriptProperties();
  var key = "CLASS_ACCESS_" + classId;
  var previous = [];
  try {
    previous = JSON.parse(properties.getProperty(key) || "[]");
    if (!Array.isArray(previous)) previous = [];
  } catch (error) {
    previous = [];
  }

  var desired = {};
  var editors = {};
  (editorEmails || []).forEach(function(email) {
    var normalized = String(email || "").trim().toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) editors[normalized] = true;
  });
  emails.forEach(function(email) {
    var normalized = String(email || "").trim().toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      desired[normalized] = true;
    }
  });

  var desiredList = Object.keys(desired).sort();
  var previousList = previous.map(function(email) { return String(email).toLowerCase(); }).sort();
  var checkedKey = "CLASS_ACCESS_CHECKED_" + classId;
  var lastChecked = Number(properties.getProperty(checkedKey) || 0);
  if (JSON.stringify(desiredList) === JSON.stringify(previousList) &&
      Date.now() - lastChecked < 10 * 60 * 1000) return;

  var knownAccess = {};
  var knownEditors = {};
  folder.getEditors().forEach(function(user) {
    var email = String(user.getEmail() || "").trim().toLowerCase();
    if (email) { knownAccess[email] = true; knownEditors[email] = true; }
  });
  folder.getViewers().forEach(function(user) {
    var email = String(user.getEmail() || "").trim().toLowerCase();
    if (email) knownAccess[email] = true;
  });
  Object.keys(editors).forEach(function(email) {
    if (knownAccess[email] && !knownEditors[email]) {
      try { folder.addEditor(email); knownEditors[email] = true; }
      catch (error) { console.warn("Gagal menaikkan izin editor " + email + ": " + error); }
    }
  });
  var missingEmails = Object.keys(desired).filter(function(email) {
    return !knownAccess[email];
  });
  if (missingEmails.length) {
    var oauthToken = ScriptApp.getOAuthToken();
    var requests = missingEmails.map(function(email) {
      return {
        url: "https://www.googleapis.com/drive/v3/files/" +
          encodeURIComponent(folder.getId()) +
          "/permissions?supportsAllDrives=true&sendNotificationEmail=false&fields=id",
        method: "post",
        contentType: "application/json",
        headers: { Authorization: "Bearer " + oauthToken },
        payload: JSON.stringify({ type: "user", role: editors[email] ? "writer" : "reader", emailAddress: email }),
        muteHttpExceptions: true
      };
    });
    for (var offset = 0; offset < requests.length; offset += 20) {
      var batch = requests.slice(offset, offset + 20);
      var responses = UrlFetchApp.fetchAll(batch);
      responses.forEach(function(response, index) {
        var status = response.getResponseCode();
        if (status !== 200 && status !== 201 && status !== 409) {
          console.warn("Izin Drive untuk anggota gagal (" + status + "): " +
            missingEmails[offset + index] + " " + safeMessage_(response.getContentText()));
        }
      });
    }
  }

  // Cabut izin langsung yang pernah dikelola sistem jika siswa sudah keluar kelas.
  previous.forEach(function(email) {
    if (desired[email]) return;
    try {
      folder.removeViewer(email);
    } catch (error) {
      console.warn("Izin folder tidak dapat dicabut untuk " + email + ": " + error);
    }
  });

  properties.setProperty(key, JSON.stringify(Object.keys(desired)));
  properties.setProperty(checkedKey, String(Date.now()));
}

function decodeFirestoreFields_(fields) {
  var result = {};
  Object.keys(fields || {}).forEach(function(key) {
    result[key] = decodeFirestoreValue_(fields[key]);
  });
  return result;
}

function decodeFirestoreValue_(value) {
  if (!value) return null;
  if (Object.prototype.hasOwnProperty.call(value, "stringValue")) return value.stringValue;
  if (Object.prototype.hasOwnProperty.call(value, "booleanValue")) return value.booleanValue;
  if (Object.prototype.hasOwnProperty.call(value, "integerValue")) return Number(value.integerValue);
  if (Object.prototype.hasOwnProperty.call(value, "doubleValue")) return Number(value.doubleValue);
  if (Object.prototype.hasOwnProperty.call(value, "timestampValue")) return value.timestampValue;
  if (Object.prototype.hasOwnProperty.call(value, "nullValue")) return null;
  if (value.arrayValue) return (value.arrayValue.values || []).map(decodeFirestoreValue_);
  if (value.mapValue) return decodeFirestoreFields_(value.mapValue.fields || {});
  return null;
}

function sanitizeFileName_(name) {
  var clean = String(name || "materi")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .trim().slice(0, 140);
  return clean || "materi";
}

function sanitizeFolderName_(name) {
  var clean = String(name || "Kelas")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .trim().slice(0, 80);
  return clean || "Kelas";
}

function safeMessage_(error) {
  return String(error && error.message ? error.message : error)
    .replace(/[\r\n]+/g, " ").slice(0, 500);
}


/**
 * Pasang pemicu sinkronisasi otomatis. Jalankan fungsi ini satu kali
 * dari editor Apps Script setelah memberikan izin yang diminta.
 * Apps Script mendukung interval satu menit, bukan 15 detik.
 */
function pasangPemicuSinkronisasiDrive() {
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === "sinkronkanMateriDrive") {
      ScriptApp.deleteTrigger(trigger);
    }
  });
  ScriptApp.newTrigger("sinkronkanMateriDrive").timeBased().everyMinutes(1).create();
  console.log("Pemicu sinkronisasi Google Drive berhasil dipasang (setiap 1 menit).");
}

/**
 * Sinkronisasi berjalan di server Google walaupun tidak ada pengguna
 * yang membuka website. File tidak dipindahkan atau dihapus.
 */
function sinkronkanMateriDrive() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    var root = DriveApp.getFolderById(CONFIG.ROOT_FOLDER_ID);
    var folders = root.getFolders();
    var token = ScriptApp.getOAuthToken();
    while (folders.hasNext()) {
      var folder = folders.next();
      var marker = String(folder.getDescription() || "").match(/ABSENSI_CLASS_ID:([A-Za-z0-9_-]+)/);
      if (!marker) continue;
      var classId = marker[1];
      try {
        sinkronkanSatuFolderKelas_(folder, classId, token);
      } catch (folderError) {
        console.error("Sinkronisasi kelas " + classId + " gagal: " + safeMessage_(folderError));
      }
    }
  } finally {
    lock.releaseLock();
  }
}

function sinkronkanSatuFolderKelas_(folder, classId, oauthToken) {
  var classData = getFirestoreDocumentOAuth_(
    "sekolah/utama/kelas/" + encodeURIComponent(classId), oauthToken
  );
  if (!classData || String(classData.statusKelas || "").trim().toLowerCase() !== "aktif") return;

  var memberEmails = getActiveClassMemberEmailsOAuth_(classId, oauthToken);
  var teacherProfile = classData.guruPengampu
    ? getFirestoreDocumentOAuth_(
        "sekolah/utama/pengguna/" + encodeURIComponent(classData.guruPengampu), oauthToken
      )
    : null;
  var requesterEmail = PropertiesService.getScriptProperties()
    .getProperty("CLASS_REQUESTER_EMAIL_" + classId) || "";
  var teacherEmail = String(teacherProfile && teacherProfile.email || "").trim().toLowerCase();
  ensureClassFolderAccess_(folder, classId, [requesterEmail, teacherEmail].concat(memberEmails));

  var props = PropertiesService.getScriptProperties();
  var checkpointKey = "DRIVE_SYNC_CHECKPOINT_" + classId;
  var checkpoint = props.getProperty(checkpointKey) || "1970-01-01T00:00:00.000Z";
  var overlap = new Date(new Date(checkpoint).getTime() - 2000).toISOString();
  var pageToken = "";
  var latest = checkpoint;
  var processed = 0;

  do {
    var query = "'" + folder.getId() + "' in parents and trashed = false and createdTime > '" + overlap + "'";
    var url = "https://www.googleapis.com/drive/v3/files?q=" + encodeURIComponent(query) +
      "&pageSize=1000&orderBy=createdTime&fields=" +
      encodeURIComponent("nextPageToken,files(id,name,mimeType,size,webViewLink,createdTime,description,owners(displayName,emailAddress))");
    if (pageToken) url += "&pageToken=" + encodeURIComponent(pageToken);
    var response = UrlFetchApp.fetch(url, {
      method: "get",
      headers: { Authorization: "Bearer " + oauthToken },
      muteHttpExceptions: true
    });
    if (response.getResponseCode() !== 200) {
      throw new Error("Drive API gagal membaca folder (" + response.getResponseCode() + ").");
    }
    var data = JSON.parse(response.getContentText() || "{}");
    (data.files || []).forEach(function(file) {
      var created = file.createdTime || new Date().toISOString();
      if (created > latest) latest = created;
      if (CONFIG.ALLOWED_MIME.indexOf(file.mimeType) === -1) return;
      var size = Number(file.size || 0);
      if (!size || size > CONFIG.MAX_BYTES) return;

      var owner = file.owners && file.owners.length ? file.owners[0] : {};
      var email = String(owner.emailAddress || "").trim().toLowerCase();
      var name = String(file.name || "Materi");
      var extension = name.indexOf(".") >= 0 ? name.split(".").pop().toUpperCase() : "FILE";
      var metadata = {
        idKelas: classId,
        judulMateri: name.replace(/\.[^.]+$/, ""),
        deskripsi: String(file.description || "Materi yang diunggah melalui Google Drive."),
        namaGuru: String(owner.displayName || classData.namaGuru || "Guru kelas"),
        statusMateri: "aktif",
        jenisFile: extension,
        fileMateri: file.webViewLink || ("https://drive.google.com/file/d/" + file.id + "/view"),
        namaFile: name,
        pathStorage: "google-drive/" + classId + "/" + file.id,
        ukuranFile: size,
        diunggahOleh: email || "google-drive",
        pengunggahEmail: email,
        dibuatPada: created,
        driveFileId: file.id,
        driveFolderId: folder.getId(),
        penyimpanan: "google_drive"
      };
      simpanMateriDriveFirestore_(file.id, metadata, oauthToken);
      processed++;
    });
    pageToken = data.nextPageToken || "";
  } while (pageToken);

  if (latest > checkpoint) props.setProperty(checkpointKey, latest);
  if (processed) console.log("Kelas " + classId + ": " + processed + " file materi disinkronkan.");
}

function getFirestoreDocumentOAuth_(documentPath, oauthToken) {
  var url = "https://firestore.googleapis.com/v1/projects/" +
    CONFIG.PROJECT_ID + "/databases/(default)/documents/" + documentPath;
  var response = UrlFetchApp.fetch(url, {
    method: "get",
    headers: { Authorization: "Bearer " + oauthToken },
    muteHttpExceptions: true
  });
  if (response.getResponseCode() === 404) return null;
  if (response.getResponseCode() !== 200) {
    throw new Error("Firestore gagal membaca dokumen (" + response.getResponseCode() + ").");
  }
  return decodeFirestoreFields_(JSON.parse(response.getContentText()).fields || {});
}

function getActiveClassMemberEmailsOAuth_(classId, oauthToken) {
  var url = "https://firestore.googleapis.com/v1/projects/" +
    CONFIG.PROJECT_ID + "/databases/(default)/documents:runQuery";
  var body = {
    structuredQuery: {
      from: [{ collectionId: "anggotaKelas" }],
      where: {
        compositeFilter: {
          op: "AND",
          filters: [
            { fieldFilter: { field: { fieldPath: "idKelas" }, op: "EQUAL", value: { stringValue: classId } } },
            { fieldFilter: { field: { fieldPath: "statusKeanggotaan" }, op: "EQUAL", value: { stringValue: "aktif" } } }
          ]
        }
      }
    }
  };
  var response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + oauthToken },
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) {
    throw new Error("Firestore gagal membaca anggota kelas (" + response.getResponseCode() + ").");
  }
  var rows = JSON.parse(response.getContentText() || "[]");
  var emails = [];
  rows.forEach(function(row) {
    if (!row.document || !row.document.fields) return;
    var member = decodeFirestoreFields_(row.document.fields);
    var email = String(member.email || "").trim().toLowerCase();
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) emails.push(email);
  });
  return emails.filter(function(email, index, all) { return all.indexOf(email) === index; });
}

function simpanMateriDriveFirestore_(fileId, data, oauthToken) {
  var documentId = "drive_" + String(fileId).replace(/[^A-Za-z0-9_-]/g, "_");
  var fields = {};
  Object.keys(data).forEach(function(key) {
    var value = data[key];
    if (key === "dibuatPada") fields[key] = { timestampValue: new Date(value).toISOString() };
    else if (typeof value === "number") fields[key] = { integerValue: String(value) };
    else fields[key] = { stringValue: String(value == null ? "" : value) };
  });
  var base = "https://firestore.googleapis.com/v1/projects/" +
    CONFIG.PROJECT_ID + "/databases/(default)/documents";
  var create = UrlFetchApp.fetch(base + "/materi?documentId=" + encodeURIComponent(documentId), {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + oauthToken },
    payload: JSON.stringify({ fields: fields }),
    muteHttpExceptions: true
  });
  if (create.getResponseCode() === 200) return;
  if (create.getResponseCode() === 409) {
    var patch = UrlFetchApp.fetch(base + "/materi/" + encodeURIComponent(documentId), {
      method: "patch",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + oauthToken },
      payload: JSON.stringify({ fields: fields }),
      muteHttpExceptions: true
    });
    if (patch.getResponseCode() === 200) return;
    throw new Error("Pembaruan metadata gagal (" + patch.getResponseCode() + ").");
  }
  throw new Error("Pembuatan metadata gagal (" + create.getResponseCode() + ").");
}
